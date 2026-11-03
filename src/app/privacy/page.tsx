import type { Metadata } from "next";
import Link from "next/link";
import { env, features } from "@/lib/env";
import { H2, LegalPage, List } from "@/components/legal-page";

export const metadata: Metadata = { title: "Privacy policy" };
// Rendered per request so SUPPORT_EMAIL and AI settings take effect after a restart, without a rebuild.
export const dynamic = "force-dynamic";

export default function PrivacyPolicyPage() {
  const contact = env.supportEmail;
  return (
    <LegalPage title="Privacy policy" updated="November 2, 2026">
      <p className="mt-6">
        work is a workspace that brings your email, calendar and tasks into one prioritized view. This policy explains what information work collects, how it&apos;s used,
        who it&apos;s shared with, and how you can delete it. It applies to the work service at {env.appUrl.replace(/^https?:\/\//, "")}.
      </p>

      <H2>Information work collects</H2>
      <List>
        <li>
          <strong>Your Google account basics</strong>: your name and email address when you sign in with Google. work uses them to identify your account.
        </li>
        <li>
          <strong>Gmail</strong>, only if you connect it: your email from the last 14 days and new email as it arrives. work keeps the subject, sender, recipients, date,
          the plain-text body (up to 20,000 characters), the thread ID and a link back to Gmail. Attachments aren&apos;t saved.
        </li>
        <li>
          <strong>Google Calendar</strong>, only if you connect it: events on your main calendar from one week ago to three weeks ahead, including the title, time,
          location, attendees, description and a link back to Google Calendar.
        </li>
        <li>
          <strong>What you create in work</strong>: your client list, items you mark as handled, replies and events you draft, and a history of actions you approve.
        </li>
        <li>
          <strong>Access keys from Google</strong>: when you connect an app, Google gives work keys to read it. These are stored encrypted and never sent to your browser.
        </li>
        <li>
          <strong>A login cookie</strong> that keeps you signed in. work doesn&apos;t use advertising or tracking cookies, and doesn&apos;t use third-party analytics.
        </li>
      </List>

      <H2>How work uses your information</H2>
      <p>work uses your information only to provide the features you see in the app:</p>
      <List>
        <li>Ranking what needs your attention and explaining why.</li>
        <li>Showing related messages, meetings and tasks together, and searching them.</li>
        <li>Writing summaries and suggested next steps.</li>
        <li>
          Sending a reply or creating a calendar event, but <strong>only</strong> after you turn on that permission and approve the exact action. work never sends,
          changes or deletes anything in your accounts on its own.
        </li>
      </List>

      <H2>Google user data</H2>
      <p>
        work&apos;s use and transfer of information received from Google APIs adheres to the{" "}
        <a href="https://developers.google.com/terms/api-services-user-data-policy" className="font-medium text-accent-text underline" rel="noreferrer">
          Google API Services User Data Policy
        </a>
        , including the Limited Use requirements. In particular:
      </p>
      <List>
        <li>Google data is used only to provide and improve the user-facing features described above.</li>
        <li>Google data is never sold, never used for advertising, and never used to train general-purpose AI models.</li>
        <li>
          People don&apos;t read your Google data, except with your permission, when needed for security or to investigate abuse, or when required by law.
        </li>
        <li>Google data is only shared with the service providers listed below, and only as needed to run these features.</li>
      </List>

      <H2>Who your information is shared with</H2>
      <List>
        <li>
          <strong>Hosting</strong>: work runs on a private server, with traffic passing through Cloudflare for security and performance.
        </li>
        <li>
          <strong>AI summaries ({env.geminiApiKey ? "Google Gemini" : "Anthropic"})</strong>:{" "}
          {!features.ai
            ? "currently turned off. If it's turned on in the future, only the specific items needed for a request would be sent to an AI provider, and this policy will be updated first."
            : env.geminiApiKey
              ? "when you ask for a summary, a draft or an answer, the specific items needed for that request (never your whole mailbox) are sent to Google's Gemini API to generate it. work uses Gemini's paid service, under which Google doesn't use this data to train or improve its models."
              : "when you ask for a summary, a draft or an answer, the specific items needed for that request (never your whole mailbox) are sent to Anthropic's Claude to generate it. Anthropic doesn't use this data to train its models."}
        </li>
        <li>
          <strong>Search (Voyage AI)</strong>:{" "}
          {features.voyage
            ? "the text of your items is sent to Voyage AI to build a search index."
            : "currently not used. Search runs entirely on work's server."}
        </li>
      </List>
      <p className="mt-3">work doesn&apos;t sell or rent your information to anyone.</p>

      <H2>How your information is protected</H2>
      <List>
        <li>All traffic is encrypted (HTTPS).</li>
        <li>Access keys from Google are encrypted on the server (AES-256-GCM).</li>
        <li>Each account&apos;s data is separated at the database level, so one account can&apos;t read another&apos;s.</li>
        <li>work asks for read-only access first and asks for send or edit access only when you turn it on.</li>
      </List>

      <H2>Keeping and deleting your information</H2>
      <List>
        <li>work keeps your information while your account exists.</li>
        <li>
          <strong>Disconnecting an app</strong> (Settings → Connected apps) deletes everything synced from it and revokes work&apos;s access to it.
        </li>
        <li>
          <strong>Deleting your account</strong> (Settings → Data &amp; privacy → Delete your account) permanently removes all of your data from work and revokes its access to
          your Google account.
        </li>
        <li>
          You can also revoke work&apos;s access at any time from your{" "}
          <a href="https://myaccount.google.com/connections" className="font-medium text-accent-text underline" rel="noreferrer">
            Google account settings
          </a>
          .
        </li>
      </List>

      <H2>Children</H2>
      <p>work is a work tool and isn&apos;t intended for anyone under 16.</p>

      <H2>Changes to this policy</H2>
      <p>If this policy changes, the date at the top will be updated. Significant changes will be shown in the app before they take effect.</p>

      <H2>Contact</H2>
      <p>
        {contact ? (
          <>
            Questions or requests about your data:{" "}
            <a href={`mailto:${contact}`} className="font-medium text-accent-text underline">
              {contact}
            </a>
            .
          </>
        ) : (
          <>Questions or requests about your data can be sent to the person who invited you to work.</>
        )}{" "}
        See also the <Link href="/terms" className="font-medium text-accent-text underline">terms of use</Link>.
      </p>
    </LegalPage>
  );
}
