import { canUseAmazonPayments } from "@/lib/amazonPaymentAccess";
import { NextResponse } from "next/server";
import { getAuthProfile, requireInternalUser } from "@/lib/email/server-auth";
import { PasswordRefused, changePassword, passwordStatus, resetTwoStep } from "@/lib/staffSecurity";

export const runtime = "nodejs";

/**
 * GET  /api/auth/security                       my password's standing: when it was set, when it runs out, whether I must change it
 * POST /api/auth/security { action: "password", password }       set my password (lib/staffSecurity.ts checks every rule)
 * POST /api/auth/security { action: "reset-two-step", userId }   owners only: take two-step sign-in off a teammate's account
 *
 * For staff and reps (anyone with a role here). It answers before two-step
 * sign-in has been passed, because it is part of getting through it.
 */
export async function GET(request: Request) {
  const me = await getAuthProfile(request);
  if (!me?.access) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const status = await passwordStatus(me.id, me.access !== "rep");
  if (!status.ready) return NextResponse.json({ error: "Cannot check your password status. Please retry." }, { status: 503 });
  return NextResponse.json({ ...status, amazonPayments: me.aal === "aal2" && !!me.verifiedFactor && !status.mustChange && canUseAmazonPayments(me.id, me.access), hasFactor: !!me.verifiedFactor, passed: me.aal === "aal2" }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { action?: string; password?: unknown; userId?: unknown } | null;
  try {
    if (body?.action === "password") {
      const me = await getAuthProfile(request);
      if (!me?.access) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
      if (me.verifiedFactor && me.aal !== "aal2") return NextResponse.json({ error: "Verify your authenticator code first.", challenge: true }, { status: 403 });
      if (typeof body.password !== "string" || body.password.length > 200) return NextResponse.json({ error: "Send the new password." }, { status: 400 });
      return NextResponse.json(await changePassword({ userId: me.id, password: body.password, recovering: me.recovering, enforced: me.access !== "rep" }));
    }
    if (body?.action === "reset-two-step") {
      const me = await requireInternalUser(request);
      // The owner's own second step must have been passed: this is the way around someone else's.
      if (!me || me.access !== "owner" || me.aal !== "aal2") {
        return NextResponse.json({ error: "Only an owner who has signed in with two-step sign-in can reset someone else's. Turn yours on in Settings, sign in again with your code, then try again." }, { status: 403 });
      }
      if (typeof body.userId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.userId)) return NextResponse.json({ error: "Send the person's id." }, { status: 400 });
      if (body.userId === me.id) return NextResponse.json({ error: "A different owner must reset your authenticator." }, { status: 403 });
      return NextResponse.json({ removed: await resetTwoStep(body.userId) });
    }
    return NextResponse.json({ error: "Send an action: password or reset-two-step." }, { status: 400 });
  } catch (e) {
    if (e instanceof PasswordRefused) return NextResponse.json({ error: e.message }, { status: 422 });
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
