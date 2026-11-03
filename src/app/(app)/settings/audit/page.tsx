import type { Metadata } from "next";
import { History } from "lucide-react";
import { requireCtx } from "@/lib/context";
import { formatDateTime } from "@/lib/time";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { ResetDemoButton } from "@/components/reset-demo-button";

export const metadata: Metadata = { title: "Audit history" };

const TONE: Record<string, string> = {
  "action.succeeded": "bg-ok",
  "action.approved": "bg-accent",
  "action.failed": "bg-danger",
  "action.retryable": "bg-danger",
  "action.permanent": "bg-danger",
  "action.ambiguous": "bg-later",
  "action.blocked": "bg-later",
};

export default async function AuditPage() {
  const ctx = await requireCtx();
  const events = await ctx.repo.listAudit(300);
  return (
    <div className="animate-fade-up mx-auto max-w-3xl">
      <PageHeader
        title="Audit history"
        description="Every approval, action, connection change and AI request, newest first. This log is append-only."
        actions={ctx.mode === "demo" ? <ResetDemoButton /> : undefined}
      />
      {events.length === 0 ? (
        <EmptyState icon={History} title="No activity yet" />
      ) : (
        <Card className="p-2 sm:p-4">
          <ol>
            {events.map((e) => (
              <li key={e.id} className="grid grid-cols-[14px_1fr] gap-3 rounded-lg px-3 py-3 hover:bg-surface-2">
                <span aria-hidden className={`mt-2 size-2 rounded-full ${TONE[e.type] ?? "bg-line-strong"}`} />
                <div className="min-w-0">
                  <p className="text-[14px] text-ink">{e.summary}</p>
                  <p className="mt-0.5 text-[12px] text-muted">
                    {formatDateTime(e.at, ctx.tz)} · {e.actor} · <code className="font-mono">{e.type}</code>
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </Card>
      )}
    </div>
  );
}
