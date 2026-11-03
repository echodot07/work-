"use client";

import type { Client, WorkRecord } from "@/lib/domain/types";
import { relativeLabel } from "@/lib/time";
import { Badge, ClientTag, cx, SampleBadge, SourceChip } from "@/components/ui";
import { openDossier } from "@/components/dossier/open";

export function RecordRow({ r, client, priorityId, now, tz, suspicious }: { r: WorkRecord; client?: Client; priorityId: string | null; now: string; tz: string; suspicious?: boolean }) {
  const initials = r.author.name
    .split(/\s+/)
    .map((s) => s[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <li className="relative">
      <div className={cx("flex gap-3 px-4 py-3 transition-colors hover:bg-surface-2 sm:px-5", r.flags.automated && "is-dim")}>
        <span
          aria-hidden
          className="grid size-9 shrink-0 place-items-center rounded-full border-2 bg-surface-2 text-[12px] font-bold text-ink-2"
          style={{ borderColor: client?.color ?? "var(--line-strong)" }}
        >
          {initials}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
            <span className="font-semibold text-ink">{r.author.name}</span>
            <ClientTag client={client} className="text-[12px]" />
            <SourceChip provider={r.provider} compact sample={r.isSample} />
            {r.flags.awaitingMyReply && <Badge tone="now">Waiting on you</Badge>}
            {suspicious && <Badge tone="danger">Caution</Badge>}
            {r.flags.automated && <Badge>Automated</Badge>}
            {r.isSample && <SampleBadge />}
            <span className="ml-auto shrink-0 text-[12px] text-muted">{relativeLabel(r.occurredAt, new Date(now), tz)}</span>
          </div>
          <p className="mt-0.5 truncate text-[15px] font-semibold text-ink">
            {priorityId ? (
              <button onClick={() => openDossier(priorityId)} className="text-left after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-accent">
                {r.title}
              </button>
            ) : (
              r.title
            )}
          </p>
          <p className="line-clamp-1 text-[13px] text-muted">{r.snippet}</p>
        </div>
      </div>
    </li>
  );
}
