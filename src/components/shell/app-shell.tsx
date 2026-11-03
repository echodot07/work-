"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useEffect, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import { useTheme } from "next-themes";
import {
  CalendarDays,
  KeyRound,
  CheckCheck,
  ChevronsLeft,
  ChevronsRight,
  Inbox,
  Layers,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Newspaper,
  PlugZap,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  Target,
  Users,
  X,
  History,
} from "lucide-react";
import type { Client } from "@/lib/domain/types";
import { setScopeAction, signOutAction } from "@/app/actions";
import { ToastProvider } from "@/components/toast";
import { CommandPalette } from "./command-palette";
import { DossierDrawer } from "@/components/dossier/dossier-drawer";
import { cx, Kbd } from "@/components/ui";
import { Logo } from "@/components/logo";

export interface ShellProps {
  mode: "demo" | "live";
  viewer: { name: string; email: string; initials: string };
  clients: Client[];
  scope: string | null;
  counts: { now: number; approvals: number };
  aiLabel: string;
  isAdmin?: boolean;
  children: ReactNode;
}

const NAV = [
  { href: "/attention", label: "Attention", icon: Target, count: "now" as const },
  { href: "/inbox", label: "Inbox", icon: Inbox },
  { href: "/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/briefing", label: "Daily briefing", icon: Newspaper },
  { href: "/assistant", label: "Ask work", icon: Sparkles },
  { href: "/approvals", label: "Review queue", icon: CheckCheck, count: "approvals" as const },
];

const SETTINGS = [
  { href: "/clients", label: "Client workspaces", icon: Users },
  { href: "/settings/integrations", label: "Connected apps", icon: PlugZap },
  { href: "/settings/privacy", label: "Data & privacy", icon: ShieldCheck },
  { href: "/settings/audit", label: "Audit history", icon: History },
];
const ADMIN_SETTINGS = [{ href: "/settings/access", label: "Access codes", icon: KeyRound }];

