import { clsx } from "clsx";
import { AtSign, CalendarDays, Hash, Mail, SquareKanban, type LucideIcon } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import type { Client, PriorityGroup, Provider } from "@/lib/domain/types";

export const cx = clsx;

type Variant = "primary" | "outline" | "ghost" | "danger" | "soft";
type Size = "sm" | "md";

export function buttonClass(variant: Variant = "outline", size: Size = "md", extra?: string) {
  return cx(
    "inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap",
    size === "sm" ? "h-8 px-2.5 text-[13px]" : "h-9.5 px-3.5 text-sm",
    variant === "primary" && "bg-accent text-accent-ink hover:brightness-110 shadow-sm",
    variant === "outline" && "border border-line-strong bg-surface text-ink hover:bg-surface-2",
    variant === "ghost" && "text-ink-2 hover:bg-surface-2 hover:text-ink",
    variant === "soft" && "bg-accent-soft text-accent-text hover:brightness-95",
    variant === "danger" && "border border-danger/40 bg-surface text-danger hover:bg-danger-soft",
    extra,
  );
}

export function Button({ variant = "outline", size = "md", className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size }) {
  return <button type="button" {...props} className={buttonClass(variant, size, className)} />;
}

export function Badge({ tone = "neutral", children, className }: { tone?: "neutral" | "now" | "later" | "ok" | "danger" | "accent"; children: ReactNode; className?: string }) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-medium leading-5",
        tone === "neutral" && "bg-surface-2 text-ink-2",
        tone === "now" && "bg-now-soft text-now",
        tone === "later" && "bg-later-soft text-later",
        tone === "ok" && "bg-ok-soft text-ok",
        tone === "danger" && "bg-danger-soft text-danger",
        tone === "accent" && "bg-accent-soft text-accent-text",
        className,
      )}
    >
      {children}
    </span>
  );
}

export function ClientTag({ client, className }: { client: Pick<Client, "name" | "color"> | null | undefined; className?: string }) {
  if (!client) return <span className={cx("inline-flex items-center gap-1.5 text-[13px] text-muted", className)}>Unassigned</span>;
  return (
    <span className={cx("inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-2", className)}>
      <span aria-hidden className="size-2 rounded-full" style={{ background: client.color }} />
      {client.name}
    </span>
  );
}

export const PROVIDER_META: Record<Provider, { label: string; icon: LucideIcon }> = {
  gmail: { label: "Gmail", icon: Mail },
  google_calendar: { label: "Google Calendar", icon: CalendarDays },
  outlook: { label: "Outlook", icon: AtSign },
  slack: { label: "Slack", icon: Hash },
  jira: { label: "Jira", icon: SquareKanban },
};

export function SourceChip({ provider, sample, compact }: { provider: Provider; sample?: boolean; compact?: boolean }) {
  const meta = PROVIDER_META[provider];
  const Icon = meta.icon;
  return (
    <span
      className="inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-[12px] text-ink-2"
      title={sample ? `${meta.label} — sample data, not a connected account` : meta.label}
    >
      <Icon aria-hidden className="size-3.5" />
      {!compact && <span>{meta.label}</span>}
      {sample && !compact && <span className="text-muted">· sample</span>}
      {compact && <span className="sr-only">{meta.label}{sample ? " (sample)" : ""}</span>}
    </span>
  );
}

export function SampleBadge() {
  return (
    <span className="rounded border border-dashed border-line-strong px-1.5 py-px text-[11px] font-medium uppercase tracking-wide text-muted" title="Sample data for the demo — not from a connected account">
      Sample
    </span>
  );
}

export const GROUP_META: Record<PriorityGroup, { label: string; tone: "now" | "later" | "ok" | "neutral" }> = {
  now: { label: "Now", tone: "now" },
  later: { label: "Later today", tone: "later" },
  handled: { label: "Handled", tone: "ok" },
  quiet: { label: "Filtered out", tone: "neutral" },
};

export function EmptyState({ icon: Icon, title, children, action }: { icon: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-line-strong bg-surface/60 px-6 py-12 text-center">
      <span className="mb-3 grid size-11 place-items-center rounded-full bg-accent-soft text-accent-text">
        <Icon aria-hidden className="size-5" />
      </span>
      <h3 className="font-display text-[17px] font-bold">{title}</h3>
      {children && <div className="mt-1.5 max-w-md text-sm text-muted">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-extrabold tracking-tight sm:text-[28px]">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-[15px] text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx("rounded-2xl border border-line bg-surface shadow-card", className)}>{children}</div>;
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-line-strong bg-surface-2 px-1.5 py-px font-sans text-[11px] text-muted">{children}</kbd>;
}
