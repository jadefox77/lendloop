import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { todayIso } from "./lib/dates";

/**
 * DEMO ONLY, internal: moves an active loan's end date into the past so the
 * overdue workflow has something to find. Internal functions can't be called
 * from the browser, only from the CLI or dashboard by someone with deploy access.
 */
export const backdateLoan = internalMutation({
  args: { loanId: v.id("loans"), daysOverdue: v.optional(v.number()) },
  handler: async (ctx, { loanId, daysOverdue = 2 }) => {
    const loan = await ctx.db.get(loanId);
    if (!loan || loan.status !== "approved") throw new Error("Pick an approved (active) loan.");
    const end = new Date(Date.parse(`${todayIso()}T00:00:00Z`) - daysOverdue * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const start = loan.startDate > end ? end : loan.startDate;
    await ctx.db.patch(loanId, { startDate: start, endDate: end });
    return { startDate: start, endDate: end };
  },
});
