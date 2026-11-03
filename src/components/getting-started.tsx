import Link from "next/link";
import { Check } from "lucide-react";
import { buttonClass, Card, cx } from "@/components/ui";
import { ImportSampleButton } from "@/components/import-sample-button";
import { DismissGettingStarted } from "@/components/dismiss-getting-started";

/** First-run checklist for a new account. Disappears once the basics are done, or when dismissed. */
export function GettingStarted({
  connected,
  hasClients,
  hasRecords,
  googleReady,
}: {
  connected: boolean;
  hasClients: boolean;
  hasRecords: boolean;
  googleReady: boolean;
}) {
  const steps = [
    {
      done: connected,
      title: "Connect Gmail and Google Calendar",
      body: "work reads your recent email and meetings. It can't send or change anything unless you allow it later.",
      action: googleReady ? (
        <a
          href="/api/auth/google/start?intent=connect&providers=gmail,google_calendar"
          className={buttonClass("primary", "sm")}
        >
          Connect Google
        </a>
      ) : (
        <Link
          href="/settings/integrations"
          className={buttonClass("outline", "sm")}
        >
          See connection options
        </Link>
      ),
    },
    {
      done: hasClients,
      title: "Add the clients you work with",
      body: "Give each client a name and their email domain (like acme.com). work then sorts every message and meeting by client. Skip this if you don't work with clients.",
      action: (
        <Link href="/clients" className={buttonClass("outline", "sm")}>
          Add clients
        </Link>
      ),
    },
    {
      done: connected && hasRecords,
      title: "Check what needs you",
      body: "This page lists what's urgent first, with a plain-language reason for each item. Click any item to see the full story and draft a reply.",
      action: null,
    },
  ];
  const doneCount = steps.filter((s) => s.done).length;

  return (
    <section aria-labelledby="getting-started-title">
      <Card className="mb-8 p-5 sm:p-6">
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2
              id="getting-started-title"
              className="font-display text-[18px] font-bold"
            >
              Get started with work
            </h2>
            <p className="mt-0.5 text-[14px] text-muted">
              {doneCount} of {steps.length} done · takes about 2 minutes
            </p>
          </div>
          <DismissGettingStarted />
        </div>

        <ol className="mt-5 space-y-3">
          {steps.map((s, i) => (
            <li
              key={s.title}
              className={cx(
                "flex flex-wrap items-start gap-3 rounded-xl border p-4",
                s.done ? "border-ok/30 bg-ok-soft/40" : "border-line",
              )}
            >
              <span
                aria-hidden
                className={cx(
                  "grid size-7 shrink-0 place-items-center rounded-full text-[13px] font-bold",
                  s.done
                    ? "bg-ok text-white"
                    : "bg-accent-soft text-accent-text",
                )}
              >
                {s.done ? <Check className="size-4" /> : i + 1}
              </span>
              <div className="min-w-0 flex-1 basis-60">
                <p
                  className={cx(
                    "text-[15px] font-semibold",
                    s.done
                      ? "text-ink-2 line-through decoration-ok/60"
                      : "text-ink",
                  )}
                >
                  {s.title}
                  <span className="sr-only">
                    {s.done ? " (done)" : " (to do)"}
                  </span>
                </p>
                <p className="mt-0.5 text-[14px] text-muted">{s.body}</p>
              </div>
              {!s.done && s.action}
            </li>
          ))}
        </ol>

        {!hasRecords && (
          <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl bg-surface-2 p-4 text-[14px] text-ink-2">
            <span className="flex-1">
              Want to look around first? Load a sample week. It&apos;s clearly
              marked and you can remove it any time.
            </span>
            <ImportSampleButton />
          </div>
        )}
      </Card>
    </section>
  );
}
