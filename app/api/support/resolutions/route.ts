import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { supabaseServer } from "@/lib/supabaseServer";
import {
  approveResolution,
  canDecideResolutions,
  declineResolution,
  listPendingResolutions,
} from "@/lib/supportResolutions";

export const runtime = "nodejs";

/**
 * Chat resolutions (lib/supportResolutions.ts).
 *
 * GET  /api/support/resolutions            requests waiting on the owner
 * POST /api/support/resolutions { id, action: "approve" | "decline", note? }
 *      approve  carries it out now: issues the credit code, creates the
 *               replacement order, or sends the Stripe refund (owner only)
 *      decline  issues nothing and hands the thread to a person (owner only)
 */

export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  try {
    const { ready, resolutions } = await listPendingResolutions(null);
    return NextResponse.json({ ready, resolutions, canDecide: await canDecideResolutions(user.id) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't load." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { id?: string; action?: string; note?: string } | null;
  const id = typeof body?.id === "string" && /^[0-9a-f-]{36}$/i.test(body.id) ? body.id : null;
  const action = body?.action === "approve" || body?.action === "decline" ? body.action : null;
  if (!id || !action) {
    return NextResponse.json({ error: "This page is out of date. Refresh it and try again." }, { status: 400 });
  }

  if (!(await canDecideResolutions(user.id))) {
    return NextResponse.json({ error: "Only an owner can approve or decline these." }, { status: 403 });
  }

  const { data: profile } = await supabaseServer
    .from("profiles")
    .select("first_name, email")
    .eq("id", user.id)
    .maybeSingle();
  const name =
    (profile?.first_name as string | null)?.trim() || (profile?.email as string | null)?.split("@")[0] || "The owner";

  try {
    if (action === "approve") {
      const { message } = await approveResolution(id, { id: user.id, name });
      return NextResponse.json({ ok: true, message });
    }
    await declineResolution(id, { id: user.id, name }, String(body?.note ?? "").trim());
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't save." }, { status: 400 });
  }
}
