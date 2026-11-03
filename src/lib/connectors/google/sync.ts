import "server-only";
import { and, eq } from "drizzle-orm";
import { withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { env } from "@/lib/env";
import { DbRepository } from "@/lib/data/db-repo";
import { assignClient } from "@/lib/connectors/assign";
import type { WorkRecord } from "@/lib/domain/types";
import { connectorFor } from "@/lib/connectors/registry";
import { GoogleApiError, googleFetch, refreshTokens, type GoogleTokens } from "./oauth";
import { normalizeCalendarEvent, normalizeGmail, refineThreadFlags, type CalendarEvent, type GmailMessage } from "./normalize";

type GoogleProvider = "gmail" | "google_calendar";
type ConnectionRow = typeof t.connections.$inferSelect;

export async function saveGoogleConnections(opts: {
  workspaceId: string;
  accountEmail: string;
  tokens: GoogleTokens;
  providers: GoogleProvider[];
  enableWriteFor?: GoogleProvider;
}): Promise<string[]> {
  const granted = opts.tokens.scope.split(" ").filter(Boolean);
  const ids: string[] = [];
  await withTenant(opts.workspaceId, async (tx) => {
    for (const provider of opts.providers) {
      const info = connectorFor(provider);
      // Google lets users untick individual scopes on the consent screen.
      if (!info.readScopes.every((s) => granted.includes(s))) continue;
      const [existing] = await tx
        .select()
        .from(t.connections)
        .where(and(eq(t.connections.workspaceId, opts.workspaceId), eq(t.connections.provider, provider), eq(t.connections.accountEmail, opts.accountEmail)));
      // Keep an existing refresh token if Google didn't return a new one.
      const prev = existing ? (JSON.parse(decryptSecret(existing.encryptedTokens, env.encryptionKey)) as GoogleTokens) : null;
      const tokens: GoogleTokens = { ...opts.tokens, refresh_token: opts.tokens.refresh_token ?? prev?.refresh_token };
      const sendEnabled = provider === opts.enableWriteFor ? info.writeScopes.every((s) => granted.includes(s)) : (existing?.sendEnabled ?? false);
      const values = {
        workspaceId: opts.workspaceId,
        provider,
        accountEmail: opts.accountEmail,
        status: "connected",
        scopes: granted,
        sendEnabled,
        encryptedTokens: encryptSecret(JSON.stringify(tokens), env.encryptionKey),
        cursor: existing?.cursor ?? {},
        lastError: null,
        updatedAt: new Date().toISOString(),
      };
      const [row] = existing
        ? await tx.update(t.connections).set(values).where(eq(t.connections.id, existing.id)).returning()
        : await tx.insert(t.connections).values(values).returning();
      ids.push(row.id);
    }
  });
  return ids;
}

async function loadConnection(workspaceId: string, connectionId: string): Promise<ConnectionRow | null> {
  const [row] = await withTenant(workspaceId, (tx) =>
    tx.select().from(t.connections).where(and(eq(t.connections.id, connectionId), eq(t.connections.workspaceId, workspaceId))),
  );
  return row ?? null;
}

async function patchConnection(workspaceId: string, id: string, patch: Partial<typeof t.connections.$inferInsert>) {
  await withTenant(workspaceId, (tx) =>
    tx.update(t.connections).set({ ...patch, updatedAt: new Date().toISOString() }).where(and(eq(t.connections.id, id), eq(t.connections.workspaceId, workspaceId))),
  );
}

/** Decrypt, refresh if needed, and persist. Marks the connection `needs_reauth` if Google revoked it. */
export async function accessTokenFor(workspaceId: string, conn: ConnectionRow): Promise<string> {
  let tokens = JSON.parse(decryptSecret(conn.encryptedTokens, env.encryptionKey)) as GoogleTokens;
  if (tokens.expires_at > Date.now()) return tokens.access_token;
  try {
    tokens = await refreshTokens(tokens);
  } catch (e) {
    if ((e as { code?: string }).code === "invalid_grant") {
      await patchConnection(workspaceId, conn.id, { status: "needs_reauth", lastError: "Google access was revoked or expired. Reconnect to resume syncing." });
    }
    throw e;
  }
  await patchConnection(workspaceId, conn.id, { encryptedTokens: encryptSecret(JSON.stringify(tokens), env.encryptionKey) });
  return tokens.access_token;
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx]);
      }
    }),
  );
  return out;
}

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";

