import { NextResponse } from "next/server";
import { runReportForPeriod } from "@/lib/reports/run";
import { canEdit, canView, deleteReport, getReport, isUuid, requireReportsUser, teamMembers, updateReport, withPending } from "@/lib/reports/store";
import { pinnedWidgetIds } from "@/lib/reports/pins";

export const runtime = "nodejs";
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

/**
 * GET    /api/reports/<id>[?period=<json>] — the report + every widget's data for
 *                            the period (the viewer's pick, else the report's default),
 *                            run under the VIEWER's role (widgets they can't see come back as errors).
 * PATCH  /api/reports/<id> — { title?, description?, widgets?, period?, schedule? (null clears), schedule_enabled?, is_draft? (false = save a preview),
 *                            publish? (publish a draft, or a published report's pending changes), discard_pending?, audience?, audience_roles? }
 *                            Content edits to a published report are held as pending until published.
 * DELETE /api/reports/<id>
 * Editing is the creator's or an owner/admin's.
 */
export async function GET(request: Request, ctx: Ctx) {
  const auth = await requireReportsUser(request);
  if ("res" in auth) return auth.res;
  const { id } = await ctx.params;
  if (!isUuid(id)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  try {
    const stored = await getReport(id);
    // A draft is its creator's; once published, its audience decides. Editors see their unpublished changes.
    if (!stored || !canView(stored, auth.user)) return NextResponse.json({ error: "Report not found" }, { status: 404 });
    const report = withPending(stored, auth.user);
    const picked = new URL(request.url).searchParams.get("period");
    const [run, team, pinned] = await Promise.all([
      runReportForPeriod(report.widgets, picked ? JSON.parse(picked) : report.period, auth.user.role, undefined, auth.user.id),
      teamMembers(),
      pinnedWidgetIds(auth.user.id, report.id),
    ]);
    return NextResponse.json({
      report,
      results: run.results,
      effective: run.widgets,
      period: run.period,
      periodNote: run.note,
      canEdit: canEdit(report, auth.user),
      team,
      myEmail: auth.user.email,
      pinned,
      ranAt: new Date().toISOString(),
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't load the report." }, { status: 500 });
  }
}

export async function PATCH(request: Request, ctx: Ctx) {
  const auth = await requireReportsUser(request);
  if ("res" in auth) return auth.res;
  const { id } = await ctx.params;
  if (!isUuid(id)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const report = await getReport(id);
  if (!report) return NextResponse.json({ error: "Report not found" }, { status: 404 });
  if (!canEdit(report, auth.user)) return NextResponse.json({ error: "Only the report's creator or an admin can change it." }, { status: 403 });
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    return NextResponse.json({ report: withPending(await updateReport(report, body), auth.user) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't save the report." }, { status: 400 });
  }
}

export async function DELETE(request: Request, ctx: Ctx) {
  const auth = await requireReportsUser(request);
  if ("res" in auth) return auth.res;
  const { id } = await ctx.params;
  if (!isUuid(id)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const report = await getReport(id);
  if (!report) return NextResponse.json({ ok: true });
  if (!canEdit(report, auth.user)) return NextResponse.json({ error: "Only the report's creator or an admin can delete it." }, { status: 403 });
  await deleteReport(id);
  return NextResponse.json({ ok: true });
}
