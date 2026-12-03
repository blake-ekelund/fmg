import { NextResponse } from "next/server";
import { requireCatalogEditor, requireInternalUser } from "@/lib/email/server-auth";
import { supabaseServer } from "@/lib/supabaseServer";
import { SETS_MIGRATION_HINT, type Bundle } from "@/lib/bundles";
import { planBulk } from "@/lib/bundleSets";
import {
  COLS,
  SHARE_ALL,
  clean,
  isId,
  liveProblem,
  loadProducts,
  loadSets,
  migrationResponse,
  publish,
  shape,
  tableMissing,
} from "@/lib/bundlesServer";

export const runtime = "nodejs";

/**
 * Bundles (lib/bundles.ts, lib/bundleSets.ts).
 *
 * GET    /api/bundles                 every bundle and set, plus the products that can go in one
 * POST   /api/bundles                 create one, as a draft
 * PATCH  /api/bundles { id, mode, … } "draft" keeps edits unpublished, "publish" puts them
 *                                     and what's waiting live, "discard" drops what's waiting
 * PATCH  /api/bundles { ids, patch }  status or percentage, for several at once
 * DELETE /api/bundles?id=…            delete
 */

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return bad("Not authenticated", 401);
  const { data, error } = await supabaseServer
    .from("storefront_bundles")
    .select(COLS)
    .order("brand")
    .order("sort_order")
    .order("name");
  if (error) return tableMissing(error.message) ? migrationResponse() : bad(error.message, 500);
  const [sets, products] = await Promise.all([loadSets(), loadProducts()]);
  return NextResponse.json({
    bundles: ((data ?? []) as Record<string, unknown>[]).map(shape),
    sets: sets ?? [],
    setsReady: sets !== null,
    setsHint: sets === null ? SETS_MIGRATION_HINT : null,
    products,
  });
}

export async function POST(request: Request) {
  const { profile: user, denied } = await requireCatalogEditor(request);
  if (denied) return denied;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return bad("Nothing to save.");
  const cleaned = clean(body, false);
  if ("error" in cleaned) return bad(cleaned.error);
  const problem = liveProblem(cleaned.fields);
  if (problem) return bad(problem);
  const { data, error } = await supabaseServer.from("storefront_bundles").insert(cleaned.fields).select(COLS).single();
  if (error) {
    if (error.code === "23505") return bad("Another bundle already uses that page address.", 409);
    return tableMissing(error.message) ? migrationResponse() : bad(error.message, 500);
  }
  return NextResponse.json({ bundle: shape(data as Record<string, unknown>) });
}

async function readBundle(id: string): Promise<Bundle | NextResponse> {
  const { data, error } = await supabaseServer.from("storefront_bundles").select(COLS).eq("id", id).maybeSingle();
  if (error) return tableMissing(error.message) ? migrationResponse() : bad(error.message, 500);
  if (!data) return bad("That bundle no longer exists.", 404);
  if (!("draft" in data)) return bad(SETS_MIGRATION_HINT, 503);
  return shape(data as Record<string, unknown>);
}

