import { NextResponse } from "next/server";
import { getCtx } from "@/lib/context";
import { search } from "@/lib/services/workspace";

export async function GET(req: Request) {
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const q = new URL(req.url).searchParams.get("q")?.slice(0, 200) ?? "";
  return NextResponse.json({ hits: await search(ctx, q) });
}
