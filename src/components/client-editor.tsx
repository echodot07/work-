"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Pencil, Plus, Star, Trash2 } from "lucide-react";
import type { Client } from "@/lib/domain/types";
import { deleteClientAction, saveClientAction } from "@/app/actions";
import { Badge, Button, Card } from "@/components/ui";
import { useToast } from "@/components/toast";

const PALETTE = ["#7c6fe0", "#3f9b87", "#d0954a", "#c4607a", "#4f86c6", "#8a9a3b", "#b36ad1", "#5f6b7a"];
const COLOUR_NAMES: Record<string, string> = { "#7c6fe0": "Violet", "#3f9b87": "Teal", "#d0954a": "Amber", "#c4607a": "Rose", "#4f86c6": "Blue", "#8a9a3b": "Olive", "#b36ad1": "Purple", "#5f6b7a": "Slate" };
const input = "w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-[14px] outline-none focus:border-accent focus:ring-2 focus:ring-accent/20";
const list = (s: string) =>
  s
    .split(/[,\n]+/)
    .map((x) => x.trim())
    .filter(Boolean);

export function ClientList({ clients, counts, startOpen = false }: { clients: Client[]; counts: Record<string, number>; startOpen?: boolean }) {
  const [editing, setEditing] = useState<Client | "new" | null>(startOpen ? "new" : null);
  return (
    <div className="space-y-3">
      {clients.map((c) =>
        editing !== "new" && editing?.id === c.id ? (
          <ClientForm key={c.id} initial={c} onClose={() => setEditing(null)} />
        ) : (
          <Card key={c.id} className="flex flex-wrap items-start gap-4 p-5">
            <span aria-hidden className="mt-1 size-3.5 rounded-full" style={{ background: c.color }} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-display text-[16px] font-bold">{c.name}</h3>
                {c.tier === "key" && (
                  <Badge tone="accent">
                    <Star aria-hidden className="size-3" /> Important
                  </Badge>
                )}
                <span className="text-[13px] text-muted">{counts[c.id] ?? 0} items</span>
              </div>
              <p className="mt-1 text-[13px] text-muted">
                Email domains: {c.domains.length ? c.domains.join(", ") : "none"}
                {c.keywords.length > 0 && <> · Other matches: {c.keywords.join(", ")}</>}
              </p>
            </div>
            <Button size="sm" onClick={() => setEditing(c)}>
              <Pencil className="size-3.5" /> Edit
            </Button>
          </Card>
        ),
      )}
      {editing === "new" ? (
        <ClientForm onClose={() => setEditing(null)} />
      ) : (
        <Button onClick={() => setEditing("new")}>
          <Plus className="size-4" /> Add a client
        </Button>
      )}
    </div>
  );
}

function ClientForm({ initial, onClose }: { initial?: Client; onClose: () => void }) {
  const [name, setName] = useState(initial?.name ?? "");
  const [color, setColor] = useState(initial?.color ?? PALETTE[4]);
  const [domains, setDomains] = useState(initial?.domains.join(", ") ?? "");
  const [keywords, setKeywords] = useState(initial?.keywords.join(", ") ?? "");
  const [tier, setTier] = useState<Client["tier"]>(initial?.tier ?? "standard");
  const [pending, start] = useTransition();
  const router = useRouter();
  const toast = useToast();

  const save = () =>
    start(async () => {
      const res = await saveClientAction({ id: initial?.id, name, color, domains: list(domains), keywords: list(keywords), tier });
      if (!res.ok) return toast(res.error, "error");
      toast(`Saved ${res.data.name}.`);
      onClose();
      router.refresh();
    });
  const remove = () =>
    start(async () => {
      if (!initial || !confirm(`Delete ${initial.name}? Its records stay in work but become unassigned.`)) return;
      const res = await deleteClientAction(initial.id);
      if (!res.ok) return toast(res.error, "error");
      toast(`Deleted ${initial.name}.`);
      onClose();
      router.refresh();
    });

  return (
    <Card className="space-y-4 p-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-[13px] font-medium text-ink-2">
          Name
          <input className={`${input} mt-1`} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Acme Studio" />
        </label>
        <fieldset>
          <legend className="text-[13px] font-medium text-ink-2">Colour</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {PALETTE.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setColor(p)}
                aria-label={COLOUR_NAMES[p] ?? p}
                title={COLOUR_NAMES[p] ?? p}
                aria-pressed={color === p}
                className="size-7 rounded-full ring-offset-2 ring-offset-surface aria-pressed:ring-2 aria-pressed:ring-ink"
                style={{ background: p }}
              />
            ))}
          </div>
        </fieldset>
      </div>
      <label className="block text-[13px] font-medium text-ink-2">
        Their email domain
        <input className={`${input} mt-1`} value={domains} onChange={(e) => setDomains(e.target.value)} placeholder="e.g. acmestudio.com" />
        <span className="mt-1 block font-normal text-muted">The part after the @ in their email addresses. Separate several with commas.</span>
      </label>
      <label className="block text-[13px] font-medium text-ink-2">
        Other words that identify them <span className="font-normal text-muted">(optional)</span>
        <input className={`${input} mt-1`} value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="e.g. Acme website, #acme-project" />
        <span className="mt-1 block font-normal text-muted">Project names, chat channels or task codes. Separate with commas.</span>
      </label>
      <label className="flex items-center gap-2 text-[14px]">
        <input type="checkbox" checked={tier === "key"} onChange={(e) => setTier(e.target.checked ? "key" : "standard")} className="size-4 accent-[var(--accent)]" />
        Important client (their items rank a little higher)
      </label>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={save} disabled={pending || !name.trim()}>
          {pending ? "Saving…" : "Save"}
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        {initial && (
          <Button variant="danger" className="ml-auto" onClick={remove} disabled={pending}>
            <Trash2 className="size-4" /> Delete
          </Button>
        )}
      </div>
    </Card>
  );
}
