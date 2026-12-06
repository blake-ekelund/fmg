import { NextResponse } from "next/server";
import { signInGuarded } from "@/lib/signInLock";

export const runtime = "nodejs";

/**
 * POST /api/auth/sign-in { email, password }
 *
 * The FMG sign-in page signs in through here so wrong passwords can be counted
 * and the account locked after ten in a row (lib/signInLock.ts). On success it
 * returns the session's tokens for the page to keep; nothing is stored here.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { email?: unknown; password?: unknown } | null;
  const email = typeof body?.email === "string" ? body.email : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!email.trim() || !password || email.length > 320 || password.length > 200) {
    return NextResponse.json({ error: "Type your email and password." }, { status: 400 });
  }
  try {
    const result = await signInGuarded(email, password);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ access_token: result.accessToken, refresh_token: result.refreshToken }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[security] sign-in failed unexpectedly", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Sign-in didn't go through. Try again in a minute." }, { status: 500 });
  }
}
