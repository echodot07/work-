import { NextResponse } from "next/server";
import { getCtx } from "@/lib/context";
import { getDossier } from "@/lib/services/workspace";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { id } = await params;
  const dossier = await getDossier(ctx, id);
  if (!dossier) return NextResponse.json({ error: "This item no longer exists." }, { status: 404 });
  return NextResponse.json({
    ...dossier,
    mode: ctx.mode,
    tz: ctx.tz,
    now: ctx.now.toISOString(),
    ai: { label: ctx.ai.label, external: ctx.ai.external },
  });
}