const SIDEBAR_KEY = "folio-sidebar";
const SIDEBAR_EVENT = "folio-sidebar-change";
function subscribeSidebar(cb: () => void) {
  window.addEventListener(SIDEBAR_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(SIDEBAR_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}
const noopSubscribe = () => () => {};

export function AppShell(props: ShellProps) {
  const collapsed = useSyncExternalStore(subscribeSidebar, () => localStorage.getItem(SIDEBAR_KEY) === "collapsed", () => false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const pathname = usePathname();

  // Close the mobile drawer after navigating (adjusting state during render, per React docs).
  const [navPath, setNavPath] = useState(pathname);
  if (navPath !== pathname) {
    setNavPath(pathname);
    setMobileOpen(false);
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const toggleCollapsed = () => {
    localStorage.setItem(SIDEBAR_KEY, collapsed ? "expanded" : "collapsed");
    window.dispatchEvent(new Event(SIDEBAR_EVENT));
  };

  const current = [...NAV, ...SETTINGS, ...ADMIN_SETTINGS].find((n) => pathname.startsWith(n.href));

  return (
    <ToastProvider>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[80] focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:shadow-pop">
        Skip to content
      </a>
      <div className="flex min-h-dvh">
        {/* Mobile overlay */}
        {mobileOpen && <div className="fixed inset-0 z-40 bg-black/30 backdrop-blur-[1px] lg:hidden" onClick={() => setMobileOpen(false)} aria-hidden />}
        <aside
          aria-label="Sidebar"
          className={cx(
            "fixed inset-y-0 left-0 z-50 flex flex-col border-r border-line bg-surface transition-[width,transform] duration-200 lg:sticky lg:top-0 lg:h-dvh lg:translate-x-0",
            collapsed ? "lg:w-[72px]" : "lg:w-[260px]",
            "w-[280px]",
            mobileOpen ? "translate-x-0 shadow-pop" : "-translate-x-full",
          )}
        >
          <Sidebar {...props} collapsed={collapsed} onCollapse={toggleCollapsed} onClose={() => setMobileOpen(false)} />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          {props.mode === "demo" && <DemoBanner />}
          <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-bg/85 px-4 backdrop-blur sm:px-6">
            <button className="grid size-9 place-items-center rounded-lg text-ink-2 hover:bg-surface-2 lg:hidden" aria-label="Open navigation" onClick={() => setMobileOpen(true)}>
              <Menu className="size-5" />
            </button>
            <div className="min-w-0 flex-1 truncate text-sm text-muted">
              <span className="hidden sm:inline">{props.scope ? props.clients.find((c) => c.id === props.scope)?.name : "All clients"} / </span>
              <span className="font-medium text-ink">{current?.label ?? "work"}</span>
            </div>
            <button
              onClick={() => setPaletteOpen(true)}
              className="flex h-9 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-sm text-muted hover:border-line-strong sm:w-64"
              aria-label="Search and commands"
            >
              <Search className="size-4" aria-hidden />
              <span className="hidden flex-1 text-left sm:inline">Search or jump to…</span>
              <span className="hidden sm:inline">
                <Kbd>Ctrl K</Kbd>
              </span>
            </button>
            <ThemeToggle />
          </header>
          <main id="main" className="mx-auto w-full max-w-[1240px] flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
            {props.children}
          </main>
        </div>
      </div>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} clients={props.clients} />
      <Suspense fallback={null}>
        <DossierDrawer clients={props.clients} />
      </Suspense>
    </ToastProvider>
  );
}

function Sidebar({ mode, viewer, clients, scope, counts, aiLabel, isAdmin, collapsed, onCollapse, onClose }: ShellProps & { collapsed: boolean; onCollapse: () => void; onClose: () => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const [pending, start] = useTransition();
  const pickScope = (id: string | null) =>
    start(async () => {
      await setScopeAction(id);
      router.refresh();
    });
  const c = collapsed;

  return (
    <>
      <div className={cx("flex h-16 shrink-0 items-center gap-2 px-4", c && "lg:justify-center lg:px-0")}>
        <Link href="/attention" aria-label="work home">
          <Logo size="sm" textClassName={cx(c && "lg:hidden")} />
        </Link>
        <button className="ml-auto grid size-8 place-items-center rounded-lg text-muted hover:bg-surface-2 lg:hidden" aria-label="Close navigation" onClick={onClose}>
          <X className="size-4" />
        </button>
      </div>

      <nav aria-label="Main" className="scrollbar-thin flex-1 overflow-y-auto px-3 pb-3">
        <ul className="space-y-0.5">
          {NAV.map((n) => (
            <li key={n.href}>
              <NavLink {...n} active={pathname.startsWith(n.href)} collapsed={c} count={n.count ? counts[n.count] : undefined} />
            </li>
          ))}
        </ul>

        <SectionLabel collapsed={c}>Client workspaces</SectionLabel>
        <ul className="space-y-0.5" aria-busy={pending}>
          <li>
            <ScopeButton active={!scope} collapsed={c} onClick={() => pickScope(null)} label="All clients" color={null} />
          </li>
          {clients.map((cl) => (
            <li key={cl.id}>
              <ScopeButton active={scope === cl.id} collapsed={c} onClick={() => pickScope(cl.id)} label={cl.name} color={cl.color} />
            </li>
          ))}
        </ul>

        <SectionLabel collapsed={c}>Settings</SectionLabel>
        <ul className="space-y-0.5">
          {(isAdmin ? [...SETTINGS, ...ADMIN_SETTINGS] : SETTINGS).map((n) => (
            <li key={n.href}>
              <NavLink {...n} active={pathname.startsWith(n.href)} collapsed={c} />
            </li>
          ))}
        </ul>
      </nav>

      <div className="shrink-0 border-t border-line p-3">
        <div className={cx("mb-2 rounded-lg bg-surface-2 px-3 py-2 text-[12px] text-muted", c && "lg:hidden")}>
          <div className="flex items-center gap-1.5 font-medium text-ink-2">
            <span className={cx("size-1.5 rounded-full", mode === "demo" ? "bg-later" : "bg-ok")} />
            {mode === "demo" ? "Demo · sample data" : "Signed in"}
          </div>
          <div className="mt-0.5 truncate" title={aiLabel}>
            {aiLabel}
          </div>
        </div>
        <div className={cx("flex items-center gap-2", c && "lg:flex-col")}>
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-[12px] font-bold text-accent-text" aria-hidden>
            {viewer.initials}
          </span>
          <div className={cx("min-w-0 flex-1 leading-tight", c && "lg:hidden")}>
            <div className="truncate text-sm font-medium">{viewer.name}</div>
            <div className="truncate text-[12px] text-muted">{viewer.email}</div>
          </div>
          <form action={signOutAction}>
            <button className="grid size-8 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink" aria-label={mode === "demo" ? "Leave demo" : "Sign out"} title={mode === "demo" ? "Leave demo" : "Sign out"}>
              <LogOut className="size-4" />
            </button>
          </form>
        </div>
        <button
          onClick={onCollapse}
          className="mt-2 hidden h-8 w-full items-center justify-center gap-2 rounded-lg text-[13px] text-muted hover:bg-surface-2 hover:text-ink lg:flex"
          aria-label={c ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!c}
        >
          {c ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-4" />}
          <span className={cx(c && "hidden")}>Collapse</span>
        </button>
      </div>
    </>
  );
}

function SectionLabel({ children, collapsed }: { children: ReactNode; collapsed: boolean }) {
  return (
    <div className={cx("mb-1.5 mt-6 px-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted", collapsed && "lg:sr-only")}>{children}</div>
  );
}

function NavLink({ href, label, icon: Icon, active, collapsed, count }: { href: string; label: string; icon: typeof Layers; active: boolean; collapsed: boolean; count?: number }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      title={collapsed ? label : undefined}
      className={cx(
        "flex h-9 items-center gap-3 rounded-lg px-3 text-[14px] transition-colors",
        active ? "bg-accent-soft font-semibold text-accent-text" : "text-ink-2 hover:bg-surface-2 hover:text-ink",
        collapsed && "lg:justify-center lg:px-0",
      )}
    >
      <Icon aria-hidden className="size-[18px] shrink-0" />
      <span className={cx("flex-1 truncate", collapsed && "lg:sr-only")}>{label}</span>
      {!!count && (
        <span className={cx("rounded-full bg-surface-3 px-1.5 text-[11px] font-semibold leading-5 text-ink-2", collapsed && "lg:hidden")} aria-label={`${count} items`}>
          {count}
        </span>
      )}
    </Link>
  );
}

function ScopeButton({ active, collapsed, onClick, label, color }: { active: boolean; collapsed: boolean; onClick: () => void; label: string; color: string | null }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      title={collapsed ? label : undefined}
      className={cx(
        "flex h-9 w-full items-center gap-3 rounded-lg px-3 text-left text-[14px] transition-colors",
        active ? "bg-surface-2 font-semibold text-ink" : "text-ink-2 hover:bg-surface-2 hover:text-ink",
        collapsed && "lg:justify-center lg:px-0",
      )}
    >
      {color ? (
        <span aria-hidden className="grid size-[18px] shrink-0 place-items-center">
          <span className="size-2.5 rounded-full" style={{ background: color }} />
        </span>
      ) : (
        <Layers aria-hidden className="size-[18px] shrink-0" />
      )}
      <span className={cx("flex-1 truncate", collapsed && "lg:sr-only")}>{label}</span>
    </button>
  );
}

function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const next = theme === "light" ? "dark" : theme === "dark" ? "system" : "light";
  const Icon = !mounted ? Monitor : theme === "light" ? Sun : theme === "dark" ? Moon : Monitor;
  return (
    <button
      onClick={() => setTheme(next)}
      className="grid size-9 place-items-center rounded-lg border border-line bg-surface text-ink-2 hover:bg-surface-2"
      aria-label={mounted ? `Theme: ${theme}. Switch to ${next}` : "Switch theme"}
      title={mounted ? `Theme: ${theme}` : "Theme"}
    >
      <Icon className="size-4" />
    </button>
  );
}

function DemoBanner() {
  return (
    <div className="border-b border-later/25 bg-later-soft px-4 py-2 text-center text-[13px] text-ink-2 sm:px-6">
      <strong className="font-semibold text-later">Demo mode.</strong> <span className="sm:hidden">Sample data. Nothing is sent.</span>
      <span className="hidden sm:inline">You&apos;re exploring sample data. No accounts are connected, and approving an action never sends or changes anything.</span>{" "}
      <Link href="/settings/integrations" className="font-medium text-accent-text underline-offset-2 hover:underline">
        What would connect?
      </Link>
    </div>
  );
}
