import { NextResponse } from "next/server";
import { appUrl, env, features } from "@/lib/env";
import { createSession, upsertUser } from "@/lib/auth/session";

/** Local development sign-in (ALLOW_DEV_LOGIN=true, never in production). */
export async function POST(req: Request) {
  if (!env.allowDevLogin || !features.liveReady) return NextResponse.json({ error: "Dev sign-in is disabled" }, { status: 404 });
  const form = await req.formData();
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const name = String(form.get("name") ?? "").trim() || email.split("@")[0];
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return NextResponse.redirect(appUrl("/welcome?error=Enter%20a%20valid%20email"), 303);
  const { userId } = await upsertUser(email, name);
  await createSession(userId);
  return NextResponse.redirect(appUrl("/attention"), 303);
}
