import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { supabaseServer } from "@/lib/supabaseServer";

export const runtime = "nodejs";

/**
 * GET /api/help/usage?days=30 — the Sage usage log for the Sage Usage page.
 *
 * One row per question asked of Sage (table sage_usage_events). Owners and
 * admins only: it shows what everyone on the team typed.
 *
 * GET /api/help/usage?chat=<row id> — the whole chat that question was part
 * of, oldest first, with Sage's answers (kept since migration 20261204070000;
 * older rows have none, and a row with no chat key comes back on its own).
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

  const chatOf = new URL(request.url).searchParams.get("chat");
  if (chatOf) return chat(chatOf);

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

async function chat(rowId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(rowId)) return NextResponse.json({ error: "Unknown question." }, { status: 400 });
  const { data: row, error } = await supabaseServer
    .from("sage_usage_events")
    .select("id, user_id, chat_id")
    .eq("id", rowId)
    .maybeSingle();
  // Columns not there yet: the page says answers aren't being kept.
  if (error) return NextResponse.json({ ready: false, turns: [] });
  if (!row) return NextResponse.json({ error: "That question is no longer in the log." }, { status: 404 });

  const r = row as { id: string; user_id: string | null; chat_id: string | null };
  let q = supabaseServer.from("sage_usage_events").select(COLUMNS + ", answer");
  // A chat is one person's: the key alone never pulls in someone else's rows.
  if (r.chat_id && r.user_id) q = q.eq("chat_id", r.chat_id).eq("user_id", r.user_id);
  else q = q.eq("id", r.id);
  const { data, error: e2 } = await q.order("created_at", { ascending: true }).order("id", { ascending: true }).limit(200);
  if (e2) return NextResponse.json({ error: e2.message }, { status: 500 });
  return NextResponse.json({ ready: true, turns: data ?? [] });
}
