import { NextResponse } from "next/server";
import { parseGroupKey } from "@/lib/reports/dates";
import { runReportForPeriod } from "@/lib/reports/run";
import { formatOf, metricKeys } from "@/lib/reports/shape";
import { canView, getReport, isUuid, requireReportsUser, withPending } from "@/lib/reports/store";

export const runtime = "nodejs";
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/reports/<id>/headline — what a report's card shows on the Reports
 * page: its first KPI (value, comparison, format) and a small trend from its
 * first chart over time. Only those two widgets are run, for the report's own
 * default period and under the VIEWER's role, so a card costs a fraction of
 * opening the report and never shows data the viewer's role can't open.
 */
export async function GET(request: Request, ctx: Ctx) {
  const auth = await requireReportsUser(request);
  if ("res" in auth) return auth.res;
  const { id } = await ctx.params;
  if (!isUuid(id)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  try {
    const stored = await getReport(id);
    const report = stored && canView(stored, auth.user) ? withPending(stored, auth.user) : null;
    if (!report) {
      return NextResponse.json({ error: "Report not found" }, { status: 404 });
    }
    const kpi = report.widgets.find((w) => w.type === "kpi") ?? null;
    const trend = report.widgets.find((w) => w.type === "chart" && !!parseGroupKey(w.query.group_by?.[0] ?? "").bucket) ?? null;
    const picked = [kpi, trend].filter((w): w is NonNullable<typeof w> => !!w);
    if (!picked.length) return NextResponse.json({ kpi: null, spark: [], periodLabel: null });

    const run = await runReportForPeriod(picked, report.period, auth.user.role, undefined, auth.user.id);
    const resultOf = (w: (typeof picked)[number] | null) => (w ? run.results[picked.indexOf(w)] : undefined);

    const k = resultOf(kpi);
    const t = resultOf(trend);
    // One number per period on the x axis: the first metric, summed across any series.
    let spark: number[] = [];
    if (trend && t?.ok) {
      const ran = run.widgets[picked.indexOf(trend)];
      const xKey = ran.query.group_by?.[0] ?? "";
      const metric = metricKeys(ran)[0];
      const byX = new Map<string, number>();
      for (const row of t.rows) {
        const x = String(row[xKey] ?? "");
        byX.set(x, (byX.get(x) ?? 0) + (Number(row[metric]) || 0));
      }
      spark = [...byX.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([, v]) => v);
    }

    return NextResponse.json({
      kpi:
        kpi && k?.ok
          ? {
              title: kpi.title,
              value: k.value ?? null,
              compare: k.compare ?? null,
              format: formatOf(kpi),
              compareLabel: run.period.compareLabel,
            }
          : null,
      spark,
      periodLabel: run.period.label,
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't load the headline." }, { status: 500 });
  }
}
