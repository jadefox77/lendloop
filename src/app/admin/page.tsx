"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { LoanCard } from "@/components/LoanCard";
import { RequireSignIn } from "@/components/RequireSignIn";
import { Badge, Button, Card, Empty, Loading, PageTitle } from "@/components/ui";

export default function AdminPage() {
  return (
    <RequireSignIn>
      <AdminGate />
    </RequireSignIn>
  );
}

function AdminGate() {
  const me = useQuery(api.users.me);
  if (me === undefined) return <Loading />;
  // UX only. Even without this check, adminList and setTrustedLender
  // refuse non-admins inside Convex.
  if (me?.role !== "admin") return <Empty>This page is for admins.</Empty>;
  return <Admin />;
}

function Admin() {
  const loans = useQuery(api.loans.adminList);
  const users = useQuery(api.users.adminList);
  const setTrusted = useMutation(api.users.setTrustedLender);

  return (
    <>
      <PageTitle title="Admin" subtitle="All loans and lenders. Remove listings from the All tools page." />

      <h2 className="mb-3 font-medium">People</h2>
      {users === undefined ? (
        <Loading />
      ) : (
        <Card className="mb-8 divide-y divide-line p-0">
          {users.map((u) => (
            <div key={u._id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <span className="flex items-center gap-2">
                {u.firstName}
                {u.role === "admin" && <span className="text-xs text-muted">admin</span>}
                {u.trustedLender && <Badge kind="trusted" />}
              </span>
              <Button variant="secondary" onClick={() => void setTrusted({ userId: u._id, trusted: !u.trustedLender })}>
                {u.trustedLender ? "Remove Trusted Lender" : "Mark Trusted Lender"}
              </Button>
            </div>
          ))}
        </Card>
      )}

      <h2 className="mb-3 font-medium">All loans</h2>
      {loans === undefined ? (
        <Loading />
      ) : loans.length === 0 ? (
        <Empty>No loans yet.</Empty>
      ) : (
        <ul className="space-y-3">
          {loans.map((loan) => (
            <li key={loan._id}>
              <LoanCard loan={loan} people={<>{loan.lender.firstName} → {loan.borrower.firstName}</>} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
