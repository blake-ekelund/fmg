import { NextResponse } from "next/server";
import { runQuery } from "@/lib/assistant/dataCatalog";
import { requireReportsUser } from "@/lib/reports/store";

export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * GET /api/reports/values?dataset=…&column=… — the most common values of one
 * column (up to 100, most rows first), for the tile editor's filter picker.
 * Runs through the catalog under the caller's role, like every report query.
 */
export async function GET(request: Request) {
  const auth = await requireReportsUser(request);
  if ("res" in auth) return auth.res;
  const url = new URL(request.url);
  const dataset = url.searchParams.get("dataset") ?? "";
  const column = url.searchParams.get("column") ?? "";
  if (!dataset || !column) return NextResponse.json({ error: "Pick a dataset and a column." }, { status: 400 });
  try {
    const r = await runQuery(
      { dataset, group_by: [column], metrics: [{ fn: "count" }], limit: 100 },
      auth.user.role,
      { maxRows: 100, scanLimit: 50_000, viewerId: auth.user.id },
    );
    const values = r.rows
      .filter((row) => row[column] !== null && row[column] !== "")
      .map((row) => ({ value: row[column] as string | number | boolean, count: Number(row.count) || 0 }));
    return NextResponse.json({ values });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't load the values." }, { status: 400 });
  }
}
