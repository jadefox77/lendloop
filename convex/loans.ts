import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireAdmin, requireLoanParty, requireUser } from "./lib/auth";
import { MAX_LOAN_DAYS, daysBetween, isIsoDate, todayIso } from "./lib/dates";
import { appError } from "./lib/errors";
import { onLoanStatusChanged } from "./lib/loanEvents";
import { describeLoans } from "./lib/views";

/** Borrower: ask to borrow someone else's tool for a date range. */
export const request = mutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool || tool.status === "removed") throw appError("NOT_FOUND", "Not found.");
    if (tool.ownerId === me._id) throw appError("INVALID", "You can't borrow your own tool.");

    if (!isIsoDate(startDate) || !isIsoDate(endDate)) {
      throw appError("INVALID", "Dates must be valid calendar dates.");
    }
    if (startDate < todayIso()) throw appError("INVALID", "The start date is in the past.");
    if (endDate < startDate) throw appError("INVALID", "The end date is before the start date.");
    if (daysBetween(startDate, endDate) + 1 > MAX_LOAN_DAYS) {
      throw appError("INVALID", `Loans can be at most ${MAX_LOAN_DAYS} days.`);
    }

    const mine = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
      .collect();
    if (mine.some((l) => l.toolId === toolId && l.status === "requested")) {
      throw appError("CONFLICT", "You already have an open request for this tool.");
    }

    const loanId = await ctx.db.insert("loans", {
      toolId,
      borrowerId: me._id,
      lenderId: tool.ownerId, // taken from the tool, never from the caller
      startDate,
      endDate,
      status: "requested",
    });
    const loan = await ctx.db.get(loanId);
    if (loan) await onLoanStatusChanged(ctx, loan);
    return loanId;
  },
});

/** Lender only: approve a pending request. The tool must be free. */
export const approve = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const me = await requireUser(ctx);
    const loan = requireLoanParty(me, await ctx.db.get(loanId), "lender");
    if (loan.status !== "requested") throw appError("CONFLICT", "This request was already handled.");

    const tool = await ctx.db.get(loan.toolId);
    if (!tool || tool.status === "removed") throw appError("NOT_FOUND", "This tool was removed.");
    if (tool.status === "on_loan") throw appError("CONFLICT", "This tool is already out on loan.");

    const decidedAt = Date.now();
    await ctx.db.patch(loanId, { status: "approved", decidedAt });
    await ctx.db.patch(tool._id, { status: "on_loan" });
    await onLoanStatusChanged(ctx, { ...loan, status: "approved", decidedAt });
    return null;
  },
});

/** Lender only: decline a pending request. */
export const decline = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const me = await requireUser(ctx);
    const loan = requireLoanParty(me, await ctx.db.get(loanId), "lender");
    if (loan.status !== "requested") throw appError("CONFLICT", "This request was already handled.");

    const decidedAt = Date.now();
    await ctx.db.patch(loanId, { status: "declined", decidedAt });
    await onLoanStatusChanged(ctx, { ...loan, status: "declined", decidedAt });
    return null;
  },
});

/** Lender only: the tool is back. */
export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const me = await requireUser(ctx);
    const loan = requireLoanParty(me, await ctx.db.get(loanId), "lender");
    if (loan.status !== "approved") throw appError("CONFLICT", "Only an active loan can be returned.");

    const returnedAt = Date.now();
    await ctx.db.patch(loanId, { status: "returned", returnedAt });
    const tool = await ctx.db.get(loan.toolId);
    // Never bring back a listing an admin removed while it was out.
    if (tool?.status === "on_loan") await ctx.db.patch(tool._id, { status: "available" });
    await onLoanStatusChanged(ctx, { ...loan, status: "returned", returnedAt });
    return null;
  },
});

/** Signed in: loans where I am the borrower. */
export const myRequests = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
      .order("desc")
      .take(100);
    return await describeLoans(ctx, loans);
  },
});

/** Signed in: requests and loans for tools I own. */
export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_lender_status", (q) => q.eq("lenderId", me._id))
      .take(200);
    loans.sort((a, b) => b._creationTime - a._creationTime);
    return await describeLoans(ctx, loans);
  },
});

/** Admin only: every loan. */
export const adminList = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const loans = await ctx.db.query("loans").order("desc").take(200);
    return await describeLoans(ctx, loans);
  },
});