async function gmailIdsFull(token: string): Promise<{ ids: string[]; historyId: string | null }> {
  const ids: string[] = [];
  let pageToken: string | undefined;
  do {
    const q = new URLSearchParams({ q: "newer_than:14d -in:chats -in:spam -in:trash", maxResults: "100" });
    if (pageToken) q.set("pageToken", pageToken);
    const page = await googleFetch<{ messages?: { id: string }[]; nextPageToken?: string }>(token, `${GMAIL}/messages?${q}`);
    ids.push(...(page.messages ?? []).map((m) => m.id));
    pageToken = page.nextPageToken;
  } while (pageToken && ids.length < 400);
  const profile = await googleFetch<{ historyId: string }>(token, `${GMAIL}/profile`);
  return { ids, historyId: profile.historyId };
}

async function gmailIdsSince(token: string, startHistoryId: string): Promise<{ ids: string[]; deleted: string[]; historyId: string }> {
  const ids = new Set<string>();
  const deleted = new Set<string>();
  let pageToken: string | undefined;
  let historyId = startHistoryId;
  do {
    const q = new URLSearchParams({ startHistoryId, historyTypes: "messageAdded" });
    q.append("historyTypes", "messageDeleted");
    q.append("historyTypes", "labelAdded");
    q.append("historyTypes", "labelRemoved");
    if (pageToken) q.set("pageToken", pageToken);
    const page = await googleFetch<{
      history?: { messagesAdded?: { message: { id: string } }[]; messagesDeleted?: { message: { id: string } }[]; labelsAdded?: { message: { id: string } }[]; labelsRemoved?: { message: { id: string } }[] }[];
      historyId: string;
      nextPageToken?: string;
    }>(token, `${GMAIL}/history?${q}`);
    for (const h of page.history ?? []) {
      for (const m of [...(h.messagesAdded ?? []), ...(h.labelsAdded ?? []), ...(h.labelsRemoved ?? [])]) ids.add(m.message.id);
      for (const m of h.messagesDeleted ?? []) deleted.add(m.message.id);
    }
    historyId = page.historyId;
    pageToken = page.nextPageToken;
  } while (pageToken);
  for (const d of deleted) ids.delete(d);
  return { ids: [...ids], deleted: [...deleted], historyId };
}

