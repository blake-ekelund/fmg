import { NextResponse } from "next/server";
import { requireCatalogEditor } from "@/lib/email/server-auth";
import { cleanValue } from "@/lib/imports/engine";
import { NEW_PRODUCT_FIELDS, copiedValues, newProductRefiner, partKey } from "@/lib/imports/newProductRules";
import { createProduct, loadProducts } from "@/lib/imports/newProducts";

export const runtime = "nodejs";

/**
 * The Duplicate button on a product page.
 *
 *  GET  ?part=…                          the values a copy starts from (no UPC)
 *  POST { from, values, copyPhotos }     make the product, unpublished
 *  POST { pairs: [{ from, part, upc }], copyPhotos }   copy many as they are (the Products list);
 *                                        each is its own success or failure
 *
 * The form shows every value, so what it sends is the whole product: a field
 * the person cleared stays empty. Same rules as Sage's imports.
 */
export async function GET(request: Request) {
  const { denied } = await requireCatalogEditor(request);
  if (denied) return denied;
  const part = new URL(request.url).searchParams.get("part") ?? "";
  try {
    const source = (await loadProducts()).find((r) => partKey(r.id) === partKey(part));
    if (!source) return NextResponse.json({ error: `There is no product ${part}.` }, { status: 404 });
    return NextResponse.json({ from: source.id, values: copiedValues(source.values) });
  } catch (e) {
    console.error("[products/duplicate]", e);
    return NextResponse.json({ error: "The product couldn't be read. Please try again." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const { denied } = await requireCatalogEditor(request);
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) as { from?: unknown; values?: Record<string, unknown>; copyPhotos?: unknown; pairs?: unknown };
  if (Array.isArray(body.pairs)) return copyMany(body.pairs, body.copyPhotos === true);
  const from = typeof body.from === "string" ? body.from.trim() : "";
  const given: Record<string, string> = {};
  for (const f of NEW_PRODUCT_FIELDS) {
    const raw = body.values?.[f.key];
    if (f.control || typeof raw !== "string" || !raw.trim()) continue;
    const cleaned = cleanValue(raw, f);
    if ("skip" in cleaned) return NextResponse.json({ error: cleaned.skip.replace(/, so it was left alone\.$/, ".") }, { status: 400 });
    if (cleaned.value) given[f.key] = cleaned.value;
  }
  try {
    const existing = await loadProducts();
    if (existing.some((r) => partKey(r.id) === partKey(given.part ?? ""))) {
      return NextResponse.json({ error: `${given.part} already exists. Pick a different part number.` }, { status: 409 });
    }
    const checked = newProductRefiner(existing)(given, null);
    if (checked.refuse !== undefined) return NextResponse.json({ error: checked.refuse }, { status: 400 });
    const source = existing.find((r) => partKey(r.id) === partKey(from));
    const part = await createProduct({ ...checked.values, ...(body.copyPhotos === true && source ? { copy_from: source.id, copy_photos: "yes" } : {}) });
    return NextResponse.json({ part });
  } catch (e) {
    return NextResponse.json({ error: `The product wasn't created: ${e instanceof Error ? e.message : "please try again"}.` }, { status: 500 });
  }
}

const MAX_PAIRS = 100;

async function copyMany(pairs: unknown[], copyPhotos: boolean) {
  if (!pairs.length || pairs.length > MAX_PAIRS) return NextResponse.json({ error: `Copy between 1 and ${MAX_PAIRS} products at a time.` }, { status: 400 });
  const text = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 80) : "");
  try {
    const existing = await loadProducts();
    const byPart = new Map(existing.map((r) => [partKey(r.id), r]));
    // One refiner for the whole run, so two rows can't take the same number or UPC.
    const check = newProductRefiner(existing);
    const results: { from: string; part: string; ok: boolean; error?: string }[] = [];
    for (const raw of pairs) {
      const p = (raw ?? {}) as Record<string, unknown>;
      const from = text(p.from);
      const part = text(p.part);
      const upc = text(p.upc);
      const done = (error?: string) => results.push({ from, part, ok: !error, ...(error ? { error } : {}) });
      const source = byPart.get(partKey(from));
      if (!source) done(`There is no product ${from}.`);
      else if (!part) done("Type a new SKU.");
      else if (byPart.has(partKey(part))) done(`${part} already exists. Pick a different SKU.`);
      else {
        const checked = check({ ...copiedValues(source.values), part, ...(upc ? { barcode: upc } : {}) }, null);
        if (checked.refuse !== undefined) done(checked.refuse);
        else {
          try {
            await createProduct({ ...checked.values, ...(copyPhotos ? { copy_from: source.id, copy_photos: "yes" } : {}) });
            done();
          } catch (e) {
            done(e instanceof Error ? e.message : "It wasn't created. Please try again.");
          }
        }
      }
    }
    return NextResponse.json({ results });
  } catch (e) {
    console.error("[products/duplicate]", e);
    return NextResponse.json({ error: "The products couldn't be read, so nothing was copied. Please try again." }, { status: 500 });
  }
}
