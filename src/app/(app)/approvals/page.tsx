import type { Metadata } from "next";
import { CheckCheck } from "lucide-react";
import { requireCtx } from "@/lib/context";
import type { StagedAction } from "@/lib/domain/types";
import { accountForAction } from "@/lib/actions/executors";
import { connectorFor } from "@/lib/connectors/registry";
import { ActionItem, type Readiness } from "@/components/action-item";
import { EmptyState, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Review queue" };

async function readiness(a: StagedAction, mode: "demo" | "live", workspaceId: string): Promise<Readiness> {
  const info = connectorFor(a.provider);
  if (mode === "demo") return { ok: false, note: "Demo mode: approving is recorded in the audit history, but nothing is sent or changed." };
  if (info.availability !== "available") return { ok: false, note: `${info.name} isn't available yet, so this can't be performed.` };
  const conn = await accountForAction(workspaceId, a);
  if (!conn) return { ok: false, note: `${info.name} isn't connected.` };
  if (conn.status === "needs_reauth") return { ok: false, note: `${info.name} (${conn.accountEmail}) needs to be reconnected.` };
  if (!conn.sendEnabled)
    return {
      ok: false,
      note: `${info.name} (${conn.accountEmail}) is connected read-only. Turn on ${a.provider === "gmail" ? "sending" : "editing"} for that account to let work perform approved actions.`,
    };
  return { ok: true, note: `Will run through ${info.name} as ${conn.accountEmail}, using the permission you granted.` };
}

export default async function ApprovalsPage() {
  const ctx = await requireCtx();
  const [actions, clients] = await Promise.all([ctx.repo.listActions(), ctx.repo.listClients()]);
  const clientById = new Map(clients.map((c) => [c.id, c]));
  const scoped = actions.filter((a) => !ctx.scope || a.clientId === ctx.scope);
  const ready = new Map(await Promise.all(scoped.map(async (a) => [a.id, await readiness(a, ctx.mode, ctx.repo.workspaceId)] as const)));
  const groups = [
    { id: "review", title: "Needs your review", items: scoped.filter((a) => a.status === "staged") },
    { id: "attention", title: "Needs attention", items: scoped.filter((a) => ["failed", "needs_review", "blocked", "approved", "executing"].includes(a.status)) },
    { id: "done", title: "Completed", items: scoped.filter((a) => a.status === "succeeded") },
    { id: "discarded", title: "Discarded", items: scoped.filter((a) => a.status === "rejected") },
  ];

  return (
    <div className="animate-fade-up mx-auto max-w-3xl">
      <PageHeader
        title="Review queue"
        description="Replies, calendar changes and task updates wait here. Each one runs only after you approve the exact action, once."
      />
      {scoped.length === 0 ? (
        <EmptyState icon={CheckCheck} title="Nothing waiting for review">
          Open any item on your Attention list and choose a next step, like drafting a reply. It lands here first.
        </EmptyState>
      ) : (
        <div className="space-y-10">
          {groups
            .filter((g) => g.items.length)
            .map((g) => (
              <section key={g.id} aria-labelledby={`${g.id}-h`}>
                <h2 id={`${g.id}-h`} className="mb-3 font-display text-[18px] font-extrabold">
                  {g.title} <span className="font-sans text-[13px] font-semibold text-muted">{g.items.length}</span>
                </h2>
                <div className="space-y-4">
                  {g.items.map((a) => (
                    <ActionItem key={a.id} a={a} client={a.clientId ? clientById.get(a.clientId) : undefined} readiness={ready.get(a.id)!} tz={ctx.tz} />
                  ))}
                </div>
              </section>
            ))}
        </div>
      )}
    </div>
  );
}
