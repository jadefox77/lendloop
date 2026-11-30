import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

/**
 * Every loan status change (requested, approved, declined, returned) goes
 * through here. It records one automationEvents row per (loan, status) and
 * schedules the signed webhook to n8n.
 *
 * The webhook runs in a separate action after this transaction commits, so a
 * slow or failing n8n can never block or roll back the approval itself.
 */
export async function onLoanStatusChanged(ctx: MutationCtx, loan: Doc<"loans">): Promise<void> {
  const idempotencyKey = `request_notification:${loan._id}:${loan.status}`;
  const existing = await ctx.db
    .query("automationEvents")
    .withIndex("by_idempotency_key", (q) => q.eq("idempotencyKey", idempotencyKey))
    .unique();
  if (existing) return; // already announced this status

  const eventId = await ctx.db.insert("automationEvents", {
    loanId: loan._id,
    kind: "request_notification",
    status: "pending",
    idempotencyKey,
    loanStatus: loan.status,
    attempts: 0,
  });
  await ctx.scheduler.runAfter(0, internal.notifications.send, { eventId });
}
