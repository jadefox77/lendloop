"use client";

import { SignInButton } from "@clerk/nextjs";
import { Authenticated, Unauthenticated, useQuery } from "convex/react";
import Link from "next/link";
import { api } from "@convex/_generated/api";
import { Button, Card, Empty, Loading } from "@/components/ui";
import { categoryLabel } from "@/lib/format";

export default function Home() {
  // Public query: returns only name and category, never the owner.
  const tools = useQuery(api.tools.listPublic);

  return (
    <div className="space-y-10">
      <section className="space-y-4 pt-6 text-center">
        <h1 className="text-4xl font-semibold tracking-tight">
          Lend<span className="text-accent">Loop</span>
        </h1>
        <p className="text-lg text-muted">Borrow what you need. Lend what you don&apos;t.</p>
        <Unauthenticated>
          <SignInButton mode="modal">
            <Button className="px-5 py-2 text-base">Sign in to lend or borrow</Button>
          </SignInButton>
        </Unauthenticated>
        <Authenticated>
          <Link href="/board" className="inline-block rounded-md bg-accent px-5 py-2 font-medium text-accent-fg">
            Go to the board
          </Link>
        </Authenticated>
      </section>

      <section>
        <h2 className="mb-3 text-sm font-medium uppercase tracking-wide text-muted">Available now</h2>
        {tools === undefined ? (
          <Loading />
        ) : tools.length === 0 ? (
          <Empty>Nothing listed yet. Be the first to lend something.</Empty>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {tools.map((tool) => (
              <li key={tool._id}>
                <Card>
                  <p className="font-medium">{tool.name}</p>
                  <p className="text-sm text-muted">{categoryLabel(tool.category)}</p>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
