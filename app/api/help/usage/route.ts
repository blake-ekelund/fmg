import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { supabaseServer } from "@/lib/supabaseServer";

export const runtime = "nodejs";

/**
 * GET /api/help/usage?days=30 — the Sage usage log for the Sage Usage page.
 *
 * One row per question asked of Sage (table sage_usage_events). Owners and
 * admins only: it shows what everyone on the team typed. Answers are never
 * stored, so none come back here.
 */

const COLUMNS =
  "id, created_at, user_name, role, pathname, page_title, question, turn, tools_used, tool_count, tool_error_count, action_count, outcome, duration_seconds, rating";
const PAGE = 1000;
const MAX_ROWS = 5000;

export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (user.access !== "owner" && user.access !== "admin") {
    return NextResponse.json({ error: "Only an owner or admin can see how the team uses Sage." }, { status: 403 });
  }

  const asked = Number(new URL(request.url).searchParams.get("days"));
  const days = [7, 30, 90, 365].includes(asked) ? asked : 30;
  const since = new Date(Date.now() - days * 86_400_000).toISOString();

  const rows: Record<string, unknown>[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    // A stable order (time, then id) so paging can't skip or repeat rows.
    const { data, error } = await supabaseServer
      .from("sage_usage_events")
      .select(COLUMNS)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, from + PAGE - 1);
    if (error) {
      // Table not there yet: the page explains what to do instead of erroring.
      if (/sage_usage_events|schema cache|does not exist/i.test(error.message)) {
        return NextResponse.json({ ready: false, days, rows: [] });
      }
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    rows.push(...((data ?? []) as Record<string, unknown>[]));
    if (!data || data.length < PAGE) break;
  }

  return NextResponse.json({ ready: true, days, rows, truncated: rows.length >= MAX_ROWS });
}
