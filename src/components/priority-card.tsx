"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Check, ChevronRight, Clock3, RotateCcw, ShieldAlert } from "lucide-react";
import type { Client, Priority } from "@/lib/domain/types";
import { setPriorityStateAction } from "@/app/actions";
import { ClientTag, cx, PROVIDER_META, SampleBadge } from "@/components/ui";
import { useToast } from "@/components/toast";
import { openDossier } from "@/components/dossier/open";

/** First sentence only: the full reasoning lives in the dossier. */
function firstSentence(text: string) {
  const m = text.match(/^.+?[.!?](?=\s|$)/);
  return (m ? m[0] : text).trim();
}

/**
 * One scannable row: title and due time on the first line, client and sources on the second,
 * and a one-sentence reason. Click anywhere to open the full dossier. Render inside <PriorityList>.
 */
export function PriorityCard({ p, client }: { p: Priority; client: Client | undefined; compact?: boolean }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const toast = useToast();
  const toggle = () =>
    start(async () => {
      const next = p.group === "handled" ? "open" : "handled";
      const res = await setPriorityStateAction(p.id, next);
      if (!res.ok) return toast(res.error, "error");
      toast(next === "handled" ? `Marked handled: ${p.title}` : `Reopened: ${p.title}`);
      router.refresh();
    });
  const active = p.group === "now" || p.group === "later";

  return (
    <li
      className={cx("group relative flex gap-3 px-4 py-3.5 transition hover:bg-surface-2/70 sm:px-5", pending && "opacity-60")}
      data-testid="priority-card"
      data-group={p.group}
    >
      <span
        aria-hidden
        className={cx("mt-1.5 size-2 shrink-0 rounded-full", p.suspicious ? "bg-danger" : p.group === "now" ? "bg-now" : p.group === "later" ? "bg-later" : "bg-line-strong")}
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-3">
          <h3 className="min-w-0 flex-1 text-[15px] font-semibold leading-snug text-ink">
            <button
              onClick={() => openDossier(p.id)}
              className="text-left after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-accent"
              aria-label={`Open dossier: ${p.title}`}
            >
              {p.title}
            </button>
          </h3>
          {p.dueLabel && active && (
            <span
              className={cx(
                "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-medium tabular-nums",
                p.group === "now" ? "bg-now-soft text-now" : "bg-surface-2 text-muted",
              )}
            >
              <Clock3 aria-hidden className="size-3" />
              {p.dueLabel}
            </span>
          )}
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-muted">
          <ClientTag client={client} className="text-[13px]" />
          <span className="inline-flex items-center gap-1" title={p.providers.map((pr) => PROVIDER_META[pr].label).join(", ")}>
            {p.providers.map((pr) => {
              const Icon = PROVIDER_META[pr].icon;
              return <Icon key={pr} aria-hidden className="size-3.5" />;
            })}
            <span className="sr-only">{p.providers.map((pr) => PROVIDER_META[pr].label).join(", ")}</span>
            {p.recordIds.length > 1 && <span>{p.recordIds.length} items</span>}
          </span>
          {p.effortMinutes != null && active && <span title="Estimated time to deal with this">~{p.effortMinutes} min</span>}
          {p.suspicious && (
            <span className="inline-flex items-center gap-1 font-medium text-danger">
              <ShieldAlert aria-hidden className="size-3.5" /> Caution
            </span>
          )}
          {p.isSample && <SampleBadge />}
        </div>

        {p.group !== "handled" && (
          <p className="mt-1.5 line-clamp-1 text-[13.5px] text-ink-2" title={p.why}>
            <span className="sr-only">Why it matters: </span>
            {firstSentence(p.why)}
          </p>
        )}
      </div>

      <div className="relative z-10 flex shrink-0 items-center gap-1 self-center">
        {p.group !== "quiet" && (
          <button
            onClick={toggle}
            disabled={pending}
            title={p.group === "handled" ? "Reopen" : "Mark handled"}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-transparent px-2 text-[13px] font-medium text-muted hover:border-line hover:bg-surface hover:text-ink sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
          >
            {p.group === "handled" ? <RotateCcw aria-hidden className="size-4" /> : <Check aria-hidden className="size-4" />}
            <span className="hidden md:inline">{p.group === "handled" ? "Reopen" : "Done"}</span>
            <span className="sr-only">{p.group === "handled" ? "Reopen" : "Mark handled"}: {p.title}</span>
          </button>
        )}
        <ChevronRight aria-hidden className="size-4 text-line-strong group-hover:text-muted" />
      </div>
    </li>
  );
}

/** Groups rows into one bordered list instead of a stack of separate cards. */
export function PriorityList({ children }: { children: React.ReactNode }) {
  return <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface shadow-card">{children}</ul>;
}
