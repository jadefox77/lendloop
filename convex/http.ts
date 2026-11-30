import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { isIsoDate, todayIso } from "./lib/dates";
import { verifyN8nRequest } from "./lib/webhookAuth";

const MAX_BODY_BYTES = 10_000;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

const http = httpRouter();

/** n8n's daily job: which loans are overdue and still need today's reminder? */
http.route({
  path: "/n8n/overdue",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    if (!(await verifyN8nRequest(ctx, request, ""))) return json(401, { error: "unauthorized" });
    return json(200, await ctx.runQuery(internal.reminders.overdue, {}));
  }),
});

/** n8n reports one reminder: { loanId, date, status: "sent" | "failed", error? } */
http.route({
  path: "/n8n/reminder-status",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const rawBody = await request.text();
    if (rawBody.length > MAX_BODY_BYTES) return json(413, { error: "too large" });
    if (!(await verifyN8nRequest(ctx, request, rawBody))) return json(401, { error: "unauthorized" });

    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return json(400, { error: "invalid json" });
    }
    const { loanId, date, status, error } = (body ?? {}) as Record<string, unknown>;
    if (
      typeof loanId !== "string" ||
      typeof date !== "string" ||
      !isIsoDate(date) ||
      date > todayIso() ||
      (status !== "sent" && status !== "failed") ||
      (error !== undefined && typeof error !== "string")
    ) {
      return json(400, { error: "invalid body" });
    }

    const { result } = await ctx.runMutation(internal.reminders.recordReminder, {
      loanId,
      date,
      status,
      error,
    });
    if (result === "unknown_loan") return json(404, { error: "unknown loan" });
    return json(200, { ok: true, result });
  }),
});

export default http;
