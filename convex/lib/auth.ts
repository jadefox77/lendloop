import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { appError } from "./errors";

type Ctx = QueryCtx | MutationCtx;

/**
 * The caller's users row, or null when signed out / not stored yet.
 * Identity comes only from the JWT Convex has verified, never from arguments.
 */
export async function getCurrentUser(ctx: Ctx): Promise<Doc<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return await ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
    .unique();
}

/** Every signed-in-only query and mutation starts with this. */
export async function requireUser(ctx: Ctx): Promise<Doc<"users">> {
  const user = await getCurrentUser(ctx);
  if (!user) throw appError("UNAUTHENTICATED", "Sign in to continue.");
  return user;
}

/** Admin-only functions start with this instead of requireUser. */
export async function requireAdmin(ctx: Ctx): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (user.role !== "admin") throw appError("FORBIDDEN", "Admins only.");
  return user;
}

/**
 * Returns the document only if the caller owns it. A missing document and
 * someone else's document give the same NOT_FOUND, so a caller can't probe
 * which ids exist.
 */
export function requireOwner<T extends { ownerId: Id<"users"> }>(
  user: Doc<"users">,
  doc: T | null,
): T {
  if (!doc || doc.ownerId !== user._id) throw appError("NOT_FOUND", "Not found.");
  return doc;
}

/**
 * Returns the loan only if the caller is on the required side of it:
 * the lender (approve, decline, mark returned), the borrower, or either (view).
 */
export function requireLoanParty(
  user: Doc<"users">,
  loan: Doc<"loans"> | null,
  as: "lender" | "borrower" | "either",
): Doc<"loans"> {
  const isLender = loan?.lenderId === user._id;
  const isBorrower = loan?.borrowerId === user._id;
  const allowed =
    as === "lender" ? isLender : as === "borrower" ? isBorrower : isLender || isBorrower;
  if (!loan || !allowed) throw appError("NOT_FOUND", "Not found.");
  return loan;
}