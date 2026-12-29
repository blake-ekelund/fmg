import { NextResponse } from "next/server";
import { canView, getReport, isUuid, requireReportsUser, withPending } from "@/lib/reports/store";
import { suggestWidgets } from "@/lib/reports/suggest";

export const runtime = "nodejs";
export const maxDuration = 120;

/**
 * POST /api/reports/<id>/suggest — Sage's tile options for the tray.
 * Body (optional): { question?, period? }. With a question: different ways to
 * answer it; without: what the report is missing. Each comes back tested, with
 * its live result for the period: { title, suggestions: [{ why, widget, effective, result }] }.
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireReportsUser(request);
  if ("res" in auth) return auth.res;
  if (!process.env.ANTHROPIC_API_KEY?.trim()) return NextResponse.json({ error: "Sage isn't switched on (no AI key)." }, { status: 503 });
  const { id } = await ctx.params;
  if (!isUuid(id)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const stored = await getReport(id);
  // Its audience decides who can open it; editors see their unpublished changes.
  if (!stored || !canView(stored, auth.user)) return NextResponse.json({ error: "Report not found" }, { status: 404 });
  const report = withPending(stored, auth.user);
  const body = (await request.json().catch(() => ({}))) as { question?: unknown; period?: unknown };
  try {
    return NextResponse.json(
      await suggestWidgets(report, auth.user.role, {
        viewerId: auth.user.id,
        question: typeof body.question === "string" ? body.question : undefined,
        period: body.period,
      }),
    );
  } catch (e) {
    console.error("[reports/suggest]", e);
    return NextResponse.json({ error: "Sage couldn't come up with tiles just now. Try again in a moment." }, { status: 500 });
  }
}
