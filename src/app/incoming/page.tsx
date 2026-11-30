"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { LoanCard, type LoanAction, type LoanView } from "@/components/LoanCard";
import { RequireSignIn } from "@/components/RequireSignIn";
import { Empty, Loading, PageTitle } from "@/components/ui";

export default function IncomingPage() {
  return (
    <RequireSignIn>
      <Incoming />
    </RequireSignIn>
  );
}

function Incoming() {
  const loans = useQuery(api.loans.incoming);
  const approve = useMutation(api.loans.approve);
  const decline = useMutation(api.loans.decline);
  const markReturned = useMutation(api.loans.markReturned);

  // The buttons only reflect state. approve/decline/markReturned each check
  // in Convex that the caller is this loan's lender.
  function actionsFor(loan: LoanView): LoanAction[] {
    if (loan.status === "requested") {
      return [
        { label: "Approve", run: () => approve({ loanId: loan._id }) },
        { label: "Decline", variant: "secondary", run: () => decline({ loanId: loan._id }) },
      ];
    }
    if (loan.status === "approved") {
      return [{ label: "Mark returned", run: () => markReturned({ loanId: loan._id }) }];
    }
    return [];
  }

  return (
    <>
      <PageTitle title="Incoming requests" subtitle="Requests and loans for tools you own." />
      {loans === undefined ? (
        <Loading />
      ) : loans.length === 0 ? (
        <Empty>No requests for your tools yet.</Empty>
      ) : (
        <ul className="space-y-3">
          {loans.map((loan) => (
            <li key={loan._id}>
              <LoanCard loan={loan} people={<>for {loan.borrower.firstName}</>} actions={actionsFor(loan)} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
