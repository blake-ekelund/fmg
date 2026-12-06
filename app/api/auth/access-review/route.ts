import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { supabaseServer } from "@/lib/supabaseServer";
import { ReviewRefused, accessRoster, listAccessReviews, signOffAccessReview, statusFrom, type Decision } from "@/lib/accessReview";

export const runtime = "nodejs";

/**
 * The quarterly access review (lib/accessReview.ts). Owners only.
 *
 * GET  /api/auth/access-review            { status, people, reviews }: when it is due, everyone with access now, past reviews
 * GET  /api/auth/access-review?status     { status } only (cheap: for the Team page's strip)
 * POST /api/auth/access-review { decisions: { [userId]: "keep" | "remove" }, notes? }   sign the review off
 */
async function owner(request: Request) {
  const me = await requireInternalUser(request);
  return me?.access === "owner" ? me : null;
}

const REFUSED = "Only an owner can review who has access.";

export async function GET(request: Request) {
  if (!(await owner(request))) return NextResponse.json({ error: REFUSED }, { status: 403 });
  try {
    const statusOnly = new URL(request.url).searchParams.has("status");
    const { ready, reviews } = await listAccessReviews(statusOnly ? 1 : 40);
    const status = statusFrom(reviews[0] ?? null, ready);
    if (statusOnly) return NextResponse.json({ status });
    return NextResponse.json({ status, people: await accessRoster(), reviews });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "The access review couldn't be loaded. Try again." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const me = await owner(request);
  if (!me) return NextResponse.json({ error: REFUSED }, { status: 403 });
  const body = (await request.json().catch(() => null)) as { decisions?: unknown; notes?: unknown } | null;
  const raw = body?.decisions && typeof body.decisions === "object" ? (body.decisions as Record<string, unknown>) : null;
  if (!raw) return NextResponse.json({ error: "Choose Keep or Remove for everyone, then sign off." }, { status: 400 });
  const decisions: Record<string, Decision> = {};
  for (const [id, d] of Object.entries(raw)) if (d === "keep" || d === "remove") decisions[id] = d;

  try {
    const { data: profile } = await supabaseServer.from("profiles").select("*").eq("id", me.id).maybeSingle();
    const p = (profile ?? {}) as { first_name?: string | null; last_name?: string | null };
    const name = [p.first_name, p.last_name].filter(Boolean).join(" ").trim() || me.email || "An owner";
    const result = await signOffAccessReview({
      reviewer: { id: me.id, name },
      decisions,
      notes: typeof body?.notes === "string" ? body.notes.slice(0, 2000) : null,
    });
    return NextResponse.json({ ...result, status: statusFrom(result.record, true) });
  } catch (e) {
    if (e instanceof ReviewRefused) return NextResponse.json({ error: e.message }, { status: 400 });
    return NextResponse.json({ error: e instanceof Error ? e.message : "The review wasn't saved. Try again." }, { status: 500 });
  }
}
