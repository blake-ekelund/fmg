import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { supabaseServer } from "@/lib/supabaseServer";

export const runtime = "nodejs";

const STATUSES = new Set(["new", "reviewed", "actioned", "archived"]);

/**
 * PATCH /api/storefront-feedback/:id — triage an entry from the portal.
 *
 * Only the two fields staff actually change: `status` (new → reviewed →
 * actioned → archived) and `internal_note`. The shopper's own words are never
 * editable here — feedback we quietly rewrote wouldn't be feedback.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { id } = await params;
  const body = (await request.json().catch(() => ({}))) as {
    status?: string;
    internal_note?: string | null;
  };

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (body.status !== undefined) {
    if (!STATUSES.has(body.status)) {
      return NextResponse.json({ error: "unknown status" }, { status: 400 });
    }
    patch.status = body.status;
  }
  if (body.internal_note !== undefined) {
    const note = String(body.internal_note ?? "").trim();
    patch.internal_note = note ? note.slice(0, 2000) : null;
  }
  if (Object.keys(patch).length === 1) {
    return NextResponse.json({ error: "nothing to update" }, { status: 400 });
  }

  const { data, error } = await supabaseServer
    .from("storefront_feedback")
    .update(patch)
    .eq("id", id)
    .select("*")
    .maybeSingle();

  if (error) {
    // 23514 = check violation: the table still has the older design's status
    // rule (see migration 20261129010000_storefront_feedback_status.sql).
    if (error.code === "23514") {
      return NextResponse.json(
        {
          error:
            "That status can't be saved yet — the database still has an older rule for feedback statuses. Ask Blake to apply the feedback status update.",
        },
        { status: 409 }
      );
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!data) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ feedback: data });
}

/**
 * DELETE /api/storefront-feedback/:id — remove an entry for good (spam, a
 * test submission, a shopper who asked for their words to be taken down).
 *
 * Only the feedback row goes. The reward code it earned lives in
 * storefront_discount_codes and keeps working, and a code that was already
 * spent stays on its order. One side effect worth knowing: the row is also
 * what holds "one reward per email per store", so that shopper could leave
 * feedback — and earn a code — again.
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { id } = await params;
  const { data, error } = await supabaseServer
    .from("storefront_feedback")
    .delete()
    .eq("id", id)
    .select("id")
    .maybeSingle();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
