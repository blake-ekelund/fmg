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
  const body = (await request.json().catch(() => ({}))) as { from?: unknown; values?: Record<string, unknown>; copyPhotos?: unknown };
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
