import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { todayIso } from "./dates";

/**
 * Shapes loans for the UI. Each person appears only as a first name
 * (plus the Trusted Lender badge for lenders). No Clerk ids, no tokens.
 */
export async function describeLoans(ctx: QueryCtx, loans: Doc<"loans">[]) {
  const users = new Map<Id<"users">, Doc<"users"> | null>();
  const tools = new Map<Id<"tools">, Doc<"tools"> | null>();
  const getUser = async (id: Id<"users">) => {
    if (!users.has(id)) users.set(id, await ctx.db.get(id));
    return users.get(id) ?? null;
  };
  const getTool = async (id: Id<"tools">) => {
    if (!tools.has(id)) tools.set(id, await ctx.db.get(id));
    return tools.get(id) ?? null;
  };
  const today = todayIso();

  return await Promise.all(
    loans.map(async (loan) => {
      const [tool, borrower, lender, lastEvent] = await Promise.all([
        getTool(loan.toolId),
        getUser(loan.borrowerId),
        getUser(loan.lenderId),
        ctx.db
          .query("automationEvents")
          .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
          .order("desc")
          .first(),
      ]);
      return {
        _id: loan._id,
        _creationTime: loan._creationTime,
        status: loan.status,
        startDate: loan.startDate,
        endDate: loan.endDate,
        overdue: loan.status === "approved" && loan.endDate < today,
        decidedAt: loan.decidedAt ?? null,
        returnedAt: loan.returnedAt ?? null,
        tool: tool ? { _id: tool._id, name: tool.name, category: tool.category } : null,
        borrower: { firstName: borrower?.firstName ?? "Unknown" },
        lender: {
          firstName: lender?.firstName ?? "Unknown",
          trustedLender: lender?.trustedLender ?? false,
        },
        lastAutomation: lastEvent
          ? { kind: lastEvent.kind, status: lastEvent.status, at: lastEvent._creationTime }
          : null,
      };
    }),
  );
}