export async function syncConnection(workspaceId: string, connectionId: string, selfEmails: string[]): Promise<{ upserted: number; changed: string[] }> {
  const conn = await loadConnection(workspaceId, connectionId);
  if (!conn || conn.status === "needs_reauth") return { upserted: 0, changed: [] };
  const repo = new DbRepository(workspaceId, "00000000-0000-0000-0000-000000000000");
  await patchConnection(workspaceId, conn.id, { status: "syncing" });
  try {
    const token = await accessTokenFor(workspaceId, conn);
    const clients = await repo.listClients();
    // Every connected account belongs to the user, so mail between them counts as "from me".
    const accounts = await withTenant(workspaceId, (tx) =>
      tx.select({ email: t.connections.accountEmail }).from(t.connections).where(eq(t.connections.workspaceId, workspaceId)),
    );
    const self = [...new Set([...selfEmails, conn.accountEmail, ...accounts.map((a) => a.email)])];
    let normalized: WorkRecord[] = [];
    let cursor = conn.cursor as Record<string, string | undefined>;

    if (conn.provider === "gmail") {
      let ids: string[];
      let deleted: string[] = [];
      let historyId: string | null;
      if (cursor.historyId) {
        try {
          ({ ids, deleted, historyId } = await gmailIdsSince(token, cursor.historyId));
        } catch (e) {
          if (e instanceof GoogleApiError && e.status === 404) ({ ids, historyId } = await gmailIdsFull(token));
          else throw e;
        }
      } else ({ ids, historyId } = await gmailIdsFull(token));
      const msgs = await mapLimit(ids, 5, (id) =>
        googleFetch<GmailMessage>(token, `${GMAIL}/messages/${id}?format=full`).catch((e) => (e instanceof GoogleApiError && e.status === 404 ? null : Promise.reject(e))),
      );
      normalized = refineThreadFlags(
        msgs.filter((m): m is GmailMessage => !!m && !(m.labelIds ?? []).includes("DRAFT")).map((m) => normalizeGmail(m, { workspaceId, accountEmail: conn.accountEmail })),
        conn.accountEmail,
      );
      await repo.deleteRecordsByExternalId(conn.id, "gmail", deleted);
      cursor = { ...cursor, historyId: historyId ?? cursor.historyId };
    } else if (conn.provider === "google_calendar") {
      const events: CalendarEvent[] = [];
      let pageToken: string | undefined;
      let nextSyncToken: string | undefined;
      const full = !cursor.syncToken;
      const run = async (useSyncToken: boolean) => {
        do {
          const q = new URLSearchParams({ singleEvents: "true", maxResults: "250", showDeleted: "true" });
          if (useSyncToken && cursor.syncToken) q.set("syncToken", cursor.syncToken);
          else {
            q.set("timeMin", new Date(Date.now() - 7 * 86_400_000).toISOString());
            q.set("timeMax", new Date(Date.now() + 21 * 86_400_000).toISOString());
          }
          if (pageToken) q.set("pageToken", pageToken);
          const page = await googleFetch<{ items?: CalendarEvent[]; nextPageToken?: string; nextSyncToken?: string }>(
            token,
            `https://www.googleapis.com/calendar/v3/calendars/primary/events?${q}`,
          );
          events.push(...(page.items ?? []));
          pageToken = page.nextPageToken;
          nextSyncToken = page.nextSyncToken ?? nextSyncToken;
        } while (pageToken);
      };
      try {
        await run(!full);
      } catch (e) {
        if (e instanceof GoogleApiError && e.status === 410) {
          cursor = {};
          await run(false);
        } else throw e;
      }
      const [{ tz }] = await withTenant(workspaceId, (tx) => tx.select({ tz: t.workspaces.tz }).from(t.workspaces).where(eq(t.workspaces.id, workspaceId)));
      await repo.deleteRecordsByExternalId(
        conn.id,
        "google_calendar",
        events.filter((e) => e.status === "cancelled").map((e) => e.id),
      );
      normalized = events.map((e) => normalizeCalendarEvent(e, { workspaceId, accountEmail: conn.accountEmail, tz })).filter((r): r is WorkRecord => !!r);
      cursor = { ...cursor, syncToken: nextSyncToken ?? cursor.syncToken };
    }

    for (const r of normalized) r.clientId = assignClient(r, clients, self);
    const changed = await repo.upsertRecords(conn.id, normalized);
    await patchConnection(workspaceId, conn.id, { status: "connected", cursor, lastSyncedAt: new Date().toISOString(), lastError: null });
    await repo.appendAudit({
      actor: "folio",
      type: "sync.completed",
      summary: `Synced ${normalized.length} item${normalized.length === 1 ? "" : "s"} from ${connectorFor(conn.provider as "gmail").name} (${conn.accountEmail}).`,
      meta: { connectionId: conn.id, changed: changed.length },
    });
    return { upserted: normalized.length, changed };
  } catch (e) {
    const current = await loadConnection(workspaceId, connectionId);
    await patchConnection(workspaceId, conn.id, {
      status: current?.status === "needs_reauth" ? "needs_reauth" : "error",
      lastError: e instanceof Error ? e.message.slice(0, 500) : "Sync failed",
    });
    throw e;
  }
}

/**
 * The connection to act through. With several accounts connected, prefer the one the item came from
 * (`preferId`), then one that already allows sending/editing, then the oldest.
 */
export async function googleConnectionFor(workspaceId: string, provider: GoogleProvider, preferId?: string | null): Promise<ConnectionRow | null> {
  const rows = await withTenant(workspaceId, (tx) =>
    tx
      .select()
      .from(t.connections)
      .where(and(eq(t.connections.workspaceId, workspaceId), eq(t.connections.provider, provider)))
      .orderBy(t.connections.createdAt),
  );
  return rows.find((r) => r.id === preferId) ?? rows.find((r) => r.sendEnabled && r.status !== "needs_reauth") ?? rows[0] ?? null;
}
