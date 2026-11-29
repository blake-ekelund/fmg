import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { clearReview, requestReview, type ApprovalKind } from "@/lib/approvals";

export const runtime = "nodejs";

/**
 * POST /api/approvals { kind: "blog" | "social", id, action: "request" | "clear" }
 *
 *   request  the writer sends a draft for approval
 *   clear    withdrawn, sent back, or just approved (the approver schedules
 *            the post through its own endpoint first, then clears the flag)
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
  const action = body?.action === "request" || body?.action === "clear" ? body.action : null;
  if (!kind || !id || !action) {
    return NextResponse.json(
      { error: "expected { kind: blog | social, id, action: request | clear }" },
      { status: 400 },
    );
  }

  try {
    if (action === "request") await requestReview(kind, id, user.id);
    else await clearReview(kind, id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't save." }, { status: 400 });
  }
}
