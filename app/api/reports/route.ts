import { NextResponse } from "next/server";
import { canEdit, createReport, listReports, requireReportsUser, teamMembers } from "@/lib/reports/store";

export const runtime = "nodejs";

/**
 * GET  /api/reports — every saved custom report (shared across staff).
 * POST /api/reports — create one. Body: { title, description?, widgets, period?, schedule?, schedule_enabled?, draft? }
 *                      draft: true opens it as an unsaved preview only its creator sees (starters use this).
 */
export async function GET(request: Request) {
  const auth = await requireReportsUser(request);
  if ("res" in auth) return auth.res;
  const [{ ready, items }, team] = await Promise.all([listReports(auth.user.id), teamMembers()]);
  return NextResponse.json({
    ready,
    items: items.map((r) => ({ ...r, canEdit: canEdit(r, auth.user) })),
    team,
    myEmail: auth.user.email,
  });
}

export async function POST(request: Request) {
  const auth = await requireReportsUser(request);
  if ("res" in auth) return auth.res;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    const report = await createReport(auth.user.id, body);
    return NextResponse.json({ report });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't save the report." }, { status: 400 });
  }
}
