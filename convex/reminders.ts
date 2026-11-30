import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation, internalQuery } from "./_generated/server";
import { daysBetween, todayIso } from "./lib/dates";

export type OverdueLoan = {
  loanId: Id<"loans">;
  borrower: { userId: Id<"users">; firstName: string };
  endDate: string;
  daysOverdue: number;
};

export function reminderKey(loanId: string, date: string): string {
  return `overdue_reminder:${loanId}:${date}`;
}

/**
 * Active loans past their end date that haven't had a successful reminder
 * today. Minimal fields: ids, the borrower's first name and the dates.
 */
export const overdue = internalQuery({
  args: {},
  handler: async (ctx): Promise<{ date: string; loans: OverdueLoan[] }> => {
    const today = todayIso();
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status_end_date", (q) => q.eq("status", "approved").lt("endDate", today))
      .take(100);

    const result: OverdueLoan[] = [];
    for (const loan of loans) {
      const already = await ctx.db
        .query("automationEvents")
        .withIndex("by_idempotency_key", (q) =>
          q.eq("idempotencyKey", reminderKey(loan._id, today)),
        )
        .unique();
      if (already?.status === "sent") continue; // re-runs today won't remind twice

      const borrower = await ctx.db.get(loan.borrowerId);
      if (!borrower) continue;
      result.push({
        loanId: loan._id,
        borrower: { userId: borrower._id, firstName: borrower.firstName },
        endDate: loan.endDate,
        daysOverdue: daysBetween(loan.endDate, today),
      });
    }
    return { date: today, loans: result };
  },
});

/**
 * n8n's write-back after reminding one borrower. Idempotent per loan per day:
 * the key is (loanId, date), so a retried or replayed write-back finds the
 * existing row and changes nothing once it says "sent".
 */
export const recordReminder = internalMutation({
  args: {
    loanId: v.string(),
    date: v.string(),
    status: v.union(v.literal("sent"), v.literal("failed")),
    error: v.optional(v.string()),
  },
  handler: async (
    ctx,
    { loanId, date, status, error },
  ): Promise<{ result: "created" | "updated" | "duplicate" | "unknown_loan" }> => {
    const id = ctx.db.normalizeId("loans", loanId);
    const loan = id ? await ctx.db.get(id) : null;
    if (!id || !loan) return { result: "unknown_loan" };

    const idempotencyKey = reminderKey(id, date);
    const lastError = error?.slice(0, 200);
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_idempotency_key", (q) => q.eq("idempotencyKey", idempotencyKey))
      .unique();

    if (!existing) {
      await ctx.db.insert("automationEvents", {
        loanId: id,
        kind: "overdue_reminder",
        status,
        idempotencyKey,
        attempts: 1,
        lastError: status === "failed" ? lastError : undefined,
      });
      return { result: "created" };
    }
    if (existing.status === "sent") return { result: "duplicate" };

    await ctx.db.patch(existing._id, {
      status,
      attempts: existing.attempts + 1,
      ...(status === "failed" ? { lastError } : {}),
    });
    return { result: "updated" };
  },
});
