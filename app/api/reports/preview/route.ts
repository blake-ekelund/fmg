import { NextResponse } from "next/server";
import { normalizeWidgets, runReport, runReportForPeriod } from "@/lib/reports/run";
import { requireReportsUser } from "@/lib/reports/store";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * POST /api/reports/preview — run an unsaved widget list (a starter template
 * before it's saved, or a tile in the editor). Body: { widgets, period? }.
 * With a period the widgets run for it (dates, grain and KPI comparisons set
 * by the period, exactly as on the report); `effective` is how they ran.
 * Returns { widgets, effective, results } under the caller's role.
 */
export async function POST(request: Request) {
  const auth = await requireReportsUser(request);
  if ("res" in auth) return auth.res;
  const body = (await request.json().catch(() => ({}))) as { widgets?: unknown; period?: unknown };
  try {
    const widgets = normalizeWidgets(body.widgets ?? []);
    if (body.period) {
      const run = await runReportForPeriod(widgets, body.period, auth.user.role, undefined, auth.user.id);
      return NextResponse.json({ widgets, effective: run.widgets, results: run.results });
    }
    return NextResponse.json({ widgets, effective: widgets, results: await runReport(widgets, auth.user.role, undefined, auth.user.id) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't run the report." }, { status: 400 });
  }
}
