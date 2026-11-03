import type { Client, WorkRecord } from "@/lib/domain/types";

/**
 * Decide which client workspace a record belongs to.
 *  1. A participant's email domain matches a client domain (excluding the user's own).
 *  2. A keyword matches: Slack channel (#name), Jira project key (KEY-123) or phrase.
 * Ambiguous matches (two clients) are left unassigned rather than guessed.
 */
export function assignClient(r: Pick<WorkRecord, "author" | "participants" | "title" | "body" | "externalId">, clients: Client[], selfEmails: string[]): string | null {
  const self = new Set(selfEmails.map((e) => e.toLowerCase()));
  const domains = new Set(
    [r.author, ...r.participants]
      .map((p) => p.email?.toLowerCase())
      .filter((e): e is string => !!e && !self.has(e))
      .map((e) => e.split("@")[1]),
  );
  const byDomain = clients.filter((c) => c.domains.some((d) => [...domains].some((x) => x === d || x.endsWith(`.${d}`))));
  if (byDomain.length === 1) return byDomain[0].id;
  if (byDomain.length > 1) return null;

  const text = `${r.title}\n${r.body}\n${r.externalId}`;
  const byKeyword = clients.filter((c) =>
    c.keywords.some((k) => {
      if (!k.trim()) return false;
      if (/^[A-Z][A-Z0-9]{1,9}$/.test(k)) return new RegExp(`\\b${k}-\\d+\\b`).test(text);
      return text.toLowerCase().includes(k.toLowerCase());
    }),
  );
  return byKeyword.length === 1 ? byKeyword[0].id : null;
}
