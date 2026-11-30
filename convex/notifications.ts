import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { hmacSha256Hex, signedMessage } from "./lib/hmac";

const MAX_ATTEMPTS = 5;
const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Exactly what n8n receives. Ids, status, the recipient's first name and the
 * dates. No email, no tool details, nothing about the other person.
 */
export type LoanNotificationPayload = {
  eventId: string; // idempotency key: n8n drops repeats of the same eventId
  type: "loan.requested" | "loan.approved" | "loan.declined" | "loan.returned";
  loanId: Id<"loans">;
  status: "requested" | "approved" | "declined" | "returned";
  recipient: { userId: Id<"users">; firstName: string };
  startDate: string;
  endDate: string;
};

/** Builds the payload for a pending event, or null if there's nothing to send. */
export const load = internalQuery({
  args: { eventId: v.id("automationEvents") },
  handler: async (ctx, { eventId }): Promise<LoanNotificationPayload | null> => {
    const event = await ctx.db.get(eventId);
    if (!event || event.status !== "pending" || !event.loanStatus) return null;
    const loan = await ctx.db.get(event.loanId);
    if (!loan) return null;

    // A new request goes to the lender; every decision goes to the borrower.
    const recipientId = event.loanStatus === "requested" ? loan.lenderId : loan.borrowerId;
    const recipient = await ctx.db.get(recipientId);
    if (!recipient) return null;

    return {
      eventId: event.idempotencyKey,
      type: `loan.${event.loanStatus}`,
      loanId: loan._id,
      status: event.loanStatus,
      recipient: { userId: recipient._id, firstName: recipient.firstName },
      startDate: loan.startDate,
      endDate: loan.endDate,
    };
  },
});

/** Signs the payload and POSTs it to n8n. Retries with backoff on failure. */
export const send = internalAction({
  args: { eventId: v.id("automationEvents") },
  handler: async (ctx, { eventId }): Promise<void> => {
    const payload = await ctx.runQuery(internal.notifications.load, { eventId });
    if (!payload) return;

    const url = process.env.N8N_NOTIFY_WEBHOOK_URL;
    const secret = process.env.CONVEX_TO_N8N_SECRET;
    if (!url || !secret) {
      await ctx.runMutation(internal.notifications.recordAttempt, {
        eventId,
        ok: false,
        error: "n8n webhook not configured",
      });
      return;
    }

    const body = JSON.stringify(payload);
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = await hmacSha256Hex(secret, signedMessage(timestamp, body));

    let ok = false;
    let error: string | undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-lendloop-timestamp": timestamp,
          "x-lendloop-signature": `sha256=${signature}`,
        },
        body,
        signal: controller.signal,
      });
      ok = res.ok;
      if (!ok) error = `HTTP ${res.status}`;
    } catch (err) {
      // Record only the error type, never the payload or URL.
      error = err instanceof Error ? err.name : "network error";
    } finally {
      clearTimeout(timer);
    }

    await ctx.runMutation(internal.notifications.recordAttempt, { eventId, ok, error });
  },
});

/** Records the outcome; schedules a retry (30s, 60s, 2m, 4m) or gives up visibly. */
export const recordAttempt = internalMutation({
  args: {
    eventId: v.id("automationEvents"),
    ok: v.boolean(),
    error: v.optional(v.string()),
  },
  handler: async (ctx, { eventId, ok, error }): Promise<void> => {
    const event = await ctx.db.get(eventId);
    if (!event || event.status !== "pending") return;
    const attempts = event.attempts + 1;

    if (ok) {
      // Keep lastError: "attempts 2, sent, lastError Timeout" explains the retry.
      await ctx.db.patch(eventId, { status: "sent", attempts });
      return;
    }
    if (attempts >= MAX_ATTEMPTS) {
      await ctx.db.patch(eventId, { status: "failed", attempts, lastError: error });
      return;
    }
    await ctx.db.patch(eventId, { attempts, lastError: error });
    const delayMs = 30_000 * 2 ** (attempts - 1);
    await ctx.scheduler.runAfter(delayMs, internal.notifications.send, { eventId });
  },
});
