import { NextResponse } from "next/server";
import { requireCatalogEditor, requireInternalUser } from "@/lib/email/server-auth";
import { supabaseServer } from "@/lib/supabaseServer";
import { SETS_MIGRATION_HINT, slugify, type BundleBrand } from "@/lib/bundles";
import { isComplete, scentChoices, scentDraft, scentLabels, setTypes, withDraft } from "@/lib/bundleSets";
import { BRANDS, COLS, clean, isId, loadProducts, loadSets, momentsFor, shape, shapeSet, text } from "@/lib/bundlesServer";

export const runtime = "nodejs";

/**
 * Sets of bundles (lib/bundleSets.ts).
 *
 * POST  { brand, name, short_name, types, quantities, scents, percent_off }  a set, and a draft for each scent
 * POST  { set_id, scents }                                                   more scents of one
 * PATCH { id, name }                                                         rename
 * DELETE ?id=…                                                               an empty one
 */

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function POST(request: Request) {
  const { profile: user, denied } = await requireCatalogEditor(request);
  if (denied) return denied;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return bad("Nothing to save.");
  const scents = (Array.isArray(body.scents) ? body.scents : []).filter((s): s is string => typeof s === "string").slice(0, 30);
  if (!scents.length) return bad("Choose at least one scent.");

  const products = await loadProducts();
  const sets = await loadSets();
  if (sets === null) return bad(SETS_MIGRATION_HINT, 503);

  let set = isId(body.set_id) ? sets.find((s) => s.id === body.set_id) : undefined;
  let types: string[] = [];
  let quantities: number[] = [];
  let names: string[] | undefined;
  let model: ReturnType<typeof shape> | undefined;
  let last = 0;

  if (set) {
    const { data } = await supabaseServer.from("storefront_bundles").select(COLS).eq("set_id", set.id).order("sort_order");
    const members = ((data ?? []) as Record<string, unknown>[]).map(shape).map(withDraft);
    model = members[0];
    last = Math.max(0, ...members.map((b) => b.sort_order + 1));
    if (!model) return bad("This set has no scent to copy the products from. Delete it and make it again.");
    ({ types, quantities, names } = setTypes(model, products));
  } else {
    const brand = body.brand as BundleBrand;
    if (!BRANDS.includes(brand)) return bad("Choose which store the set is for.");
    const name = text(body.name, 120);
    const short = text(body.short_name, 80) || name;
    if (!name) return bad("Give the set a name.");
    types = (Array.isArray(body.types) ? body.types : []).filter((t): t is string => typeof t === "string" && !!t.trim()).slice(0, 12);
    quantities = types.map((_, i) => Math.max(1, Math.min(24, Math.floor(Number((body.quantities as unknown[] | undefined)?.[i]) || 1))));
    if (!types.length) return bad("Choose the products in the set.");
    const pct = clean({ percent_off: body.percent_off }, true);
    if ("error" in pct) return bad(pct.error);
    const { data, error } = await supabaseServer
      .from("storefront_bundle_sets")
      .insert({
        brand,
        name,
        short_name: short,
        slug: slugify(short),
        shared: { percent_off: pct.fields.percent_off ?? null, is_gift: true, remind: false, same_scent: false, sell_short: false, coming_label: null },
        sort_order: Math.max(0, ...sets.map((s) => s.sort_order)) + 10,
      })
      .select("*")
      .single();
    if (error) return bad(error.code === "23505" ? "Another set already has that name." : error.message, 409);
    set = shapeSet(data as Record<string, unknown>);
  }

  const here = products.filter((p) => p.brand === set!.brand);
  const { data: every } = await supabaseServer.from("storefront_bundles").select(COLS).eq("brand", set.brand);
  const labels = scentLabels(((every ?? []) as Record<string, unknown>[]).map(shape), here);
  const chosen = scentChoices(types, here, labels).filter((c) => scents.includes(c.fragrance));
  const partial = chosen.find((c) => !isComplete(c));
  const order = last || set.sort_order;
  const made: string[] = [];
  let failed: string | null = !chosen.length
    ? "None of those scents come in these products now. Refresh the page and choose again."
    : partial
      ? `${partial.label} doesn't come in every product of the set.`
      : null;
  for (const [i, c] of chosen.entries()) {
    if (failed) break;
    const draft = scentDraft(set, c, quantities, names);
    const cleaned = clean({ ...draft, set_id: set.id }, false);
    if ("error" in cleaned) failed = cleaned.error;
    else {
      const { error } = await supabaseServer.from("storefront_bundles").insert({
        ...cleaned.fields,
        sort_order: order + i,
        ...(model?.moments.length ? { moments: momentsFor(model, draft.slots) } : {}),
      });
      if (error) failed = error.code === "23505" ? `There is already a bundle for ${c.label}.` : error.message;
      else made.push(c.label);
    }
  }
  // Nothing made for a new set: don't leave it behind, empty.
  if (failed && !made.length && !isId(body.set_id)) {
    await supabaseServer.from("storefront_bundle_sets").delete().eq("id", set.id);
  }
  if (failed) return bad(made.length ? `Made ${made.join(", ")}. Then: ${failed}` : failed, 409);
  return NextResponse.json({ set, made });
}

export async function PATCH(request: Request) {
  const { profile: user, denied } = await requireCatalogEditor(request);
  if (denied) return denied;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const name = text(body?.name, 120);
  if (!isId(body?.id) || !name) return bad("Give the set a name.");
  const { error } = await supabaseServer
    .from("storefront_bundle_sets")
    .update({ name, updated_at: new Date().toISOString() })
    .eq("id", body.id);
  if (error) return bad(error.message, 500);
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const { profile: user, denied } = await requireCatalogEditor(request);
  if (denied) return denied;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!isId(id)) return bad("Unknown set.");
  const { count } = await supabaseServer.from("storefront_bundles").select("id", { count: "exact", head: true }).eq("set_id", id);
  if (count) return bad("This set still has bundles in it.");
  const { error } = await supabaseServer.from("storefront_bundle_sets").delete().eq("id", id);
  if (error) return bad(error.message, 500);
  return NextResponse.json({ ok: true });
}
