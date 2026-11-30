import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { getCurrentUser, requireAdmin } from "./lib/auth";
import { appError } from "./lib/errors";
import { roleValidator } from "./lib/validators";

/**
 * Called by the app right after sign-in. Creates the caller's row on first
 * sign-in, or refreshes their first name. It never sets or changes the role.
 */
export const store = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw appError("UNAUTHENTICATED", "Sign in to continue.");

    // Data minimisation: the first name is the only personal field we keep.
    const firstName = (identity.givenName ?? "").trim().slice(0, 50) || "Neighbour";

    const existing = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
      .unique();

    if (existing) {
      if (existing.firstName !== firstName) {
        await ctx.db.patch(existing._id, { firstName });
      }
      return existing._id;
    }

    return await ctx.db.insert("users", {
      tokenIdentifier: identity.tokenIdentifier,
      clerkUserId: identity.subject,
      firstName,
      role: "user", // everyone starts as a user; promotion is CLI-only
      trustedLender: false,
    });
  },
});

/** The caller's own profile, trimmed to what the UI needs. */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    return {
      _id: user._id,
      firstName: user.firstName,
      role: user.role,
      trustedLender: user.trustedLender,
    };
  },
});

/** Admin only: everyone, for the Trusted Lender switch. */
export const adminList = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const users = await ctx.db.query("users").order("desc").take(200);
    return users.map((u) => ({
      _id: u._id,
      firstName: u.firstName,
      role: u.role,
      trustedLender: u.trustedLender,
    }));
  },
});

/**
 * Admin only: grant or revoke the Trusted Lender badge. Audited.
 */
export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, { userId, trusted }) => {
    const admin = await requireAdmin(ctx);
    const target = await ctx.db.get(userId);
    if (!target) throw appError("NOT_FOUND", "Not found.");
    if (target.trustedLender === trusted) return null;

    await ctx.db.patch(userId, { trustedLender: trusted });
    await ctx.db.insert("auditLog", {
      actorId: admin._id,
      action: "user.trusted_lender_changed",
      targetId: userId,
      detail: trusted ? "granted" : "revoked",
    });
    return null;
  },
});

/**
 * Internal: change a user's role. Internal functions can't be called from a
 * browser, only from the Convex CLI, the dashboard, or other Convex functions.
 * That makes promoting an admin an operator action, not an API.
 */
export const setRole = internalMutation({
  args: { clerkUserId: v.string(), role: roleValidator },
  handler: async (ctx, { clerkUserId, role }) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
      .unique();
    if (!user) throw appError("NOT_FOUND", "No user with that Clerk id. Sign in once first.");
    if (user.role === role) return null;

    await ctx.db.patch(user._id, { role });
    await ctx.db.insert("auditLog", {
      action: "user.role_changed",
      targetId: user._id,
      detail: `${user.role} -> ${role} (operator)`,
    });
    return null;
  },
});