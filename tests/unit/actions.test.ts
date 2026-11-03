import { describe, expect, it } from "vitest";
import { DemoRepository } from "@/lib/data/demo-repo";
import { localEngine } from "@/lib/ai/engine";
import { DEMO_TZ, DEMO_USER, demoNow } from "@/lib/demo/seed";
import { approveAction, editAction, payloadHash, rejectAction, retryAction, runAction, stageAction } from "@/lib/actions/service";
import type { Ctx } from "@/lib/services/context";
import { chat, getDossier, loadBoard, search, setPriorityState } from "@/lib/services/workspace";

function demoCtx(session = `test-${Math.random().toString(36).slice(2)}-session`): Ctx {
  return {
    mode: "demo",
    repo: new DemoRepository(session),
    viewer: { id: "demo", ...DEMO_USER },
    tz: DEMO_TZ,
    now: demoNow(),
    scope: null,
    ai: localEngine,
    selfEmails: [DEMO_USER.email],
  };
}

const reply = (body = "Yes — let's lock the core pages.") => ({
  kind: "send_reply" as const,
  data: { to: ["dana@acmestudio.com"], cc: [], subject: "Re: Launch scope", body, inReplyToRecordId: "r_acme_mail_scope" },
});

describe("action lifecycle (demo)", () => {
  it("stages, refuses a stale approval, approves the exact payload, and never sends in demo mode", async () => {
    const ctx = demoCtx();
    const { action, duplicate } = await stageAction(ctx, { provider: "gmail", payload: reply(), priorityId: null, clientId: "acme" });
    expect(duplicate).toBe(false);
    expect(action.status).toBe("staged");

    await expect(approveAction(ctx, action.id, payloadHash(reply("something else")))).rejects.toThrow(/changed after you reviewed/);

    const done = await approveAction(ctx, action.id, action.payloadHash);
    expect(done.status).toBe("blocked");
    expect(done.statusDetail).toMatch(/Demo mode/);
    expect(done.externalId).toBeNull();

    const audit = (await ctx.repo.listAudit()).map((e) => e.type);
    expect(audit).toEqual(expect.arrayContaining(["action.staged", "action.approved", "action.blocked"]));
  });

  it("prevents staging the same action twice", async () => {
    const ctx = demoCtx();
    const a = await stageAction(ctx, { provider: "gmail", payload: reply(), priorityId: null, clientId: null });
    const b = await stageAction(ctx, { provider: "gmail", payload: reply(), priorityId: null, clientId: null });
    expect(b.duplicate).toBe(true);
    expect(b.action.id).toBe(a.action.id);
    // After discarding, the same reply may be staged again.
    await rejectAction(ctx, a.action.id);
    const c = await stageAction(ctx, { provider: "gmail", payload: reply(), priorityId: null, clientId: null });
    expect(c.duplicate).toBe(false);
  });

  it("re-hashes on edit so the old approval fingerprint no longer works", async () => {
    const ctx = demoCtx();
    const { action } = await stageAction(ctx, { provider: "gmail", payload: reply(), priorityId: null, clientId: null });
    const edited = await editAction(ctx, action.id, reply("Edited body"));
    expect(edited.payloadHash).not.toBe(action.payloadHash);
    await expect(approveAction(ctx, action.id, action.payloadHash)).rejects.toThrow(/changed/);
  });

  it("executes at most once even when run concurrently", async () => {
    const ctx = demoCtx();
    const { action } = await stageAction(ctx, { provider: "google_calendar", payload: { kind: "create_event", data: { title: "Prep", startsAt: "2026-11-02T18:00:00Z", endsAt: "2026-11-02T18:15:00Z", attendees: [], description: "" } }, priorityId: null, clientId: null });
    await ctx.repo.transitionAction(action.id, ["staged"], { status: "approved" });
    const results = await Promise.all([runAction(ctx, action.id), runAction(ctx, action.id), runAction(ctx, action.id)]);
    const final = await ctx.repo.getAction(action.id);
    expect(final!.attempts).toBe(1);
    expect(results.every((r) => r.id === action.id)).toBe(true);
  });

  it("validates payloads", async () => {
    const ctx = demoCtx();
    await expect(stageAction(ctx, { provider: "gmail", payload: { kind: "send_reply", data: { to: ["not-an-email"], subject: "x", body: "y" } }, priorityId: null, clientId: null })).rejects.toThrow();
  });

  it("allows a manual retry of a blocked action", async () => {
    const ctx = demoCtx();
    const { action } = await stageAction(ctx, { provider: "jira", payload: { kind: "update_task", data: { recordId: "r_acme_jira_142", status: "done", comment: "" } }, priorityId: null, clientId: null });
    const blocked = await approveAction(ctx, action.id, action.payloadHash);
    expect(blocked.status).toBe("blocked");
    const again = await retryAction(ctx, action.id);
    expect(again.status).toBe("blocked");
    expect(again.attempts).toBe(2);
  });
});

describe("workspace services (demo)", () => {
  it("isolates demo sessions from each other", async () => {
    const a = demoCtx("session-aaaaaaaaaaaaaaaa");
    const b = demoCtx("session-bbbbbbbbbbbbbbbb");
    const p = (await loadBoard(a)).now[0];
    await setPriorityState(a, p.id, "handled");
    expect((await loadBoard(a)).handled.some((x) => x.id === p.id)).toBe(true);
    expect((await loadBoard(b)).handled.some((x) => x.id === p.id)).toBe(false);
  });

  it("scopes the board, search and chat to the selected client", async () => {
    const ctx = { ...demoCtx(), scope: "bloom" };
    const board = await loadBoard(ctx);
    expect(board.priorities.every((p) => p.clientId === "bloom")).toBe(true);
    const hits = await search(ctx, "launch scope");
    expect(hits.filter((h) => h.type === "record").every((h) => h.clientId === "bloom")).toBe(true);
    const res = await chat(ctx, "What needs me today?", []);
    const ids = res.citations.map((c) => c.recordId);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.every((id) => id.startsWith("r_bloom"))).toBe(true);
  });

  it("builds a dossier with messages, events, tasks and next steps", async () => {
    const ctx = demoCtx();
    const p = (await loadBoard(ctx)).now.find((x) => x.clientId === "acme")!;
    const d = (await getDossier(ctx, p.id))!;
    expect(d.messages.length).toBe(2);
    expect(d.events.length).toBe(1);
    expect(d.tasks.length).toBe(1);
    expect(d.summary).toContain("Dana Reyes");
    expect(d.nextSteps.map((s) => s.action)).toEqual(expect.arrayContaining(["reply", "update_task", "schedule"]));
  });
});
