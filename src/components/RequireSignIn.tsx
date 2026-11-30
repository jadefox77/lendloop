"use client";

import { SignInButton } from "@clerk/nextjs";
import { AuthLoading, Authenticated, Unauthenticated } from "convex/react";
import type { ReactNode } from "react";
import { Button, Card, Loading } from "./ui";

/**
 * UX only: shows a sign-in prompt instead of an empty page. The real check
 * is requireUser() inside every Convex function these pages call.
 */
export function RequireSignIn({ children }: { children: ReactNode }) {
  return (
    <>
      <AuthLoading>
        <Loading />
      </AuthLoading>
      <Unauthenticated>
        <Card className="text-center">
          <p className="mb-3">Sign in to lend or borrow.</p>
          <SignInButton mode="modal">
            <Button>Sign in</Button>
          </SignInButton>
        </Card>
      </Unauthenticated>
      <Authenticated>{children}</Authenticated>
    </>
  );
}
