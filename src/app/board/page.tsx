"use client";

import { useMutation, useQuery } from "convex/react";
import { useState, type FormEvent, type ReactNode } from "react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { CATEGORIES, type Category } from "@convex/lib/validators";
import { RequireSignIn } from "@/components/RequireSignIn";
import { Badge, Button, Card, Empty, ErrorText, Loading, PageTitle, inputClass } from "@/components/ui";
import { errorMessage } from "@/lib/errors";
import { capitalize, categoryLabel, localToday } from "@/lib/format";

export default function BoardPage() {
  return (
    <RequireSignIn>
      <Board />
    </RequireSignIn>
  );
}

function Board() {
  const [category, setCategory] = useState<Category | "">("");
  const tools = useQuery(api.tools.browse, category ? { category } : {});
  const me = useQuery(api.users.me);
  const adminRemove = useMutation(api.tools.adminRemove);

  return (
    <>
      <PageTitle title="All tools" subtitle="Everything your neighbours are lending, with availability." />
      <div className="mb-4 flex flex-wrap gap-2">
        <FilterChip active={category === ""} onClick={() => setCategory("")}>All</FilterChip>
        {CATEGORIES.map((c) => (
          <FilterChip key={c} active={category === c} onClick={() => setCategory(c)}>
            {categoryLabel(c)}
          </FilterChip>
        ))}
      </div>

      {tools === undefined ? (
        <Loading />
      ) : tools.length === 0 ? (
        <Empty>No tools in this category yet.</Empty>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {tools.map((tool) => (
            <li key={tool._id}>
              <Card className="flex h-full flex-col gap-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">{tool.name}</p>
                    <p className="text-sm text-muted">
                      {categoryLabel(tool.category)} · {capitalize(tool.condition)} condition
                    </p>
                  </div>
                  <Badge kind={tool.status} />
                </div>
                {tool.description && <p className="text-sm">{tool.description}</p>}
                <p className="flex items-center gap-2 text-sm text-muted">
                  Lent by {tool.isMine ? "you" : tool.owner.firstName}
                  {tool.owner.trustedLender && <Badge kind="trusted" />}
                </p>
                <div className="mt-auto pt-1">
                  {tool.isMine ? null : tool.iRequested ? (
                    <p className="text-sm text-muted">You&apos;ve asked to borrow this.</p>
                  ) : (
                    <RequestForm toolId={tool._id} />
                  )}
                  {me?.role === "admin" && (
                    <Button
                      variant="danger"
                      className="mt-2"
                      onClick={() => {
                        if (confirm(`Remove "${tool.name}" for everyone?`)) {
                          void adminRemove({ toolId: tool._id });
                        }
                      }}
                    >
                      Remove listing (admin)
                    </Button>
                  )}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function FilterChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`rounded-full border px-3 py-1 text-sm ${active ? "border-accent bg-accent text-accent-fg" : "border-line bg-surface text-muted hover:text-foreground"}`}
    >
      {children}
    </button>
  );
}

function RequestForm({ toolId }: { toolId: Id<"tools"> }) {
  const request = useMutation(api.loans.request);
  const [open, setOpen] = useState(false);
  const [startDate, setStartDate] = useState(localToday());
  const [endDate, setEndDate] = useState(localToday());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!open) return <Button onClick={() => setOpen(true)}>Ask to borrow</Button>;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await request({ toolId, startDate, endDate });
      setOpen(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-2">
      <div className="grid grid-cols-2 gap-2">
        <label className="grid gap-1 text-xs text-muted">
          From
          <input type="date" className={inputClass} value={startDate} min={localToday()} onChange={(e) => setStartDate(e.target.value)} required />
        </label>
        <label className="grid gap-1 text-xs text-muted">
          Until
          <input type="date" className={inputClass} value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} required />
        </label>
      </div>
      <div className="flex items-center gap-2">
        <Button type="submit" disabled={busy}>{busy ? "Sending…" : "Send request"}</Button>
        <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
      <ErrorText message={error} />
    </form>
  );
}
