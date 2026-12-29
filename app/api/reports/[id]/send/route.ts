import { NextResponse } from "next/server";
import { deliverReport } from "@/lib/reports/deliver";
import { canView, getReport, isUuid, requireReportsUser, withPending } from "@/lib/reports/store";

export const runtime = "nodejs";
export const maxDuration = 120;

/**
 * POST /api/reports/<id>/send — email the caller a copy right now (the same
 * email the schedule sends), run under the caller's own role. Only ever to the
 * caller; the schedule decides everyone else.
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireReportsUser(request);
  if ("res" in auth) return auth.res;
  const { id } = await ctx.params;
  if (!isUuid(id)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const stored = await getReport(id);
  // Its audience decides who can open it; editors see their unpublished changes.
  if (!stored || !canView(stored, auth.user)) return NextResponse.json({ error: "Report not found" }, { status: 404 });
  const report = withPending(stored, auth.user);
  if (!auth.user.email) return NextResponse.json({ error: "Your account has no email address." }, { status: 400 });
  try {
    const body = (await request.json().catch(() => ({}))) as { period?: unknown };
    return NextResponse.json(await deliverReport(report, { to: [auth.user.email], role: auth.user.role, viewerId: auth.user.id, period: body.period }));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't send the report." }, { status: 500 });
  }
}
