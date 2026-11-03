"use client";

import { Command } from "cmdk";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useTheme } from "next-themes";
import { CalendarDays, CheckCheck, CornerDownLeft, FileText, History, Inbox, Layers, Moon, Newspaper, PlugZap, ShieldCheck, Sparkles, Target, Users } from "lucide-react";
import type { Client, SearchHit } from "@/lib/domain/types";
import { setScopeAction } from "@/app/actions";
import { openDossier } from "@/components/dossier/open";
import { PROVIDER_META } from "@/components/ui";

const PAGES = [
  { href: "/attention", label: "Attention", icon: Target },
  { href: "/inbox", label: "Inbox", icon: Inbox },
  { href: "/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/briefing", label: "Daily briefing", icon: Newspaper },
  { href: "/assistant", label: "Ask work", icon: Sparkles },
  { href: "/approvals", label: "Review queue", icon: CheckCheck },
  { href: "/clients", label: "Client workspaces", icon: Users },
  { href: "/settings/integrations", label: "Connected apps", icon: PlugZap },
  { href: "/settings/privacy", label: "Data & privacy", icon: ShieldCheck },
  { href: "/settings/audit", label: "Audit history", icon: History },
];

const itemClass =
  "flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm text-ink-2 aria-selected:bg-accent-soft aria-selected:text-ink data-[disabled=true]:opacity-50";
const groupClass = "[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted";

export function CommandPalette({ open, onOpenChange, clients }: { open: boolean; onOpenChange: (o: boolean) => void; clients: Client[] }) {
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const setOpen = (o: boolean) => {
    if (!o) setQ("");
    onOpenChange(o);
  };
  const searching = q.trim().length >= 2;
  const visibleHits = searching ? hits : [];

  useEffect(() => {
    if (!searching) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setFailed(false);
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: ctrl.signal });
        if (!res.ok) throw new Error();
        setHits((await res.json()).hits);
      } catch (e) {
        if ((e as Error).name !== "AbortError") setFailed(true);
      } finally {
        setLoading(false);
      }
    }, 160);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [q, searching]);

  const match = (s: string) => !q || s.toLowerCase().includes(q.toLowerCase());
  const pages = useMemo(() => PAGES.filter((p) => match(p.label)), [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const scopes = clients.filter((c) => match(c.name) || match("switch client"));
  const run = (fn: () => void) => {
    setOpen(false);
    fn();
  };
  const clientName = (id: string | null) => clients.find((c) => c.id === id)?.name;

  return (
    <Command.Dialog
      open={open}
      onOpenChange={setOpen}
      label="Search and commands"
      shouldFilter={false}
      overlayClassName="fixed inset-0 z-[60] bg-black/30 backdrop-blur-[2px]"
      contentClassName="fixed left-1/2 top-[12vh] z-[61] w-[min(640px,calc(100vw-24px))] -translate-x-1/2 overflow-hidden rounded-2xl border border-line bg-surface shadow-pop"
    >
      <Command.Input
        value={q}
        onValueChange={setQ}
        placeholder="Search people, clients, threads… or jump to a page"
        className="h-14 w-full border-b border-line bg-transparent px-5 text-[15px] outline-none placeholder:text-muted"
      />
      <Command.List className="scrollbar-thin max-h-[60vh] overflow-y-auto p-2">
        <Command.Empty className="px-4 py-8 text-center text-sm text-muted">
          {loading ? "Searching…" : failed ? "Search is unavailable right now." : q.length >= 2 ? "No matches in this workspace." : "Type to search."}
        </Command.Empty>

        {visibleHits.length > 0 && (
          <Command.Group heading="Workspace" className={groupClass}>
            {visibleHits.map((h) => {
              const Icon = h.type === "client" ? Users : h.provider ? PROVIDER_META[h.provider].icon : FileText;
              return (
                <Command.Item
                  key={`${h.type}:${h.id}`}
                  value={`${h.type}:${h.id}`}
                  className={itemClass}
                  onSelect={() =>
                    run(() => {
                      if (h.type === "client") {
                        setScopeAction(h.id).then(() => router.refresh());
                      } else if (h.priorityId) openDossier(h.priorityId);
                    })
                  }
                >
                  <Icon aria-hidden className="size-4 shrink-0 text-muted" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-ink">{h.title}</span>
                    <span className="block truncate text-[12px] text-muted">
                      {h.type === "priority" ? `Matter · ${h.subtitle}` : h.subtitle}
                      {h.clientId && clientName(h.clientId) ? ` · ${clientName(h.clientId)}` : ""}
                    </span>
                  </span>
                  <CornerDownLeft aria-hidden className="size-3.5 text-muted" />
                </Command.Item>
              );
            })}
          </Command.Group>
        )}

        {pages.length > 0 && (
          <Command.Group heading="Go to" className={groupClass}>
            {pages.map((p) => (
              <Command.Item key={p.href} value={`page:${p.href}`} className={itemClass} onSelect={() => run(() => router.push(p.href))}>
                <p.icon aria-hidden className="size-4 text-muted" />
                {p.label}
              </Command.Item>
            ))}
          </Command.Group>
        )}

        {(scopes.length > 0 || match("all clients")) && (
          <Command.Group heading="Switch client workspace" className={groupClass}>
            {match("all clients") && (
              <Command.Item value="scope:all" className={itemClass} onSelect={() => run(() => setScopeAction(null).then(() => router.refresh()))}>
                <Layers aria-hidden className="size-4 text-muted" /> All clients
              </Command.Item>
            )}
            {scopes.map((c) => (
              <Command.Item key={c.id} value={`scope:${c.id}`} className={itemClass} onSelect={() => run(() => setScopeAction(c.id).then(() => router.refresh()))}>
                <span aria-hidden className="grid size-4 place-items-center">
                  <span className="size-2.5 rounded-full" style={{ background: c.color }} />
                </span>
                {c.name}
              </Command.Item>
            ))}
          </Command.Group>
        )}

        {match("theme dark light") && (
          <Command.Group heading="Preferences" className={groupClass}>
            <Command.Item value="theme" className={itemClass} onSelect={() => run(() => setTheme(theme === "dark" ? "light" : "dark"))}>
              <Moon aria-hidden className="size-4 text-muted" /> Toggle dark theme
            </Command.Item>
          </Command.Group>
        )}
      </Command.List>
    </Command.Dialog>
  );
}
