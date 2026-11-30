import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createHmac } from "node:crypto";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { todayIso } from "./lib/dates";

beforeEach(() => {
  vi.useFakeTimers();
  process.env.N8N_NOTIFY_WEBHOOK_URL = "http://n8n.test/webhook/lendloop-loan-events";
  process.env.CONVEX_TO_N8N_SECRET = "test-secret";
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

async function setup() {
  const t = convexTest(schema, modules);
  const as = (sub: string, name: string) => t.withIdentity({ subject: sub, issuer: "https://clerk.test", tokenIdentifier: `https://clerk.test|${sub}`, givenName: name });
  const ada = as("user_ada", "Ada"), bo = as("user_bo", "Bo");
  await ada.mutation(api.users.store, {}); await bo.mutation(api.users.store, {});
  const drill = await ada.mutation(api.tools.create, { name: "Drill", category: "power_tools", condition: "good", description: "" });
  return { t, ada, bo, drill };
}

test("request sends one signed, minimal webhook", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response("{}", { status: 200 }); }));
  const { t, bo, drill } = await setup();
  const loanId = await bo.mutation(api.loans.request, { toolId: drill, startDate: todayIso(), endDate: todayIso() });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(calls).toHaveLength(1);
  const h = calls[0].init.headers as Record<string, string>;
  const body = calls[0].init.body as string;
  const expected = createHmac("sha256", "test-secret").update(`${h["x-lendloop-timestamp"]}.${body}`).digest("hex");
  expect(h["x-lendloop-signature"]).toBe(`sha256=${expected}`);
  const payload = JSON.parse(body);
  expect(Object.keys(payload).sort()).toEqual(["endDate", "eventId", "loanId", "recipient", "startDate", "status", "type"]);
  expect(payload.recipient.firstName).toBe("Ada");
  expect(Object.keys(payload.recipient).sort()).toEqual(["firstName", "userId"]);
  expect(payload.type).toBe("loan.requested");
  expect(payload.loanId).toBe(loanId);
  const events = await t.run((ctx) => ctx.db.query("automationEvents").collect());
  expect(events).toHaveLength(1);
  expect(events[0].status).toBe("sent");
});

test("approve notifies the borrower; failures retry then show as failed", async () => {
  let n = 0;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => { n++; const p = JSON.parse(init.body as string); return new Response("", { status: p.type === "loan.approved" ? 503 : 200 }); }));
  const { t, ada, bo, drill } = await setup();
  const loanId = await bo.mutation(api.loans.request, { toolId: drill, startDate: todayIso(), endDate: todayIso() });
  await ada.mutation(api.loans.approve, { loanId });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  const events = await t.run((ctx) => ctx.db.query("automationEvents").collect());
  const approved = events.find((e) => e.loanStatus === "approved")!;
  expect(approved.status).toBe("failed");
  expect(approved.attempts).toBe(5);
  expect(approved.lastError).toBe("HTTP 503");
  expect(n).toBe(6);
  const mine = await bo.query(api.loans.myRequests, {});
  expect(mine[0].lastAutomation?.status).toBe("failed");
});
