"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { and, eq } from "drizzle-orm";
import { requireCtx } from "@/lib/context";
import { withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { decryptSecret } from "@/lib/crypto";
import { env } from "@/lib/env";
import { revokeToken, type GoogleTokens } from "@/lib/connectors/google/oauth";
import { runInitialSync } from "@/lib/connectors/google/initial-sync";
import { importSampleData, removeSampleData } from "@/lib/services/clients";
import type { Result } from "./actions";

async function liveCtx() {
  const ctx = await requireCtx();
  if (ctx.mode !== "live") throw new Error("Connections are only available when signed in. The demo never connects to real accounts.");
  return ctx;
}

async function wrap<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    const data = await fn();
    revalidatePath("/", "layout");
    return { ok: true, data };
  } catch (e) {
    console.error(e);
    return { ok: false, error: e instanceof Error ? e.message : "Something went wrong." };
  }
}

export async function syncNowAction(connectionId: string): Promise<Result<null>> {
  return wrap(async () => {
    const ctx = await liveCtx();
    after(() => runInitialSync(ctx.repo.workspaceId, [connectionId]));
    return null;
  });
}

export async function disableWriteAction(connectionId: string): Promise<Result<null>> {
  return wrap(async () => {
    const ctx = await liveCtx();
    const ws = ctx.repo.workspaceId;
    await withTenant(ws, (tx) => tx.update(t.connections).set({ sendEnabled: false }).where(and(eq(t.connections.id, connectionId), eq(t.connections.workspaceId, ws))));
    await ctx.repo.appendAudit({ actor: ctx.viewer.email, type: "permission.disabled", summary: "Turned off sending/editing for a connection. Approved actions for it will be blocked." });
    return null;
  });
}

export async function disconnectAction(connectionId: string): Promise<Result<null>> {
  return wrap(async () => {
    const ctx = await liveCtx();
    const ws = ctx.repo.workspaceId;
    const removed = await withTenant(ws, async (tx) => {
      const [conn] = await tx.select().from(t.connections).where(and(eq(t.connections.id, connectionId), eq(t.connections.workspaceId, ws)));
      if (!conn) throw new Error("Connection not found.");
      // Records synced through this connection are deleted by ON DELETE CASCADE.
      await tx.delete(t.connections).where(eq(t.connections.id, conn.id));
      const remaining = await tx
        .select({ id: t.connections.id })
        .from(t.connections)
        .where(and(eq(t.connections.workspaceId, ws), eq(t.connections.accountEmail, conn.accountEmail)));
      return { conn, lastForAccount: remaining.length === 0 };
    });
    if (removed.lastForAccount) {
      const tokens = JSON.parse(decryptSecret(removed.conn.encryptedTokens, env.encryptionKey)) as GoogleTokens;
      await revokeToken(tokens.refresh_token ?? tokens.access_token);
    }
    await ctx.repo.appendAudit({
      actor: ctx.viewer.email,
      type: "connection.disconnected",
      summary: `Disconnected ${removed.conn.provider} (${removed.conn.accountEmail}) and deleted its synced records${removed.lastForAccount ? "; Google access was revoked" : ""}.`,
    });
    return null;
  });
}

export async function importSampleAction(): Promise<Result<number>> {
  return wrap(async () => importSampleData(await liveCtx()));
}

export async function removeSampleAction(): Promise<Result<null>> {
  return wrap(async () => {
    await removeSampleData(await liveCtx());
    return null;
  });
}
