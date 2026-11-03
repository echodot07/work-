import type { Metadata } from "next";
import Link from "next/link";
import { env } from "@/lib/env";
import { H2, LegalPage, List } from "@/components/legal-page";

export const metadata: Metadata = { title: "Terms of use" };
// Rendered per request so SUPPORT_EMAIL and AI settings take effect after a restart, without a rebuild.
export const dynamic = "force-dynamic";

export default function TermsPage() {
  const contact = env.supportEmail;
  return (
    <LegalPage title="Terms of use" updated="November 2, 2026">
      <p className="mt-6">By using work, you agree to these terms. If you don&apos;t agree, please don&apos;t use work.</p>

      <H2>Access</H2>
      <p>work is invite-only. Accounts are created with an access code from the site owner, who can revoke access codes at any time.</p>

      <H2>Your content</H2>
      <List>
        <li>Your email, calendar and other content stay yours. work only uses them to provide the service, as described in the <Link href="/privacy" className="font-medium text-accent-text underline">privacy policy</Link>.</li>
        <li>You&apos;re responsible for the replies and events you approve. work sends or creates them exactly as you approved them, and never on its own.</li>
      </List>

      <H2>Acceptable use</H2>
      <p>Don&apos;t use work to break the law, send spam, access accounts that aren&apos;t yours, or interfere with the service or other users.</p>

      <H2>AI and rankings</H2>
      <p>
        work&apos;s rankings, summaries and suggestions are generated automatically and can be wrong or incomplete. Always check important messages yourself before relying on
        them.
      </p>

      <H2>Availability</H2>
      <p>
        work is provided &ldquo;as is&rdquo;, without warranties. It may change, be unavailable at times, or be discontinued. To the extent the law allows, the site owner isn&apos;t
        liable for indirect or consequential losses from using work.
      </p>

      <H2>Ending your use</H2>
      <p>
        You can delete your account at any time from Settings → Data &amp; privacy. Accounts that break these terms may be suspended.
      </p>

      <H2>Changes</H2>
      <p>These terms may be updated. The date at the top shows the latest version.</p>

      {contact && (
        <>
          <H2>Contact</H2>
          <p>
            <a href={`mailto:${contact}`} className="font-medium text-accent-text underline">
              {contact}
            </a>
          </p>
        </>
      )}
    </LegalPage>
  );
}
