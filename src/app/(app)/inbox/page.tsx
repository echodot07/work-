import type { Metadata } from "next";
import Link from "next/link";
import { Inbox as InboxIcon } from "lucide-react";
import { requireCtx } from "@/lib/context";
import { loadBoard } from "@/lib/services/workspace";
import { addDays } from "@/lib/time";
import { markDuplicates } from "@/lib/ranking/linking";
import { recordIsSuspicious } from "@/lib/ai/untrusted";
import { RecordRow } from "@/components/record-row";
import { Card, cx, EmptyState, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Inbox" };

const FILTERS = [
  { id: "all", label: "Everything" },
  { id: "waiting", label: "Waiting on you" },
  { id: "direct", label: "Sent to you" },
  { id: "automated", label: "Automated" },
] as const;

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  const ctx = await requireCtx();
  const { filter = "all" } = await searchParams;
  const [board, raw] = await Promise.all([loadBoard(ctx, null), ctx.repo.listRecords({ since: addDays(ctx.now, -14) })]);
  const clientById = new Map(board.clients.map((c) => [c.id, c]));
  const recordToPriority = new Map(board.priorities.flatMap((p) => p.recordIds.map((id) => [id, p.id] as const)));

  const records = markDuplicates(raw)
    .filter((r) => r.kind === "email" || r.kind === "message")
    .filter((r) => !ctx.scope || r.clientId === ctx.scope)
    .filter((r) => r.occurredAt <= ctx.now.toISOString());
  const duplicates = records.filter((r) => r.duplicateOf).length;
  const visible = records
    .filter((r) => !r.duplicateOf)
    .filter((r) =>
      filter === "waiting" ? r.flags.awaitingMyReply && !r.flags.automated : filter === "direct" ? r.flags.directlyAddressed && !r.flags.automated : filter === "automated" ? r.flags.automated : true,
    )
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

  return (
    <div className="animate-fade-up">
      <PageHeader title="Inbox" description="Email and chat from every connected source, newest first. Open any message to see its full context." />
      <nav aria-label="Inbox filters" className="mb-4 flex gap-1 overflow-x-auto">
        {FILTERS.map((f) => (
          <Link
            key={f.id}
            href={f.id === "all" ? "/inbox" : `/inbox?filter=${f.id}`}
            aria-current={filter === f.id ? "page" : undefined}
            className={cx("whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-medium", filter === f.id ? "bg-ink text-bg" : "text-ink-2 hover:bg-surface-2")}
          >
            {f.label}
          </Link>
        ))}
      </nav>
      {visible.length ? (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-line">
            {visible.map((r) => (
              <RecordRow
                key={r.id}
                r={r}
                client={r.clientId ? clientById.get(r.clientId) : undefined}
                priorityId={recordToPriority.get(r.id) ?? null}
                now={ctx.now.toISOString()}
                tz={ctx.tz}
                suspicious={recordIsSuspicious(r)}
              />
            ))}
          </ul>
        </Card>
      ) : (
        <EmptyState icon={InboxIcon} title={filter === "waiting" ? "No one is waiting on you" : "No messages here"}>
          {ctx.mode === "live" ? "Messages from connected accounts in the last 14 days appear here." : "Try another filter or client workspace."}
        </EmptyState>
      )}
      {duplicates > 0 && (
        <p className="mt-3 text-[13px] text-muted">
          {duplicates} duplicate {duplicates === 1 ? "copy" : "copies"} (the same message synced through another mailbox) hidden.
        </p>
      )}
    </div>
  );
}
