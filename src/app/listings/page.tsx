"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { RequireSignIn } from "@/components/RequireSignIn";
import { ToolForm } from "@/components/ToolForm";
import { Badge, Button, Card, Empty, ErrorText, Loading, PageTitle } from "@/components/ui";
import { errorMessage } from "@/lib/errors";
import { capitalize, categoryLabel } from "@/lib/format";

export default function ListingsPage() {
  return (
    <RequireSignIn>
      <Listings />
    </RequireSignIn>
  );
}

function Listings() {
  const tools = useQuery(api.tools.myListings);
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const remove = useMutation(api.tools.remove);
  const [editing, setEditing] = useState<Id<"tools"> | null>(null);
  const [error, setError] = useState<string | null>(null);

  return (
    <>
      <PageTitle title="My listings" subtitle="Tools you lend to neighbours." />
      <Card className="mb-6">
        <h2 className="mb-3 font-medium">List a tool</h2>
        <ToolForm submitLabel="List tool" onSubmit={(input) => create(input)} />
      </Card>

      <ErrorText message={error} />
      {tools === undefined ? (
        <Loading />
      ) : tools.length === 0 ? (
        <Empty>You haven&apos;t listed anything yet.</Empty>
      ) : (
        <ul className="space-y-3">
          {tools.map((tool) => (
            <li key={tool._id}>
              <Card>
                {editing === tool._id ? (
                  <ToolForm
                    initial={tool}
                    submitLabel="Save"
                    onCancel={() => setEditing(null)}
                    onSubmit={async (input) => {
                      await update({ toolId: tool._id, ...input });
                      setEditing(null);
                    }}
                  />
                ) : (
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-medium">{tool.name}</p>
                      <p className="text-sm text-muted">
                        {categoryLabel(tool.category)} · {capitalize(tool.condition)} condition
                      </p>
                      {tool.description && <p className="mt-1 text-sm">{tool.description}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge kind={tool.status} />
                      <Button variant="secondary" onClick={() => setEditing(tool._id)}>Edit</Button>
                      <Button
                        variant="danger"
                        onClick={async () => {
                          if (!confirm(`Delete "${tool.name}"? Open requests for it will be declined.`)) return;
                          setError(null);
                          try {
                            await remove({ toolId: tool._id });
                          } catch (err) {
                            setError(errorMessage(err));
                          }
                        }}
                      >
                        Delete
                      </Button>
                    </div>
                  </div>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
