import { canUseAmazonPayments } from "@/lib/amazonPaymentAccess";
import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { supabaseServer } from "@/lib/supabaseServer";
import { AREAS, tablesIn, type ActivityRow } from "@/lib/activityLabels";

export const runtime = "nodejs";

const PAGE = 500;

/**
 * GET /api/activity             what people changed in FMG, newest first
 *   ?days=7                     how far back (1 to 30)
 *   &person=<profile id>        one person (several ids, comma-separated, for
 *                               someone with more than one login)
 *   &area=Products              one part of FMG (lib/activityLabels.ts)
 *   &table=…&record=…           one record's own history
 *   &before=<id>                the next batch (older than this row)
 *
 * `total` is how many changes match in all, so the page can say "of N" and
 * number its pages. It is only counted on the first batch (no `before`).
 *
 * Owners and admins only. Reads table activity_log, which the database fills
 * itself (migration 20261204110000_activity_log.sql); `ready: false` means
 * that migration hasn't been applied yet.
 */
export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (user.access !== "owner" && user.access !== "admin") {
    return NextResponse.json({ error: "Only owners and admins can open the activity log." }, { status: 403 });
  }

  const params = new URL(request.url).searchParams;
  const days = Math.min(30, Math.max(1, Number(params.get("days")) || 7));
  const person = params.get("person") ?? "";
  const area = params.get("area") ?? "";
  const table = params.get("table") ?? "";
  const record = params.get("record") ?? "";
  const before = Number(params.get("before")) || 0;

  let q = supabaseServer
    .from("activity_log")
    .select("id, at, actor_id, actor_name, via, table_name, record_id, label, action, before, after", before > 0 ? undefined : { count: "exact" })
    .gte("at", new Date(Date.now() - days * 86_400_000).toISOString())
    .order("id", { ascending: false })
    .limit(PAGE + 1);
  // A settlement's activity snapshot can include its amounts and line items.
  if (!canUseAmazonPayments(user.id, user.access)) q = q.neq("table_name", "amazon_settlements");
  const who = person.split(",").filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 20);
  if (who.length) q = q.in("actor_id", who);
  if (table && /^[a-z0-9_]+$/.test(table)) {
    q = q.eq("table_name", table);
    if (record) q = q.eq("record_id", record);
  } else if (AREAS.includes(area)) {
    const { only, except } = tablesIn(area);
    if (only) q = q.in("table_name", only);
    if (except) q = q.not("table_name", "in", `(${except.join(",")})`);
  }
  if (before > 0) q = q.lt("id", before);

  const { data, error, count } = await q;
  if (error) {
    // The table isn't there until the migration is applied.
    if (error.code === "42P01" || error.code === "PGRST205" || /activity_log/.test(error.message)) {
      return NextResponse.json({ ready: false, rows: [], people: [], more: false, total: 0 });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  const rows = (data ?? []) as ActivityRow[];

  // Everyone who can appear in the log, for the person filter.
  const { data: team } = await supabaseServer
    .from("profiles")
    .select("id, first_name, access")
    .not("access", "is", null)
    .not("first_name", "is", null)
    .order("first_name", { ascending: true });
  const people = ((team ?? []) as { id: string; first_name: string | null }[])
    .filter((p) => p.first_name?.trim())
    .map((p) => ({ id: p.id, name: (p.first_name ?? "").trim() }));

  return NextResponse.json({ ready: true, rows: rows.slice(0, PAGE), people, more: rows.length > PAGE, total: before > 0 ? null : (count ?? null) });
}
