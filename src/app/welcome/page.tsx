import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, Hash, Mail, ShieldCheck, Sparkles, SquareKanban } from "lucide-react";
import { getCtx } from "@/lib/context";
import { env, features, missingLiveConfig } from "@/lib/env";
import { buttonClass } from "@/components/ui";
import { LegalFooter } from "@/components/legal-page";
import { Logo } from "@/components/logo";

export const metadata: Metadata = { title: "Welcome" };

export default async function WelcomePage({ searchParams }: { searchParams: Promise<{ error?: string; deleted?: string }> }) {
  const [{ error, deleted }, ctx] = await Promise.all([searchParams, getCtx()]);
  const missing = missingLiveConfig();
  const canSignIn = features.liveReady && features.googleOAuth;
  const devLogin = features.liveReady && env.allowDevLogin;

  return (
    <div className="min-h-dvh bg-bg">
      <div className="mx-auto flex max-w-5xl flex-col px-6 py-10 sm:py-16">
        <Logo />

        <div className="mt-14 grid items-start gap-12 lg:grid-cols-[1.15fr_1fr]">
          <div>
            <p className="text-[13px] font-semibold uppercase tracking-[0.14em] text-accent-text">Your work, in perspective</p>
            <h1 className="mt-3 font-display text-[38px] font-extrabold leading-[1.08] tracking-tight sm:text-[52px]">
              One calm view of what actually needs you.
            </h1>
            <p className="mt-5 max-w-xl text-[17px] leading-relaxed text-ink-2">
              work brings email, calendar, chat and tasks together, ranks them with rules you can read, and explains in plain language why each thing matters. Nothing is sent
              without your approval.
            </p>
            <ul className="mt-8 grid max-w-lg gap-3 text-[15px] text-ink-2 sm:grid-cols-2">
              {[
                [Sparkles, "Explained priorities, not a black box"],
                [ShieldCheck, "Read-only until you say otherwise"],
                [CalendarDays, "Meeting prep linked to the threads"],
                [Mail, "Every answer cites its sources"],
              ].map(([Icon, text], i) => {
                const I = Icon as typeof Mail;
                return (
                  <li key={i} className="flex items-center gap-2.5">
                    <I aria-hidden className="size-4 text-accent-text" />
                    {text as string}
                  </li>
                );
              })}
            </ul>
            <div className="mt-8 flex items-center gap-3 text-muted" aria-label="Supported sources">
              <Mail className="size-5" aria-label="Gmail" />
              <CalendarDays className="size-5" aria-label="Google Calendar" />
              <Hash className="size-5" aria-label="Slack (planned)" />
              <SquareKanban className="size-5" aria-label="Jira (planned)" />
              <span className="text-[13px]">Gmail & Google Calendar today; Outlook, Slack and Jira next.</span>
            </div>
          </div>

          <div className="rounded-3xl border border-line bg-surface p-6 shadow-card sm:p-8">
            {deleted && (
              <p role="status" className="mb-5 rounded-xl border border-ok/30 bg-ok-soft px-4 py-3 text-sm text-ok">
                Your account and all of its data have been deleted.
              </p>
            )}
            {error && (
              <p role="alert" className="mb-5 rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
                {error}
              </p>
            )}
            {ctx && (
              <Link href="/attention" className={buttonClass("primary", "md", "mb-5 w-full")}>
                Continue to {ctx.mode === "demo" ? "the demo" : "your workspace"}
              </Link>
            )}

            {env.demoEnabled && (
              <>
                <h2 className="font-display text-[19px] font-bold">Explore the demo</h2>
                <p className="mt-1 text-[14px] text-muted">A sample week for a consultant with three clients. Clearly labelled sample data; nothing connects or sends.</p>
                <form action="/api/demo/start" method="post" className="mt-4">
                  <button className={buttonClass("primary", "md", "w-full h-11 text-[15px]")}>Open the demo workspace</button>
                </form>

                <div className="my-7 flex items-center gap-3 text-[12px] uppercase tracking-wider text-muted">
                  <span className="h-px flex-1 bg-line" /> or use your accounts <span className="h-px flex-1 bg-line" />
                </div>
              </>
            )}

            {canSignIn && env.requireAccessCode ? (
              <div>
                <h2 className="font-display text-[19px] font-bold">Sign in</h2>
                <p className="mt-1 text-[14px] text-muted">work is invite-only. Already have an account? Sign in with Google. New here? Enter the access code you were given first.</p>
                <a href="/api/auth/google/start?intent=signin" className={buttonClass(env.demoEnabled ? "outline" : "primary", "md", "mt-4 w-full h-11")}>
                  Sign in with Google
                </a>
                <form action="/api/auth/google/start" method="get" className="mt-5 space-y-2 rounded-xl border border-line p-4">
                  <input type="hidden" name="intent" value="signin" />
                  <label htmlFor="access-code" className="block text-[13px] font-medium text-ink-2">
                    Access code
                  </label>
                  <input
                    id="access-code"
                    name="code"
                    required
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    placeholder="FOLIO-XXXX-XXXX-XXXX"
                    className="w-full rounded-lg border border-line-strong bg-surface px-3 py-2 font-mono text-[14px] tracking-wide"
                  />
                  <button className={buttonClass("outline", "sm", "w-full")}>Create account with Google</button>
                </form>
              </div>
            ) : canSignIn ? (
              <a href="/api/auth/google/start?intent=signin" className={buttonClass("outline", "md", "w-full h-11")}>
                Sign in with Google
              </a>
            ) : (
              <div className="rounded-xl bg-surface-2 p-4 text-[13px] text-muted">
                <p className="font-medium text-ink-2">Sign-in isn&apos;t available yet.</p>
                <p className="mt-1">This site is still being set up. Please check back soon{env.demoEnabled ? ", or try the demo above" : ""}.</p>
                <details className="mt-2">
                  <summary className="cursor-pointer text-[12px]">For the site owner</summary>
                  <p className="mt-1 text-[12px]">
                    Missing settings: {[...missing, ...(features.googleOAuth ? [] : ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"])].join(", ")}. See the README.
                  </p>
                </details>
              </div>
            )}

            {devLogin && (
              <form action="/api/auth/dev" method="post" className="mt-5 space-y-2 rounded-xl border border-dashed border-line-strong p-4">
                <p className="text-[12px] font-semibold uppercase tracking-wider text-muted">Local development sign-in</p>
                <label className="block text-[13px]">
                  <span className="sr-only">Email</span>
                  <input name="email" type="email" required placeholder="you@example.com" className="w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-[14px]" />
                </label>
                <label className="block text-[13px]">
                  <span className="sr-only">Name</span>
                  <input name="name" placeholder="Your name" className="w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-[14px]" />
                </label>
                <button className={buttonClass("outline", "sm", "w-full")}>Sign in (dev only)</button>
              </form>
            )}
          </div>
        </div>
        <LegalFooter className="mt-16" />
      </div>
    </div>
  );
}
