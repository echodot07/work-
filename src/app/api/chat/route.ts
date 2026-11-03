import { NextResponse } from "next/server";
import { z } from "zod";
import { getCtx } from "@/lib/context";
import { chat } from "@/lib/services/workspace";

const Body = z.object({
  question: z.string().trim().min(1).max(2000),
  history: z.array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(8000) })).max(20).default([]),
});

export async function POST(req: Request) {
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  try {
    return NextResponse.json(await chat(ctx, parsed.data.question, parsed.data.history));
  } catch (e) {
    console.error("chat failed", e);
    return NextResponse.json({ error: "The assistant couldn't answer right now. Your records are unchanged; try again in a moment." }, { status: 502 });
  }
}
