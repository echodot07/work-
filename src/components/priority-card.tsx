"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Check, Clock3, RotateCcw, ShieldAlert, Sparkles } from "lucide-react";
import type { Client, Priority } from "@/lib/domain/types";
import { setPriorityStateAction } from "@/app/actions";
import { ClientTag, cx, SampleBadge, SourceChip } from "@/components/ui";
import { useToast } from "@/components/toast";
import { openDossier } from "@/components/dossier/open";

export function PriorityCard({ p, client, compact }: { p: Priority; client: Client | undefined; compact?: boolean }) {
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

  return (
    <article
      className={cx(
        "group relative rounded-2xl border border-line bg-surface p-5 shadow-card transition hover:border-line-strong sm:p-6",
        pending && "opacity-60",
        p.group === "handled" && "bg-surface/70",
      )}
      data-testid="priority-card"
      data-group={p.group}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px]">
        <ClientTag client={client} />
        {p.dueLabel && p.group !== "handled" && (
          <span className={cx("inline-flex items-center gap-1", p.group === "now" ? "font-medium text-now" : "text-muted")}>
            <Clock3 aria-hidden className="size-3.5" />
            {p.dueLabel}
          </span>
        )}
        {p.effortMinutes != null && p.group !== "handled" && p.group !== "quiet" && <span className="text-muted" title="Estimated time to deal with this">~{p.effortMinutes} min of work</span>}
        {p.suspicious && (
          <span className="inline-flex items-center gap-1 font-medium text-danger">
            <ShieldAlert aria-hidden className="size-3.5" /> Caution
          </span>
        )}
        {p.isSample && <SampleBadge />}
      </div>

      <h3 className={cx("mt-2 font-display font-bold leading-snug tracking-tight", compact ? "text-[16px]" : "text-[18px]")}>
        <button onClick={() => openDossier(p.id)} className="text-left after:absolute after:inset-0 after:rounded-2xl after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-accent" aria-label={`Open dossier: ${p.title}`}>
          {p.title}
        </button>
      </h3>
      {!compact && <p className="mt-1 line-clamp-2 text-[14px] text-muted">{p.description}</p>}

      {p.group !== "handled" && p.group !== "quiet" && (
        <div className="mt-4 rounded-xl bg-surface-2 px-4 py-3 text-[14px] leading-relaxed">
          <span className="mr-1.5 inline-flex items-center gap-1 font-semibold text-accent-text">
            <Sparkles aria-hidden className="size-3.5" />
            Why it matters
          </span>
          <span className="text-ink-2">{p.why}</span>
        </div>
      )}
      {p.group === "quiet" && <p className="mt-2 text-[13px] text-muted">{p.why}</p>}

      <div className="relative z-10 mt-4 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1.5">
          {p.providers.map((pr) => (
            <SourceChip key={pr} provider={pr} compact />
          ))}
        </div>
        <span className="text-[12px] text-muted">
          {p.recordIds.length} linked item{p.recordIds.length === 1 ? "" : "s"}
        </span>
        <div className="ml-auto flex gap-1.5">
          {p.group !== "quiet" && (
            <button
              onClick={toggle}
              disabled={pending}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium text-ink-2 hover:bg-surface-2 hover:text-ink"
            >
              {p.group === "handled" ? (
                <>
                  <RotateCcw aria-hidden className="size-3.5" /> Reopen
                </>
              ) : (
                <>
                  <Check aria-hidden className="size-3.5" /> Mark handled
                </>
              )}
              <span className="sr-only">: {p.title}</span>
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
