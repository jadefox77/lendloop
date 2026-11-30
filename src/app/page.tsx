"use client";

// Temporary page to prove sign-in and roles work. Step 4 replaces it.
import { SignInButton, UserButton } from "@clerk/nextjs";
import { AuthLoading, Authenticated, Unauthenticated, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-xl space-y-4 p-8">
      <h1 className="text-3xl font-semibold">LendLoop</h1>
      <p className="text-neutral-500">Borrow what you need. Lend what you don&apos;t.</p>
      <AuthLoading>
        <p>Loading…</p>
      </AuthLoading>
      <Unauthenticated>
        <SignInButton mode="modal">
          <button className="rounded-md bg-emerald-600 px-4 py-2 text-white hover:bg-emerald-700">
            Sign in to lend or borrow
          </button>
        </SignInButton>
      </Unauthenticated>
      <Authenticated>
        <WhoAmI />
      </Authenticated>
    </main>
  );
}


function WhoAmI() {
  const me = useQuery(api.users.me);
  return (
    <div className="flex items-center gap-3">
      <UserButton />
      <span>
        {!me
          ? "Setting up your account…"
          : `Signed in as ${me.firstName} · role: ${me.role}${me.trustedLender ? " · Trusted Lender" : ""}`}
      </span>
    </div>
  );
}

