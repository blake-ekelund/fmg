import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabaseServer";
import { requireInternalUser } from "@/lib/email/server-auth";
import { appOrigin, publicOriginFromRequest } from "@/lib/email/origin";
import { dispatchEmail, willUseResend } from "@/lib/email/dispatch";
import { resolveSender } from "@/lib/email/sender";
import { portalInviteEmail } from "@/lib/portal/inviteEmail";
import { isStaffProfile } from "@/lib/staff";
import { getAccessTokenForUser } from "@/lib/email/tokens";
import { resolveSystemSenderUserId } from "@/lib/email/systemSender";

/**
 * An Outlook mailbox to send the invitation from: the person clicking Invite,
 * else the company's automated-email mailbox. A note from a real FMG mailbox
 * reaches the inbox; the same email from the marketing sending domain was
 * filed as spam by Gmail (Dec 2026). Null when no mailbox works.
 */
async function outlookTokenFor(userId: string): Promise<string | null> {
  try {
    return (await getAccessTokenForUser(userId)).accessToken;
  } catch {
    // Not connected, or needs reconnecting: try the company mailbox.
  }
  try {
    const systemId = await resolveSystemSenderUserId();
    if (systemId && systemId !== userId) return (await getAccessTokenForUser(systemId)).accessToken;
  } catch {
    // Falls through to Resend.
  }
  return null;
}

export const runtime = "nodejs";

/**
 * POST /api/portal/invite  { repId }
 *
 * Internal-only. Provisions a portal login for a rep from the sales_reps roster
 * and links it to a profile with access='rep' + rep_agency_code (from the
 * roster). The rep chooses a password from the invitation link and lands on
 * /portal.
 *
 * The invitation is OUR email (lib/portal/inviteEmail.ts, Natural Inspirations
 * styling); Supabase only mints the single-use link. It goes out from an
 * Outlook mailbox when one is connected (the inviter's, else the company's),
 * otherwise through Resend. With neither, Supabase sends its own plain invite.
 *
 * Inviting again before the rep has opened the link sends a fresh one. A rep
 * who is already in gets no email; FMG staff are refused, because linking
 * their login as a rep would replace their staff access.
 */
export async function POST(request: Request) {
  const internal = await requireInternalUser(request);
  if (!internal) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  let body: { repId?: string };
  try {
    body = (await request.json()) as { repId?: string };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (!body.repId) return NextResponse.json({ error: "repId is required" }, { status: 400 });

  // Resolve the rep from the roster.
  const { data: rep, error: repErr } = await supabaseServer
    .from("sales_reps")
    .select("id, name, email, agency_code")
    .eq("id", body.repId)
    .maybeSingle();

  if (repErr) return NextResponse.json({ error: repErr.message }, { status: 500 });
  if (!rep) return NextResponse.json({ error: "Rep not found" }, { status: 404 });

  const email = (rep.email ?? "").trim().toLowerCase();
  if (!email) {
    return NextResponse.json({ error: "This rep has no email on file." }, { status: 400 });
  }
  if (rep.agency_code == null) {
    return NextResponse.json(
      { error: "This rep has no agency code — set one before inviting." },
      { status: 400 },
    );
  }

  const firstName = String(rep.name ?? "").trim().split(/\s+/)[0] || "there";

  // A login that already uses this email (staff, an earlier invite, a shopper).
  const { data: existing } = await supabaseServer
    .from("profiles")
    .select("id, access, first_name")
    .eq("email", email)
    .maybeSingle();

  if (isStaffProfile(existing)) {
    return NextResponse.json(
      {
        error:
          "This email already signs in as FMG staff. Nothing was sent, because a rep invitation would replace that staff access. Use a different email for the rep login.",
      },
      { status: 409 },
    );
  }

  // 1. Create the login and get its single-use link (or, without Resend, let
  //    Supabase send its own invite). An already-registered login is reused.
  const sender = resolveSender({ brand: "ni" });
  const outlookToken = await outlookTokenFor(internal.id);
  const branded = !!outlookToken || willUseResend(sender);
  let userId: string | null = null;
  let tokenHash: string | null = null;
  let alreadyRegistered = false;

  let createError: string | null = null;
  if (branded) {
    const link = await supabaseServer.auth.admin.generateLink({ type: "invite", email });
    createError = link.error?.message ?? null;
    userId = link.data?.user?.id ?? null;
    tokenHash = link.data?.properties?.hashed_token ?? null;
  } else {
    const inv = await supabaseServer.auth.admin.inviteUserByEmail(email, {
      redirectTo: `${publicOriginFromRequest(request)}/auth/reset-password`,
    });
    createError = inv.error?.message ?? null;
    userId = inv.data?.user?.id ?? null;
  }

  if (createError) {
    if (!/already|registered|exists/i.test(createError)) {
      return NextResponse.json({ error: createError }, { status: 500 });
    }
    alreadyRegistered = true;
    userId = existing?.id ?? null;
    if (!userId) {
      const { data: list } = await supabaseServer.auth.admin.listUsers({ perPage: 1000 });
      userId = list?.users.find((u) => (u.email ?? "").toLowerCase() === email)?.id ?? null;
    }
    if (!userId) {
      return NextResponse.json(
        { error: "An account exists for this email but could not be located." },
        { status: 500 },
      );
    }
  }

  if (!userId) {
    return NextResponse.json({ error: "Could not provision the account." }, { status: 500 });
  }

  // 2. Link the profile: role=rep, scoped to the rep's agency.
  const { error: profErr } = await supabaseServer.from("profiles").upsert(
    {
      id: userId,
      email,
      first_name: firstName,
      access: "rep",
      rep_agency_code: rep.agency_code,
    },
    { onConflict: "id" },
  );

  if (profErr) return NextResponse.json({ error: profErr.message }, { status: 500 });

  // 3. Send our own invitation. The link goes to our domain, which exchanges
  //    the token for a session (see app/auth/reset-password).
  if (branded && !alreadyRegistered) {
    if (!tokenHash) {
      return NextResponse.json(
        { error: "The login was created but no invitation link came back. Click Invite again to send it." },
        { status: 502 },
      );
    }
    const url = `${appOrigin()}/auth/reset-password?token_hash=${encodeURIComponent(tokenHash)}&type=invite`;
    const { subject, html, text } = portalInviteEmail({ firstName, url });
    try {
      await dispatchEmail({
        input: { subject, bodyHtml: html, bodyText: text, to: [{ address: email, name: String(rep.name ?? "").trim() || undefined }] },
        // Outlook first: no brand sender means dispatchEmail uses the mailbox token.
        sender: outlookToken ? null : sender,
        accessToken: outlookToken,
      });
    } catch (e) {
      console.error("[portal-invite] send failed", email, e);
      return NextResponse.json(
        {
          error: `The login was created but the invitation email didn't send (${e instanceof Error ? e.message : String(e)}). Click Invite again to resend it.`,
        },
        { status: 502 },
      );
    }
  }

  return NextResponse.json({
    ok: true,
    invited: !alreadyRegistered,
    email,
    portalStatus: alreadyRegistered ? "member" : "invited",
    message: alreadyRegistered
      ? "They already have a login, so no email was sent. Portal access is on; they sign in with their existing password."
      : "Invitation sent.",
  });
}
