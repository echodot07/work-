"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, ShieldCheck, Sparkles } from "lucide-react";
import type { Citation } from "@/lib/domain/types";
import { openDossier } from "@/components/dossier/open";
import { Button, cx, SourceChip } from "@/components/ui";

interface Turn {
  role: "user" | "assistant";
  text: string;
  citations?: Citation[];
  engine?: string;
  recordToPriority?: Record<string, string>;
  error?: boolean;
}

export function AssistantChat({ scopeLabel, aiLabel, external, suggestions }: { scopeLabel: string; aiLabel: string; external: boolean; suggestions: string[] }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns, busy]);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    const history = turns.filter((t) => !t.error).map((t) => ({ role: t.role, text: t.text }));
    setTurns((t) => [...t, { role: "user", text: q }]);
    setInput("");
    setBusy(true);
    try {
      const res = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question: q, history }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Something went wrong.");
      setTurns((t) => [...t, { role: "assistant", text: json.text, citations: json.citations, engine: json.engine, recordToPriority: json.recordToPriority }]);
    } catch (e) {
      setTurns((t) => [...t, { role: "assistant", text: (e as Error).message, error: true }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col">
      {turns.length === 0 && (
        <div className="py-8 text-center">
          <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-accent-soft text-accent-text">
            <Sparkles aria-hidden className="size-6" />
          </span>
          <h1 className="mt-4 font-display text-[26px] font-extrabold tracking-tight">Ask about your work</h1>
          <p className="mx-auto mt-1 max-w-md text-[15px] text-muted">
            Answers come only from records in <strong className="font-semibold text-ink-2">{scopeLabel}</strong>, with links to each source.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            {suggestions.map((s) => (
              <Button key={s} size="sm" onClick={() => ask(s)}>
                {s}
              </Button>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-5" aria-live="polite">
        {turns.map((t, i) =>
          t.role === "user" ? (
            <div key={i} className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-accent px-4 py-2.5 text-[15px] text-accent-ink">
              {t.text}
            </div>
          ) : (
            <div key={i} className={cx("max-w-[92%] rounded-2xl rounded-bl-md border bg-surface px-5 py-4", t.error ? "border-danger/30" : "border-line")}>
              <p className={cx("whitespace-pre-line text-[15px] leading-relaxed", t.error && "text-danger")}>{t.text}</p>
              {!!t.citations?.length && (
                <div className="mt-4 border-t border-line pt-3">
                  <p className="text-[12px] font-semibold uppercase tracking-wider text-muted">Sources</p>
                  <ol className="mt-2 space-y-1.5">
                    {t.citations.map((c, n) => {
                      const pid = t.recordToPriority?.[c.recordId];
                      return (
                        <li key={c.recordId} className="flex items-start gap-2 text-[13px]">
                          <span className="mt-0.5 w-5 shrink-0 text-right font-semibold tabular-nums text-accent-text">[{n + 1}]</span>
                          <SourceChip provider={c.provider} compact sample={c.isSample} />
                          <span className="min-w-0 flex-1">
                            {pid ? (
                              <button className="text-left font-medium hover:underline" onClick={() => openDossier(pid)}>
                                {c.title}
                              </button>
                            ) : (
                              <span className="font-medium">{c.title}</span>
                            )}
                            {c.quote && <span className="mt-0.5 block text-muted">“{c.quote.slice(0, 180)}{c.quote.length > 180 ? "…" : ""}”</span>}
                          </span>
                          {c.sourceUrl && (
                            <a href={c.sourceUrl} target="_blank" rel="noreferrer noopener" className="shrink-0 text-accent-text hover:underline">
                              Open
                            </a>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </div>
              )}
              {t.engine && <p className="mt-3 text-[11px] text-muted">Answered by {t.engine}</p>}
            </div>
          ),
        )}
        {busy && (
          <div className="flex max-w-[92%] items-center gap-2 rounded-2xl border border-line bg-surface px-5 py-4 text-sm text-muted" role="status">
            <span className="size-2 animate-pulse rounded-full bg-accent" /> Reading your records…
          </div>
        )}
        <div ref={end} />
      </div>

      <form
        className="sticky bottom-4 mt-8 flex items-end gap-2 rounded-2xl border border-line-strong bg-surface p-2 shadow-pop"
        onSubmit={(e) => {
          e.preventDefault();
          ask(input);
        }}
      >
        <label htmlFor="ask" className="sr-only">
          Ask work
        </label>
        <textarea
          id="ask"
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              ask(input);
            }
          }}
          placeholder={`Ask about ${scopeLabel}…`}
          className="max-h-40 min-h-10 flex-1 resize-none bg-transparent px-3 py-2 text-[15px] outline-none placeholder:text-muted"
        />
        <button type="submit" disabled={busy || !input.trim()} className="grid size-10 place-items-center rounded-xl bg-accent text-accent-ink disabled:opacity-40" aria-label="Send question">
          <ArrowUp className="size-5" />
        </button>
      </form>
      <p className="mt-3 flex items-center justify-center gap-1.5 text-center text-[12px] text-muted">
        <ShieldCheck aria-hidden className="size-3.5" />
        {external ? `Relevant records are sent to ${aiLabel} to answer. Conversations aren't stored on the server.` : "Answers list the matching messages, events and tasks. Nothing leaves the server."}
      </p>
    </div>
  );
}
