import { NextResponse } from "next/server";
import { randomToken } from "@/lib/crypto";
import { appUrl, env } from "@/lib/env";
import { cookieBase, DEMO_COOKIE, SCOPE_COOKIE } from "@/lib/auth/session";

/** Starts a private demo session with sample data. Nothing external is connected. */
export async function POST(req: Request) {
  if (!env.demoEnabled) return NextResponse.redirect(appUrl("/welcome?error=The%20demo%20isn%27t%20available%20on%20this%20server."), 303);
  const res = NextResponse.redirect(appUrl("/attention"), 303);
  res.cookies.set(DEMO_COOKIE, randomToken(24), { ...cookieBase, maxAge: 60 * 60 * 12 });
  res.cookies.delete(SCOPE_COOKIE);
  return res;
}
