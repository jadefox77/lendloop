import type { ButtonHTMLAttributes, ReactNode } from "react";

type Variant = "primary" | "secondary" | "danger";

const variants: Record<Variant, string> = {
  primary: "bg-accent text-accent-fg hover:opacity-90",
  secondary: "border border-line bg-surface hover:bg-background",
  danger: "border border-red-300 text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950",
};

export function Button({
  variant = "primary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      className={`rounded-md px-3 py-1.5 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${className}`}
      {...props}
    />
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-lg border border-line bg-surface p-4 ${className}`}>{children}</div>;
}

export function PageTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="mb-6">
      <h1 className="text-2xl font-semibold">{title}</h1>
      {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-lg border border-dashed border-line p-6 text-center text-sm text-muted">{children}</p>;
}

export function Loading() {
  return <p className="text-sm text-muted">Loading…</p>;
}

export function ErrorText({ message }: { message: string | null }) {
  if (!message) return null;
  return <p className="text-sm text-red-600 dark:text-red-400" role="alert">{message}</p>;
}

const badgeStyles: Record<string, string> = {
  available: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  on_loan: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  requested: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
  approved: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  declined: "bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-300",
  returned: "bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-300",
  overdue: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
  trusted: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300",
};

const badgeLabels: Record<string, string> = {
  available: "Available",
  on_loan: "On loan",
  requested: "Requested",
  approved: "Active",
  declined: "Declined",
  returned: "Returned",
  overdue: "Overdue",
  trusted: "Trusted Lender",
};

export function Badge({ kind }: { kind: string }) {
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${badgeStyles[kind] ?? badgeStyles.declined}`}>
      {badgeLabels[kind] ?? kind}
    </span>
  );
}

export const inputClass =
  "w-full rounded-md border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-accent";
