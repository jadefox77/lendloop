"use client";

import type { FunctionReturnType } from "convex/server";
import { useState, type ReactNode } from "react";
import type { api } from "@convex/_generated/api";
import { errorMessage } from "@/lib/errors";
import { shortDate, timeAgo } from "@/lib/format";
import { Badge, Button, Card, ErrorText } from "./ui";

export type LoanView = FunctionReturnType<typeof api.loans.myRequests>[number];

export type LoanAction = {
  label: string;
  variant?: "primary" | "secondary" | "danger";
  run: () => Promise<unknown>;
};

/** One loan with its status, dates, the other person and recent automation. */
export function LoanCard({
  loan,
  people,
  actions = [],
}: {
  loan: LoanView;
  people: ReactNode;
  actions?: LoanAction[];
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: LoanAction) {
    setBusy(true);
    setError(null);
    try {
      await action.run();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">{loan.tool?.name ?? "Removed tool"}</p>
          <p className="text-sm text-muted">
            {shortDate(loan.startDate)} – {shortDate(loan.endDate)} · {people}
          </p>
        </div>
        <div className="flex gap-1">
          <Badge kind={loan.status} />
          {loan.overdue && <Badge kind="overdue" />}
        </div>
      </div>
      {loan.lastAutomation && (
        <p className="mt-2 text-xs text-muted">
          {loan.lastAutomation.kind === "overdue_reminder" ? "Reminder" : "Notification"}{" "}
          {loan.lastAutomation.status === "failed" ? "failed" : loan.lastAutomation.status === "pending" ? "queued" : "sent"}{" "}
          {timeAgo(loan.lastAutomation.at)}
        </p>
      )}
      {actions.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {actions.map((a) => (
            <Button key={a.label} variant={a.variant ?? "primary"} disabled={busy} onClick={() => run(a)}>
              {a.label}
            </Button>
          ))}
          <ErrorText message={error} />
        </div>
      )}
    </Card>
  );
}
