// Permission and business-rule tests. Every check here runs against the real
// Convex functions (via convex-test), so they prove the rules are enforced
// on the server, not just hidden in the UI.
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { todayIso } from "./lib/dates";

const today = todayIso();
const plus = (n: number) =>
  new Date(Date.parse(today + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);

async function setup() {
  const t = convexTest(schema, modules);
  const as = (sub: string, name: string) =>
    t.withIdentity({
      subject: sub,
      issuer: "https://clerk.test",
      tokenIdentifier: `https://clerk.test|${sub}`,
      givenName: name,
    });
  const ada = as("user_ada", "Ada"); // lender
  const bo = as("user_bo", "Bo"); // borrower
  const cy = as("user_cy", "Cy"); // another user, later admin
  for (const u of [ada, bo, cy]) await u.mutation(api.users.store, {});
  const drill = await ada.mutation(api.tools.create, {
    name: " Drill ",
    category: "power_tools",
    condition: "good",
    description: "18V",
  });
  return { t, ada, bo, cy, drill };
}

describe("public page", () => {
  test("shows only name and category, no owner details", async () => {
    const { t, drill } = await setup();
    expect(await t.query(api.tools.listPublic, {})).toEqual([
      { _id: drill, name: "Drill", category: "power_tools" },
    ]);
  });

  test("signed-out callers can't use member queries", async () => {
    const { t } = await setup();
    await expect(t.query(api.tools.browse, {})).rejects.toThrow(/Sign in/);
  });
});

describe("listings", () => {
  test("only the owner can edit or delete a listing", async () => {
    const { bo, drill } = await setup();
    await expect(
      bo.mutation(api.tools.update, {
        toolId: drill, name: "x", category: "garden", condition: "new", description: "",
      }),
    ).rejects.toThrow(/Not found/); // NOT_FOUND, so ids can't be probed
    await expect(bo.mutation(api.tools.remove, { toolId: drill })).rejects.toThrow(/Not found/);
    await expect(bo.mutation(api.tools.adminRemove, { toolId: drill })).rejects.toThrow(/Admins only/);
  });
});

describe("borrow requests", () => {
  test("date and ownership rules", async () => {
    const { ada, bo, drill } = await setup();
    const req = (startDate: string, endDate: string) =>
      bo.mutation(api.loans.request, { toolId: drill, startDate, endDate });
    await expect(
      ada.mutation(api.loans.request, { toolId: drill, startDate: today, endDate: plus(2) }),
    ).rejects.toThrow(/own tool/);
    await expect(req(plus(-1), plus(2))).rejects.toThrow(/past/);
    await expect(req(plus(3), plus(2))).rejects.toThrow(/before/);
    await expect(req("2026-02-30", plus(2))).rejects.toThrow(/valid/);
    await expect(req(today, plus(40))).rejects.toThrow(/at most/);
    await req(today, plus(2));
    await expect(req(today, plus(2))).rejects.toThrow(/already/);
  });

  test("only the lender approves or marks returned; no double booking", async () => {
    const { t, ada, bo, cy, drill } = await setup();
    const loan = await bo.mutation(api.loans.request, { toolId: drill, startDate: today, endDate: plus(2) });
    const cyLoan = await cy.mutation(api.loans.request, { toolId: drill, startDate: plus(1), endDate: plus(2) });

    await expect(bo.mutation(api.loans.approve, { loanId: loan })).rejects.toThrow(/Not found/);
    await expect(cy.mutation(api.loans.approve, { loanId: loan })).rejects.toThrow(/Not found/);
    expect((await ada.query(api.loans.incoming, {})).length).toBe(2);
    expect((await bo.query(api.loans.myRequests, {}))[0].lender.firstName).toBe("Ada");

    await ada.mutation(api.loans.approve, { loanId: loan });
    await expect(ada.mutation(api.loans.approve, { loanId: cyLoan })).rejects.toThrow(/already out on loan/);

    const browse = await cy.query(api.tools.browse, {});
    expect(browse[0].status).toBe("on_loan");
    expect(browse[0].iRequested).toBe(true);
    expect(await t.query(api.tools.listPublic, {})).toEqual([]);
    await expect(ada.mutation(api.tools.remove, { toolId: drill })).rejects.toThrow(/out on loan/);

    await expect(bo.mutation(api.loans.markReturned, { loanId: loan })).rejects.toThrow(/Not found/);
    await ada.mutation(api.loans.markReturned, { loanId: loan });
    expect((await t.query(api.tools.listPublic, {})).length).toBe(1);
  });
});

describe("admin", () => {
  test("admin-only functions reject normal users", async () => {
    const { bo } = await setup();
    await expect(bo.query(api.loans.adminList, {})).rejects.toThrow(/Admins only/);
    await expect(bo.query(api.users.adminList, {})).rejects.toThrow(/Admins only/);
  });

  test("admin sees all loans, marks Trusted Lender, removes listings, all audited", async () => {
    const { t, bo, cy, drill } = await setup();
    await bo.mutation(api.loans.request, { toolId: drill, startDate: today, endDate: plus(2) });
    await cy.mutation(api.loans.request, { toolId: drill, startDate: plus(1), endDate: plus(2) });

    await t.mutation(internal.users.setRole, { clerkUserId: "user_cy", role: "admin" });
    expect((await cy.query(api.loans.adminList, {})).length).toBe(2);

    const adaId = (await cy.query(api.users.adminList, {})).find((u) => u.firstName === "Ada")!._id;
    await cy.mutation(api.users.setTrustedLender, { userId: adaId, trusted: true });
    expect((await bo.query(api.tools.browse, {}))[0].owner.trustedLender).toBe(true);

    await cy.mutation(api.tools.adminRemove, { toolId: drill, reason: "spam" });
    expect((await bo.query(api.loans.myRequests, {}))[0].status).toBe("declined");

    const audit = await t.run((ctx) => ctx.db.query("auditLog").collect());
    expect(audit.map((a) => a.action).sort()).toEqual([
      "tool.removed_by_admin",
      "user.role_changed",
      "user.trusted_lender_changed",
    ]);
  });
});

test("users.me returns only what the UI needs", async () => {
  const { bo } = await setup();
  expect(Object.keys((await bo.query(api.users.me, {}))!).sort()).toEqual([
    "_id", "firstName", "role", "trustedLender",
  ]);
});
