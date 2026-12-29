import type { UserRole } from "@/components/UserContext";
import { supabaseServer } from "@/lib/supabaseServer";
import { runReportForPeriod } from "./run";
import { canView, getReport, type Viewer } from "./store";
import type { Widget, WidgetResult } from "./types";

/* Report tiles a person pinned to their own dashboard (report_pins,
   migration 20261202030000). A pin shows the tile from the PUBLISHED report,
   for the report's saved period, run under the viewer's role — the same
   numbers anyone opening the report sees. Pins to tiles that were removed, or
   to reports the person can no longer open, are skipped. */

export const MAX_PINS = 8;

export type PinnedTile = {
  pin_id: string;
  report_id: string;
  report_title: string;
  period_label: string;
  widget: Widget;
  result: WidgetResult;
};

const PINS_MIGRATION = "Pinning needs a database update (migration 20261202030000). Ask Blake to push it.";
const noPinsTable = (e: { message?: string; code?: string } | null) => !!e && (e.code === "42P01" || /report_pins/.test(e.message ?? ""));

type PinRow = { id: string; report_id: string; widget_id: string; position: number };

/** The widget ids this person pinned from one report (empty before the migration). */
export async function pinnedWidgetIds(userId: string, reportId: string): Promise<string[]> {
  const { data, error } = await supabaseServer.from("report_pins").select("widget_id").eq("user_id", userId).eq("report_id", reportId);
  if (error) return [];
  return ((data ?? []) as { widget_id: string }[]).map((r) => r.widget_id);
}

export async function pinTile(viewer: Viewer, reportId: string, widgetId: string): Promise<void> {
  const report = await getReport(reportId);
  if (!report || !canView(report, viewer)) throw new Error("Report not found.");
  if (report.is_draft) throw new Error("Publish the report first — then its tiles can go on your dashboard.");
  if (!report.widgets.some((w) => w.id === widgetId)) throw new Error("That tile isn't on the published report yet. Publish your changes first.");
  const { data: existing, error: countError } = await supabaseServer.from("report_pins").select("id, position").eq("user_id", viewer.id);
  if (countError) throw new Error(noPinsTable(countError) ? PINS_MIGRATION : countError.message);
  const rows = (existing ?? []) as { id: string; position: number }[];
  if (rows.length >= MAX_PINS) throw new Error(`Your dashboard holds up to ${MAX_PINS} pinned tiles. Unpin one first.`);
  const position = rows.reduce((m, r) => Math.max(m, r.position), -1) + 1;
  const { error } = await supabaseServer
    .from("report_pins")
    .upsert({ user_id: viewer.id, report_id: reportId, widget_id: widgetId, position }, { onConflict: "user_id,report_id,widget_id", ignoreDuplicates: true });
  if (error) throw new Error(noPinsTable(error) ? PINS_MIGRATION : error.message);
}

export async function unpinTile(userId: string, reportId: string, widgetId: string): Promise<void> {
  const { error } = await supabaseServer.from("report_pins").delete().eq("user_id", userId).eq("report_id", reportId).eq("widget_id", widgetId);
  if (error && !noPinsTable(error)) throw new Error(error.message);
}

/** This person's pinned tiles, run live, in pin order. */
export async function pinnedTiles(viewer: Viewer & { role: UserRole }): Promise<{ ready: boolean; tiles: PinnedTile[] }> {
  const { data, error } = await supabaseServer
    .from("report_pins")
    .select("id, report_id, widget_id, position")
    .eq("user_id", viewer.id)
    .order("position", { ascending: true })
    .limit(MAX_PINS);
  if (error) {
    if (noPinsTable(error)) return { ready: false, tiles: [] };
    throw new Error(error.message);
  }
  const pins = (data ?? []) as PinRow[];
  if (!pins.length) return { ready: true, tiles: [] };

  // One run per report: its pinned tiles, for its saved period.
  const byReport = new Map<string, PinRow[]>();
  for (const p of pins) byReport.set(p.report_id, [...(byReport.get(p.report_id) ?? []), p]);
  const out = new Map<string, PinnedTile>();
  await Promise.all(
    [...byReport.entries()].map(async ([reportId, rows]) => {
      const report = await getReport(reportId);
      if (!report || report.is_draft || !canView(report, viewer)) return;
      const widgets = rows.map((r) => report.widgets.find((w) => w.id === r.widget_id)).filter((w): w is Widget => !!w);
      if (!widgets.length) return;
      const run = await runReportForPeriod(widgets, report.period ?? null, viewer.role, undefined, viewer.id);
      rows.forEach((r) => {
        const i = widgets.findIndex((w) => w.id === r.widget_id);
        if (i < 0) return;
        out.set(r.id, {
          pin_id: r.id,
          report_id: reportId,
          report_title: report.title,
          period_label: run.period.label,
          widget: run.widgets[i],
          result: run.results[i],
        });
      });
    }),
  );
  return { ready: true, tiles: pins.map((p) => out.get(p.id)).filter((t): t is PinnedTile => !!t) };
}
