import { NextResponse } from "next/server";
import { pinTile, pinnedTiles, unpinTile } from "@/lib/reports/pins";
import { isUuid, requireReportsUser } from "@/lib/reports/store";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Report tiles pinned to the caller's own dashboard.
 *   GET                         → { ready, tiles: [{ pin_id, report_id, report_title, period_label, widget, result }] }
 *   POST   { report_id, widget_id } → pin (published reports only, up to 8)
 *   DELETE { report_id, widget_id } → unpin
 */
export async function GET(request: Request) {
  const auth = await requireReportsUser(request);
  if ("res" in auth) return auth.res;
  try {
    return NextResponse.json(await pinnedTiles(auth.user));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't load your pinned tiles." }, { status: 500 });
  }
}

async function readBody(request: Request): Promise<{ report_id: string; widget_id: string } | null> {
  const b = (await request.json().catch(() => ({}))) as { report_id?: unknown; widget_id?: unknown };
  const report_id = typeof b.report_id === "string" ? b.report_id : "";
  const widget_id = typeof b.widget_id === "string" ? b.widget_id.slice(0, 40) : "";
  return isUuid(report_id) && widget_id ? { report_id, widget_id } : null;
}

export async function POST(request: Request) {
  const auth = await requireReportsUser(request);
  if ("res" in auth) return auth.res;
  const body = await readBody(request);
  if (!body) return NextResponse.json({ error: "Pick a tile to pin." }, { status: 400 });
  try {
    await pinTile(auth.user, body.report_id, body.widget_id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't pin that tile." }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  const auth = await requireReportsUser(request);
  if ("res" in auth) return auth.res;
  const body = await readBody(request);
  if (!body) return NextResponse.json({ error: "Pick a tile to unpin." }, { status: 400 });
  try {
    await unpinTile(auth.user.id, body.report_id, body.widget_id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't unpin that tile." }, { status: 400 });
  }
}
