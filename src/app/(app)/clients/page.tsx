import type { Metadata } from "next";
import { Lock } from "lucide-react";
import { requireCtx } from "@/lib/context";
import { ClientList } from "@/components/client-editor";
import { Card, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Client workspaces" };

export default async function ClientsPage() {
  const ctx = await requireCtx();
  const [clients, records] = await Promise.all([ctx.repo.listClients(), ctx.repo.listRecords({ limit: 5000 })]);
  const counts: Record<string, number> = {};
  let unassigned = 0;
  for (const r of records) {
    if (r.clientId) counts[r.clientId] = (counts[r.clientId] ?? 0) + 1;
    else unassigned++;
  }
  return (
    <div className="animate-fade-up mx-auto max-w-3xl">
      <PageHeader
        title="Client workspaces"
        description="Tell work who your clients are, and it sorts every email, meeting and task by client. Then pick a client in the sidebar to see only their work."
      />
      {clients.length === 0 && (
        <Card className="mb-6 p-5 text-[14px] text-ink-2">
          <h2 className="font-display text-[16px] font-bold text-ink">Add your first client</h2>
          <p className="mt-1">
            All you need is the client&apos;s name and the end of their email addresses. For example, if your contacts write from <em>dana@acmestudio.com</em>, enter{" "}
            <strong>acmestudio.com</strong>. Don&apos;t work with clients? You can skip this; everything still shows under <strong>All clients</strong>.
          </p>
        </Card>
      )}
      {clients.length > 0 && (
      <Card className="mb-6 flex gap-3 p-4 text-[14px]">
        <Lock aria-hidden className="mt-0.5 size-4 shrink-0 text-accent-text" />
        <p className="text-ink-2">
          <strong className="font-semibold text-ink">Clear separation.</strong> When a client is selected, Attention, Inbox, Calendar, the briefing and Ask work only use that client&apos;s
          records, so answers about one client never draw on another&apos;s data.
          {unassigned > 0 && ` ${unassigned} item${unassigned === 1 ? " doesn't" : "s don't"} match any client yet and only appear under All clients.`}
        </p>
      </Card>
      )}
      <ClientList clients={clients} counts={counts} startOpen={clients.length === 0} />
    </div>
  );
}
