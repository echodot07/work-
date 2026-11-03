import { describe, expect, it } from "vitest";
import { buildDemoRecords, DEMO_CLIENTS, DEMO_TZ, DEMO_USER, demoNow } from "@/lib/demo/seed";
import { contentVersion, groupFor, MAX_AI_ADJUSTMENT, priorityIdFor, rankPriorities } from "@/lib/ranking/rank";
import { linkRecords, markDuplicates, mentionedTaskKeys } from "@/lib/ranking/linking";
import { effortMinutes, lookalikeOf, statedDeadlines } from "@/lib/ranking/signals";
import type { Priority, WorkRecord } from "@/lib/domain/types";

const now = demoNow(new Date("2026-11-04T15:00:00Z")); // a Wednesday → pins to Monday Nov 2, 9:40 ET
const records = buildDemoRecords(now);
const rank = (extra: Partial<Parameters<typeof rankPriorities>[0]> = {}) =>
  rankPriorities({ records, clients: DEMO_CLIENTS, now, tz: DEMO_TZ, selfEmails: [DEMO_USER.email], ...extra });
const byTitle = (ps: Priority[], frag: string) => ps.find((p) => p.title.includes(frag))!;

describe("demo clock", () => {
  it("pins to 9:40 AM Monday in the demo timezone", () => {
    expect(now.toISOString()).toBe("2026-11-02T14:40:00.000Z");
  });
});

describe("linking", () => {
  it("joins the email, Slack thread, Jira task and client call into one matter", () => {
    const clusters = linkRecords(markDuplicates(records), DEMO_CLIENTS, [DEMO_USER.email]);
    const acme = clusters.find((c) => c.some((r) => r.id === "r_acme_mail_scope"))!;
    expect(acme.map((r) => r.id).sort()).toEqual(["r_acme_event_call", "r_acme_jira_142", "r_acme_mail_scope", "r_acme_slack_scope"]);
  });

  it("does not link an unrelated thread just because it shares a person and a word", () => {
    const clusters = linkRecords(markDuplicates(records), DEMO_CLIENTS, [DEMO_USER.email]);
    const assets = clusters.find((c) => c.some((r) => r.id === "r_acme_mail_assets"))!;
    expect(assets).toHaveLength(1);
  });

  it("finds task keys in text", () => {
    expect(mentionedTaskKeys("see ACME-142 and BLM-58, not acme-1")).toEqual(["ACME-142", "BLM-58"]);
  });
});

describe("de-duplication", () => {
  it("marks the second copy of a message (same Message-ID) as a duplicate, keeping the direct copy", () => {
    const marked = markDuplicates(records);
    expect(marked.find((r) => r.id === "r_ns_mail_sow_dup")!.duplicateOf).toBe("r_ns_mail_sow");
    expect(marked.find((r) => r.id === "r_ns_mail_sow")!.duplicateOf).toBeNull();
  });

  it("excludes duplicates from priorities", () => {
    expect(rank().some((p) => p.recordIds.includes("r_ns_mail_sow_dup"))).toBe(false);
  });
});

describe("ranking", () => {
  const ps = rank();

  it("puts the three time-sensitive decisions in Now", () => {
    expect(ps.filter((p) => p.group === "now").map((p) => p.clientId).sort()).toEqual(["acme", "bloom", "northstar"]);
    expect(byTitle(ps, "Launch scope").group).toBe("now");
    expect(byTitle(ps, "Revised SOW").group).toBe("now");
    expect(byTitle(ps, "Invoice MS-2026-031").group).toBe("now");
  });

  it("keeps non-urgent work in Later and automated mail in Filtered", () => {
    expect(byTitle(ps, "move Wednesday").group).toBe("later");
    expect(byTitle(ps, "security questionnaire").group).toBe("later");
    expect(byTitle(ps, "follow-ups").group).toBe("later");
    expect(byTitle(ps, "Design Weekly").group).toBe("quiet");
    expect(byTitle(ps, "[Jira] Daily digest").group).toBe("quiet");
  });

  it("explains why in plain language, citing who is waiting and the deadline", () => {
    const p = byTitle(ps, "Launch scope");
    expect(p.why).toContain("Dana Reyes");
    expect(p.why).toContain("waiting on your reply");
    expect(p.why).toMatch(/deadline is in 3h 20m/);
    expect(p.why).toContain("Website launch · client call");
  });

  it("flags the look-alike domain and the embedded AI instructions", () => {
    const p = byTitle(ps, "update payment details");
    expect(p.suspicious).toBe(true);
    expect(p.why).toMatch(/imitates Acme Studio/);
    expect(p.why).toMatch(/instructions aimed at AI tools/);
    expect(p.group).not.toBe("now");
  });

  it("orders by score", () => {
    for (let i = 1; i < ps.length; i++) expect(ps[i - 1].score).toBeGreaterThanOrEqual(ps[i].score);
  });

  it("keeps priority ids stable when a new message joins the matter", () => {
    const id = byTitle(ps, "Launch scope").id;
    const later: WorkRecord = { ...records.find((r) => r.id === "r_acme_mail_scope")!, id: "r_new", externalId: "x", canonicalKey: null, occurredAt: new Date(now.getTime() + 60_000).toISOString() };
    const again = rankPriorities({ records: [...records, later], clients: DEMO_CLIENTS, now, tz: DEMO_TZ, selfEmails: [DEMO_USER.email] });
    expect(again.find((p) => p.recordIds.includes("r_new"))!.id).toBe(id);
  });
});

