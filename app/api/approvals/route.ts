import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { approvePost, canApprove, sendBackPost, type ApprovalKind } from "@/lib/approvals";

export const runtime = "nodejs";

/**
 * POST /api/approvals { kind: "blog" | "social", id, action: "approve" | "sendBack" }
 *
 *   approve   sign off a scheduled post so it can go out (owner / admin only)
 *   sendBack  return a scheduled post to its writer as a draft
 */
export async function POST(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const body = (await request.json().catch(() => null)) as {
    kind?: string;
    id?: string;
    action?: string;
  } | null;
  const kind = body?.kind === "blog" || body?.kind === "social" ? (body.kind as ApprovalKind) : null;
  const id = typeof body?.id === "string" && /^[0-9a-f-]{36}$/i.test(body.id) ? body.id : null;
  const action = body?.action === "approve" || body?.action === "sendBack" ? body.action : null;
  if (!kind || !id || !action) {
    // In practice this is a page left open across an update, still sending the
    // older actions — so say what to do, not what the request should look like.
    return NextResponse.json(
      { error: "This page is out of date. Refresh it and try again." },
      { status: 400 },
    );
  }

  if (!(await canApprove(user.id))) {
    return NextResponse.json({ error: "Only an owner or admin can approve posts." }, { status: 403 });
  }

  try {
    if (action === "approve") await approvePost(kind, id, user.id);
    else await sendBackPost(kind, id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't save." }, { status: 400 });
  }
}