export async function PATCH(request: Request) {
  const { profile: user, denied } = await requireCatalogEditor(request);
  if (denied) return denied;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return bad("This page is out of date. Refresh it and try again.");
  if (Array.isArray(body.ids)) return bulk(body);
  if (!isId(body.id)) return bad("This page is out of date. Refresh it and try again.");

  const current = await readBundle(body.id);
  if (current instanceof NextResponse) return current;

  if (body.mode === "discard") {
    const { error } = await supabaseServer.from("storefront_bundles").update({ draft: null }).eq("id", current.id);
    if (error) return bad(error.message, 500);
  } else {
    const cleaned = clean(body, true);
    if ("error" in cleaned) return bad(cleaned.error);
    // The stored form of what's waiting, with this save on top.
    const { data: row } = await supabaseServer.from("storefront_bundles").select("draft").eq("id", current.id).maybeSingle();
    const waiting = { ...((row?.draft as Record<string, unknown> | null) ?? {}), ...cleaned.fields };
    const shareAll = [
      ...new Set([
        ...(Array.isArray(waiting[SHARE_ALL]) ? (waiting[SHARE_ALL] as string[]) : []),
        ...(Array.isArray(body[SHARE_ALL]) ? (body[SHARE_ALL] as unknown[]).filter((f): f is string => typeof f === "string") : []),
      ]),
    ];
    delete waiting[SHARE_ALL];

    if (body.mode === "publish") {
      const problem = liveProblem({ ...current, ...waiting });
      if (problem) return bad(problem);
      const failed = await publish(current, waiting, shareAll);
      if (failed) return bad(failed, 409);
    } else {
      // Going on sale, or off it, is never left waiting.
      delete waiting.status;
      const { error } = await supabaseServer
        .from("storefront_bundles")
        .update({ draft: { ...waiting, ...(shareAll.length ? { [SHARE_ALL]: shareAll } : {}) } })
        .eq("id", current.id);
      if (error) return bad(error.message, 500);
    }
  }
  const saved = await readBundle(current.id);
  return saved instanceof NextResponse ? saved : NextResponse.json({ bundle: saved });
}

/** The table's edits: status or percentage, on one row or many. Goes live at once. */
async function bulk(body: Record<string, unknown>) {
  const ids = (body.ids as unknown[]).filter(isId).slice(0, 200);
  const raw = (body.patch ?? {}) as Record<string, unknown>;
  const cleaned = clean(
    Object.fromEntries(Object.entries(raw).filter(([k]) => k === "status" || k === "percent_off")),
    true,
  );
  if ("error" in cleaned) return bad(cleaned.error);
  if (!ids.length || !Object.keys(cleaned.fields).length) return bad("Nothing to change.");

  const { data, error } = await supabaseServer.from("storefront_bundles").select(COLS);
  if (error) return tableMissing(error.message) ? migrationResponse() : bad(error.message, 500);
  const rows = (data ?? []) as Record<string, unknown>[];
  if (rows.length && !("draft" in rows[0])) return bad(SETS_MIGRATION_HINT, 503);
  const bundles = rows.map(shape);
  const plan = planBulk(ids, cleaned.fields, bundles);
  // All or nothing: one that can't go on sale stops the rest.
  for (const r of plan.rows) {
    const b = bundles.find((x) => x.id === r.id)!;
    const problem = liveProblem({ ...b, ...r.fields });
    if (problem) return bad(`${b.name}: ${problem}`);
  }
  for (const r of plan.rows) {
    const stored = rows.find((x) => x.id === r.id)!.draft as Record<string, unknown> | null;
    const rest = stored ? Object.fromEntries(Object.entries(stored).filter(([k]) => !(k in r.fields))) : null;
    const { error: e } = await supabaseServer
      .from("storefront_bundles")
      .update({ ...r.fields, draft: rest && Object.keys(rest).length ? rest : null, updated_at: new Date().toISOString() })
      .eq("id", r.id);
    if (e) return bad(`${bundles.find((x) => x.id === r.id)!.name}: ${e.message}`, 500);
  }
  for (const s of plan.sets) {
    const { data: set } = await supabaseServer.from("storefront_bundle_sets").select("shared").eq("id", s.id).maybeSingle();
    await supabaseServer
      .from("storefront_bundle_sets")
      .update({ shared: { ...((set?.shared as object) ?? {}), ...s.shared }, updated_at: new Date().toISOString() })
      .eq("id", s.id);
  }
  return NextResponse.json({ ok: true, changed: plan.rows.length });
}

export async function DELETE(request: Request) {
  const { profile: user, denied } = await requireCatalogEditor(request);
  if (denied) return denied;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!isId(id)) return bad("Unknown bundle.");
  const { error } = await supabaseServer.from("storefront_bundles").delete().eq("id", id);
  if (error) return bad(error.message, 500);
  return NextResponse.json({ ok: true });
}
