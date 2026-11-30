import { convexTest } from "convex-test";
import { createHmac, randomUUID } from "node:crypto";
import { beforeEach, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { todayIso } from "./lib/dates";

const SECRET = "inbound-secret";
beforeEach(() => { process.env.N8N_TO_CONVEX_SECRET = SECRET; });

function signed(method: string, path: string, body = "", opts: { secret?: string; ts?: number; nonce?: string; signPath?: string; signMethod?: string } = {}) {
  const ts = String(opts.ts ?? Math.floor(Date.now() / 1000));
  const nonce = opts.nonce ?? randomUUID();
  const sig = createHmac("sha256", opts.secret ?? SECRET).update(`${ts}.${nonce}.${opts.signMethod ?? method}.${opts.signPath ?? path}.${body}`).digest("hex");
  return [path, { method, body: method === "GET" ? undefined : body, headers: { "x-lendloop-timestamp": ts, "x-lendloop-nonce": nonce, "x-lendloop-signature": `sha256=${sig}` } }] as const;
}

async function setupOverdue() {
  const t = convexTest(schema, modules);
  const as = (sub: string, name: string) => t.withIdentity({ subject: sub, issuer: "https://c", tokenIdentifier: `https://c|${sub}`, givenName: name });
  const ada = as("a", "Ada"), bo = as("b", "Bo");
  await ada.mutation(api.users.store, {}); await bo.mutation(api.users.store, {});
  const drill = await ada.mutation(api.tools.create, { name: "Drill", category: "power_tools", condition: "good", description: "" });
  const loanId = await bo.mutation(api.loans.request, { toolId: drill, startDate: todayIso(), endDate: todayIso() });
  await ada.mutation(api.loans.approve, { loanId });
  await t.mutation(internal.devTools.backdateLoan, { loanId, daysOverdue: 2 });
  return { t, loanId, bo };
}

test("GET /n8n/overdue: valid signature works, everything else is 401", async () => {
  const { t, loanId } = await setupOverdue();
  const ok = await t.fetch(...signed("GET", "/n8n/overdue"));
  expect(ok.status).toBe(200);
  const data = await ok.json();
  expect(data.date).toBe(todayIso());
  expect(data.loans).toEqual([{ loanId, borrower: { userId: expect.any(String), firstName: "Bo" }, endDate: expect.any(String), daysOverdue: 2 }]);

  const nonce = randomUUID();
  expect((await t.fetch(...signed("GET", "/n8n/overdue", "", { nonce }))).status).toBe(200);
  expect((await t.fetch(...signed("GET", "/n8n/overdue", "", { nonce }))).status).toBe(401); // replay
  expect((await t.fetch(...signed("GET", "/n8n/overdue", "", { secret: "wrong" }))).status).toBe(401);
  expect((await t.fetch(...signed("GET", "/n8n/overdue", "", { ts: Math.floor(Date.now() / 1000) - 600 }))).status).toBe(401);
  expect((await t.fetch(...signed("GET", "/n8n/overdue", "", { signPath: "/n8n/reminder-status" }))).status).toBe(401);
  expect((await t.fetch("/n8n/overdue", { method: "GET" })).status).toBe(401);
  delete process.env.N8N_TO_CONVEX_SECRET;
  expect((await t.fetch(...signed("GET", "/n8n/overdue"))).status).toBe(401); // fail closed
});

test("POST /n8n/reminder-status is idempotent per loan per day", async () => {
  const { t, loanId, bo } = await setupOverdue();
  const date = todayIso();
  const post = (b: object) => t.fetch(...signed("POST", "/n8n/reminder-status", JSON.stringify(b)));

  const failed = await post({ loanId, date, status: "failed", error: "smtp down" });
  expect(await failed.json()).toEqual({ ok: true, result: "created" });
  // still listed: no successful reminder yet today
  expect((await (await t.fetch(...signed("GET", "/n8n/overdue"))).json()).loans).toHaveLength(1);

  expect(await (await post({ loanId, date, status: "sent" })).json()).toEqual({ ok: true, result: "updated" });
  expect(await (await post({ loanId, date, status: "sent" })).json()).toEqual({ ok: true, result: "duplicate" });
  expect(await (await post({ loanId, date, status: "failed" })).json()).toEqual({ ok: true, result: "duplicate" });

  const rows = await t.run((ctx) => ctx.db.query("automationEvents").collect());
  const reminders = rows.filter((r) => r.kind === "overdue_reminder");
  expect(reminders).toHaveLength(1);
  expect(reminders[0]).toMatchObject({ status: "sent", attempts: 2, lastError: "smtp down" });
  // reminded today -> not listed again
  expect((await (await t.fetch(...signed("GET", "/n8n/overdue"))).json()).loans).toHaveLength(0);
  // borrower sees it on the card
  expect((await bo.query(api.loans.myRequests, {}))[0].lastAutomation).toMatchObject({ kind: "overdue_reminder", status: "sent" });

  expect((await post({ loanId: "nope", date, status: "sent" })).status).toBe(404);
  expect((await post({ loanId, date: "2099-01-01", status: "sent" })).status).toBe(400);
  expect((await post({ loanId, date, status: "maybe" })).status).toBe(400);
  // body tampered after signing
  const [path, init] = signed("POST", "/n8n/reminder-status", JSON.stringify({ loanId, date, status: "sent" }));
  expect((await t.fetch(path, { ...init, body: JSON.stringify({ loanId, date, status: "failed" }) })).status).toBe(401);
});

test("expired nonces are purged", async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.webhooks.consumeNonce, { nonce: "old-nonce-123456789", expiresAt: Date.now() - 1000 });
  await t.mutation(internal.webhooks.consumeNonce, { nonce: "new-nonce-123456789", expiresAt: Date.now() + 100000 });
  expect(await t.mutation(internal.webhooks.purgeExpiredNonces, {})).toBe(1);
});
