"use client";

import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { LoanCard } from "@/components/LoanCard";
import { RequireSignIn } from "@/components/RequireSignIn";
import { Badge, Empty, Loading, PageTitle } from "@/components/ui";

export default function RequestsPage() {
  return (
    <RequireSignIn>
      <MyRequests />
    </RequireSignIn>
  );
}

function MyRequests() {
  const loans = useQuery(api.loans.myRequests);
  return (
    <>
      <PageTitle title="My requests" subtitle="Tools you've asked to borrow." />
      {loans === undefined ? (
        <Loading />
      ) : loans.length === 0 ? (
        <Empty>No requests yet. Find something on the board.</Empty>
      ) : (
        <ul className="space-y-3">
          {loans.map((loan) => (
            <li key={loan._id}>
              <LoanCard
                loan={loan}
                people={
                  <span className="inline-flex items-center gap-1">
                    from {loan.lender.firstName}
                    {loan.lender.trustedLender && <Badge kind="trusted" />}
                  </span>
                }
              />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
