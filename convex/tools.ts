import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { requireAdmin, requireOwner, requireUser } from "./lib/auth";
import { appError } from "./lib/errors";
import { onLoanStatusChanged } from "./lib/loanEvents";
import { categoryValidator, conditionValidator } from "./lib/validators";

const toolFields = {
  name: v.string(),
  category: categoryValidator,
  condition: conditionValidator,
  description: v.string(),
};

/** Trims input and enforces lengths. Validators check types; this checks content. */
function cleanToolInput<T extends { name: string; description: string }>(input: T): T {
  const name = input.name.trim();
  const description = input.description.trim();
  if (name.length < 2 || name.length > 60) {
    throw appError("INVALID", "Name must be 2 to 60 characters.");
  }
  if (description.length > 500) {
    throw appError("INVALID", "Description must be 500 characters or fewer.");
  }
  return { ...input, name, description };
}

/** Declines every open request for a tool that is going away. */
async function declineOpenRequests(ctx: MutationCtx, toolId: Id<"tools">) {
  const open = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "requested"))
    .collect();
  for (const loan of open) {
    await ctx.db.patch(loan._id, { status: "declined", decidedAt: Date.now() });
    await onLoanStatusChanged(ctx, { ...loan, status: "declined" });
  }
}

/**
 * PUBLIC (no sign-in): available tools, name and category only.
 * Deliberately returns no owner, condition or description.
 */
export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_status", (q) => q.eq("status", "available"))
      .order("desc")
      .take(100);
    return tools.map((t) => ({ _id: t._id, name: t.name, category: t.category }));
  },
});

/** Signed in: every listed tool with its availability, optionally one category. */
export const browse = query({
  args: { category: v.optional(categoryValidator) },
  handler: async (ctx, { category }) => {
    const me = await requireUser(ctx);

    const tools: Doc<"tools">[] = [];
    for (const status of ["available", "on_loan"] as const) {
      const rows = category
        ? await ctx.db
            .query("tools")
            .withIndex("by_status_category", (q) =>
              q.eq("status", status).eq("category", category),
            )
            .take(200)
        : await ctx.db
            .query("tools")
            .withIndex("by_status", (q) => q.eq("status", status))
            .take(200);
      tools.push(...rows);
    }
    tools.sort((a, b) => b._creationTime - a._creationTime);

    // Tools I already have an open request for, so the UI can say so.
    const myOpen = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
      .collect();
    const requested = new Set(
      myOpen.filter((l) => l.status === "requested").map((l) => l.toolId),
    );

    const owners = new Map<Id<"users">, Doc<"users"> | null>();
    return await Promise.all(
      tools.map(async (t) => {
        if (!owners.has(t.ownerId)) owners.set(t.ownerId, await ctx.db.get(t.ownerId));
        const owner = owners.get(t.ownerId) ?? null;
        return {
          _id: t._id,
          name: t.name,
          category: t.category,
          condition: t.condition,
          description: t.description,
          status: t.status,
          isMine: t.ownerId === me._id,
          iRequested: requested.has(t._id),
          owner: {
            firstName: owner?.firstName ?? "Unknown",
            trustedLender: owner?.trustedLender ?? false,
          },
        };
      }),
    );
  },
});

/** Signed in: my own listings (not removed). */
export const myListings = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", me._id))
      .order("desc")
      .collect();
    return tools
      .filter((t) => t.status !== "removed")
      .map((t) => ({
        _id: t._id,
        name: t.name,
        category: t.category,
        condition: t.condition,
        description: t.description,
        status: t.status,
      }));
  },
});

export const create = mutation({
  args: toolFields,
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const clean = cleanToolInput(args);
    return await ctx.db.insert("tools", { ...clean, ownerId: me._id, status: "available" });
  },
});

/** Owner only. */
export const update = mutation({
  args: { toolId: v.id("tools"), ...toolFields },
  handler: async (ctx, { toolId, ...fields }) => {
    const me = await requireUser(ctx);
    const tool = requireOwner(me, await ctx.db.get(toolId));
    if (tool.status === "removed") throw appError("NOT_FOUND", "Not found.");
    await ctx.db.patch(toolId, cleanToolInput(fields));
    return null;
  },
});

/** Owner only. Soft delete, and not while the tool is out on loan. */
export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const me = await requireUser(ctx);
    const tool = requireOwner(me, await ctx.db.get(toolId));
    if (tool.status === "removed") return null;
    if (tool.status === "on_loan") {
      throw appError("CONFLICT", "This tool is out on loan. Mark it returned first.");
    }
    await declineOpenRequests(ctx, toolId);
    await ctx.db.patch(toolId, { status: "removed", removedAt: Date.now(), removedBy: me._id });
    return null;
  },
});

/** Admin only: remove any listing (moderation). Audited. */
export const adminRemove = mutation({
  args: { toolId: v.id("tools"), reason: v.optional(v.string()) },
  handler: async (ctx, { toolId, reason }) => {
    const admin = await requireAdmin(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool) throw appError("NOT_FOUND", "Not found.");
    if (tool.status === "removed") return null;

    await declineOpenRequests(ctx, toolId);
    await ctx.db.patch(toolId, { status: "removed", removedAt: Date.now(), removedBy: admin._id });
    await ctx.db.insert("auditLog", {
      actorId: admin._id,
      action: "tool.removed_by_admin",
      targetId: toolId,
      detail: reason?.trim().slice(0, 200) || undefined,
    });
    return null;
  },
});