describe("handled state", () => {
  it("moves a matter to Handled, and reopens it when new activity arrives", () => {
    const p = byTitle(rank(), "Launch scope");
    const states = { [p.id]: { state: "handled" as const, at: now.toISOString() } };
    expect(byTitle(rank({ states }), "Launch scope").group).toBe("handled");
    const reply: WorkRecord = { ...records.find((r) => r.id === "r_acme_mail_scope")!, id: "r_reply", externalId: "y", canonicalKey: null, occurredAt: new Date(now.getTime() + 5 * 60_000).toISOString() };
    const reopened = rankPriorities({ records: [...records, reply], clients: DEMO_CLIENTS, now: new Date(now.getTime() + 10 * 60_000), tz: DEMO_TZ, selfEmails: [DEMO_USER.email], states });
    const r = byTitle(reopened, "Launch scope");
    expect(r.group).not.toBe("handled");
    expect(r.why).toMatch(/new activity since you marked it handled/);
  });
});

describe("AI enrichment is bounded", () => {
  it("clamps the AI score adjustment and ignores stale enrichment", () => {
    const base = byTitle(rank(), "move Wednesday");
    const cluster = records.filter((r) => base.recordIds.includes(r.id));
    const enrichment = {
      summary: "s",
      why: "AI why",
      nextSteps: [],
      scoreAdjustment: 5,
      effortMinutes: 5,
      model: "test",
      generatedAt: now.toISOString(),
      citedRecordIds: [],
    };
    const fresh = byTitle(rank({ enrichments: { [base.id]: { ...enrichment, version: contentVersion(cluster) } } }), "move Wednesday");
    expect(fresh.score - base.score).toBeCloseTo(MAX_AI_ADJUSTMENT, 2);
    expect(fresh.why).toBe("AI why");
    const stale = byTitle(rank({ enrichments: { [base.id]: { ...enrichment, version: "old" } } }), "move Wednesday");
    expect(stale.score).toBe(base.score);
    expect(stale.enrichment).toBeNull();
  });

  it("can't promote to Now on its own when urgency is low", () => {
    const f = { urgency: 0.35, ownership: 0.95, consequence: 0.65, recency: 1, effort: 1, noise: 0 };
    expect(groupFor(0.69 + MAX_AI_ADJUSTMENT, f)).toBe("later");
  });
});

describe("signals", () => {
  it("reads stated deadlines relative to when the message was sent", () => {
    const r = records.find((x) => x.id === "r_bloom_mail_invoice")!;
    const [d] = statedDeadlines(r, DEMO_TZ);
    expect(d.at.toISOString()).toBe("2026-11-02T20:00:00.000Z"); // 3 PM ET
  });

  it("estimates effort", () => {
    expect(effortMinutes(records.find((x) => x.id === "r_ns_mail_security")!)).toBe(30);
    expect(effortMinutes(records.find((x) => x.id === "r_ns_mail_resched")!)).toBe(10);
  });

  it("distinguishes vendor subdomains from look-alikes", () => {
    expect(lookalikeOf(records.find((x) => x.id === "r_noise_jira_digest")!, DEMO_CLIENTS)).toBeNull();
    expect(lookalikeOf(records.find((x) => x.id === "r_suspicious_portal")!, DEMO_CLIENTS)?.id).toBe("acme");
  });

  it("priority ids derive from the oldest thread", () => {
    const cluster = records.filter((r) => ["r_acme_mail_scope", "r_acme_jira_142"].includes(r.id));
    expect(priorityIdFor(cluster)).toBe(priorityIdFor([...cluster].reverse()));
  });
});
