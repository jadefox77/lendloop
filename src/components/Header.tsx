"use client";

import { SignInButton, UserButton } from "@clerk/nextjs";
import { Authenticated, Unauthenticated, useQuery } from "convex/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { api } from "@convex/_generated/api";
import { Button } from "./ui";

const links = [
  { href: "/board", label: "All tools" },
  { href: "/listings", label: "My listings" },
  { href: "/requests", label: "My requests" },
  { href: "/incoming", label: "Incoming" },
];

export function Header() {
  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex w-full max-w-4xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
        <Link href="/" className="text-lg font-semibold">
          Lend<span className="text-accent">Loop</span>
        </Link>
        <Authenticated>
          <Nav />
        </Authenticated>
        <div className="ml-auto">
          <Authenticated>
            <UserButton />
          </Authenticated>
          <Unauthenticated>
            <SignInButton mode="modal">
              <Button>Sign in</Button>
            </SignInButton>
          </Unauthenticated>
        </div>
      </div>
    </header>
  );
}

function Nav() {
  const pathname = usePathname();
  const me = useQuery(api.users.me);
  // Hiding the Admin link is cosmetic. Admin queries check the role in Convex.
  const all = me?.role === "admin" ? [...links, { href: "/admin", label: "Admin" }] : links;
  return (
    <nav className="flex flex-wrap gap-4 text-sm">
      {all.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          className={pathname === link.href ? "font-medium text-accent" : "text-muted hover:text-foreground"}
        >
          {link.label}
        </Link>
      ))}
    </nav>
  );
}
