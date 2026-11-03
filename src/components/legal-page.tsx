import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/logo";

/** Shared shell for the public legal pages (no sign-in required). */
export function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-bg">
      <div className="mx-auto max-w-3xl px-6 py-10 sm:py-14">
        <Link href="/welcome" className="flex w-fit" aria-label="work home">
          <Logo />
        </Link>
        <article className="legal mt-10 rounded-3xl border border-line bg-surface p-6 text-[15px] leading-relaxed text-ink-2 shadow-card sm:p-10">
          <h1 className="font-display text-[30px] font-extrabold tracking-tight text-ink">{title}</h1>
          <p className="mt-1 text-[14px] text-muted">Last updated {updated}</p>
          {children}
        </article>
        <LegalFooter />
      </div>
    </div>
  );
}

export function LegalFooter({ className = "mt-8" }: { className?: string }) {
  return (
    <nav aria-label="Legal" className={`${className} flex flex-wrap justify-center gap-x-5 gap-y-1 text-[13px] text-muted`}>
      <Link href="/welcome" className="hover:text-ink hover:underline">
        Home
      </Link>
      <Link href="/privacy" className="hover:text-ink hover:underline">
        Privacy policy
      </Link>
      <Link href="/terms" className="hover:text-ink hover:underline">
        Terms of use
      </Link>
    </nav>
  );
}

export function H2({ children }: { children: ReactNode }) {
  return <h2 className="mt-8 mb-2 font-display text-[19px] font-bold text-ink">{children}</h2>;
}

export function List({ children }: { children: ReactNode }) {
  return <ul className="ml-5 list-disc space-y-1.5">{children}</ul>;
}
