/**
 * Our catalog set beside the live listings on MarketTime and Faire, field by
 * field. READ-ONLY: nothing here writes to either site. It is phase 1 of
 * pushing product text, prices and images from FMG to the marketplaces — the
 * page that shows what such a push would have to change.
 *
 * FMG side: inventory_products (finished goods) + media_kit_products (copy) +
 * media_kit_assets (photo count). Our part numbers are the MarketTime item
 * numbers and the Faire SKUs, so rows join on that alone.
 *
 * How a field is judged:
 *   same        the two values agree
 *   different   both sides have a value and they disagree
 *   missing     we have a value and the site has none (or 0)
 *   info        shown for reference, not counted: names (each site has its own
 *               style), photo counts, and anything FMG holds no value for
 * Text is compared after stripping HTML, punctuation and case, so formatting
 * alone never counts as a difference.
 */

import { supabaseServer } from "@/lib/supabaseServer";
import { plainText } from "@/lib/marketplacePushRules";
import { faireInventoryConfigured, listFaireProductsRaw } from "@/lib/faireInventory";
import { listMarketTimeItemImages, listMarketTimeItems, markettimeInventoryConfigured } from "@/lib/markettimeInventory";

export type CheckState = "same" | "different" | "missing" | "info";
export type FieldKind = "text" | "money" | "number";

export type FieldCheck = {
  key: string;
  label: string;
  kind: FieldKind;
  fmg: string | number | null;
  site: string | number | null;
  state: CheckState;
  /** Why an "info" row isn't judged, when that needs saying. */
  note?: string;
};

export type SiteListing = {
  /** The listing's own title on the site. */
  title: string;
  /** Faire: Published / Unpublished / Draft. MarketTime: Available / Not available. */
  status: string;
  checks: FieldCheck[];
  /** different + missing. */
  differences: number;
  /** Faire: other listings carrying the same SKU (a refill, a second gift set). */
  alsoOn?: string[];
};

export type CompareRow = {
  sku: string;
  product: string;
  brand: string | null;
  /** False = the sites list it but FMG has no finished-good product for it. */
  inFmg: boolean;
  markettime: SiteListing | null;
  faire: SiteListing | null;
};

export type CompareResult = {
  rows: CompareRow[];
  /** Sites that could not be read. */
  errors: { site: "MarketTime" | "Faire"; error: string }[];
  loadedAt: string;
};

/* ── Text ─────────────────────────────────────────────────────────────── */

// plainText lives with the push rules so the product page can use it too.
export { plainText };

/** Letters and digits only, lower-cased: two texts that read the same match. */
const fold = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

function textCheck(key: string, label: string, fmg: unknown, site: unknown): FieldCheck {
  const a = plainText(fmg);
  const b = plainText(site);
  const state: CheckState = !a ? "info" : !b ? "missing" : fold(a) === fold(b) ? "same" : "different";
  return { key, label, kind: "text", fmg: a || null, site: b || null, state, ...(!a ? { note: "FMG has no text for this." } : {}) };
}

function infoText(key: string, label: string, fmg: unknown, site: unknown, note: string): FieldCheck {
  return { key, label, kind: "text", fmg: plainText(fmg) || null, site: plainText(site) || null, state: "info", note };
}

const numOrNull = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

function numberCheck(key: string, label: string, kind: "money" | "number", fmg: unknown, site: unknown): FieldCheck {
  const a = numOrNull(fmg);
  const b = numOrNull(site);
  let state: CheckState;
  if (a === null || a === 0) state = "info";
  else if (b === null || b === 0) state = "missing";
  else state = Math.abs(a - b) < 0.005 ? "same" : "different";
  return { key, label, kind, fmg: a, site: b, state, ...(state === "info" ? { note: "FMG has no value for this." } : {}) };
}

function codeCheck(key: string, label: string, fmg: unknown, site: unknown): FieldCheck {
  const a = String(fmg ?? "").trim();
  const b = String(site ?? "").trim();
  const digits = (s: string) => s.replace(/\D/g, "").replace(/^0+/, "");
  const state: CheckState = !a ? "info" : !b ? "missing" : digits(a) === digits(b) ? "same" : "different";
  return { key, label, kind: "text", fmg: a || null, site: b || null, state, ...(!a ? { note: "FMG has no value for this." } : {}) };
}

function photoCheck(fmgCount: number, siteCount: number | null, siteHas: boolean): FieldCheck {
  const state: CheckState = fmgCount > 0 && !siteHas ? "missing" : "info";
  return {
    key: "photos",
    label: "Photos",
    kind: "number",
    fmg: fmgCount,
    site: siteCount ?? (siteHas ? "Has a photo" : 0),
    state,
    ...(state === "info" ? { note: "Counts only. The photos themselves aren't compared yet." } : {}),
  };
}

const finish = (title: string, status: string, checks: FieldCheck[], alsoOn?: string[]): SiteListing => ({
  title,
  status,
  checks,
  differences: checks.filter((c) => c.state === "different" || c.state === "missing").length,
  ...(alsoOn?.length ? { alsoOn } : {}),
});

/* ── FMG ──────────────────────────────────────────────────────────────── */

export type Fmg = {
  part: string;
  archived: boolean;
  name: string;
  brand: string | null;
  msrp: number | null;
  wholesale: number | null;
  casePack: number | null;
  upc: string | null;
  short: string | null;
  long: string | null;
  photos: number;
  siteCopy?: Partial<Record<"markettime"|"faire",string>>;
};

export function listingDescription(f: Fmg | undefined, site:"markettime"|"faire"){
  return f?.siteCopy?.[site] ?? f?.long;
}

async function page<T>(table: string, columns: string, order: string, finishedGoodsOnly = false): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < 40_000; from += 1000) {
    const all = supabaseServer.from(table).select(columns);
    const q = finishedGoodsOnly ? all.eq("product_type", "FG") : all;
    const { data, error } = await q.order(order, { ascending: true }).range(from, from + 999);
    if (error) throw new Error(`Couldn't read ${table}: ${error.message}`);
    out.push(...((data ?? []) as T[]));
    if ((data ?? []).length < 1000) break;
  }
  return out;
}

/** FMG's finished goods with their copy, keyed by upper-cased part number. */
export async function loadFmg(): Promise<Map<string, Fmg>> {
  const [products, copy, assets, listings] = await Promise.all([
    page<{
      part: string;
      display_name: string | null;
      fragrance: string | null;
      size: string | null;
      brand: string | null;
      msrp: number | null;
      wholesale_price: number | null;
      case_pack: number | null;
      barcode: string | null;
      is_forecasted: boolean;
    }>("inventory_products", "part, display_name, fragrance, size, brand, msrp, wholesale_price, case_pack, barcode, is_forecasted", "part", true),
    page<{ part: string; short_description: string | null; long_description: string | null }>(
      "media_kit_products",
      "part, short_description, long_description",
      "part",
    ),
    page<{ part: string; storage_path: string }>("media_kit_assets", "part, storage_path", "storage_path"),
    page<{part:string;site:"markettime"|"faire";description:string|null;shopper_text:string|null}>(
      "sage_copy_listings","part,site,description,shopper_text","part"),
  ]);
  const copyBy = new Map(copy.map((c) => [c.part, c]));
  const siteCopy=new Map<string,NonNullable<Fmg["siteCopy"]>>();
  for(const l of listings){
    // An approved marketplace description is independent. A storefront-only
    // change retains the prior source until the normal catalog editor changes it.
    if(l.shopper_text!==null && l.shopper_text!==copyBy.get(l.part)?.long_description)continue;
    siteCopy.set(l.part,{...siteCopy.get(l.part),[l.site]:l.description??""});
  }
  const photos = new Map<string, number>();
  for (const a of assets) photos.set(a.part, (photos.get(a.part) ?? 0) + 1);
  const out = new Map<string, Fmg>();
  for (const p of products) {
    if (!p.part) continue;
    const base = p.display_name?.trim() || p.part;
    const has = (v: string | null) => !!v && base.toLowerCase().includes(v.toLowerCase());
    out.set(p.part.trim().toUpperCase(), {
      part: p.part.trim(),
      archived: !p.is_forecasted,
      name: [base, p.size && !has(p.size) ? p.size : "", p.fragrance && !has(p.fragrance) ? "- " + p.fragrance : ""].filter(Boolean).join(" "),
      brand: p.brand,
      msrp: numOrNull(p.msrp),
      wholesale: numOrNull(p.wholesale_price),
      casePack: numOrNull(p.case_pack),
      upc: p.barcode,
      short: copyBy.get(p.part)?.short_description ?? null,
      long: copyBy.get(p.part)?.long_description ?? null,
      siteCopy:siteCopy.get(p.part),
      photos: photos.get(p.part) ?? 0,
    });
  }
  return out;
}

/* ── MarketTime ───────────────────────────────────────────────────────── */

const NAME_NOTE = "Each site words product names its own way, so names aren't judged.";

/** `extras`: how many extra images the item has (null = that read failed, so only "has a photo" is known). */
function markettimeListing(item: Record<string, unknown>, f: Fmg | undefined, extras: number | null): SiteListing {
  const hasMain = item.hasImage === "1" || !!item.primaryImageUrl;
  const checks: FieldCheck[] = [
    infoText("name", "Name", f?.name, item.name, NAME_NOTE),
    textCheck("description", "Description", listingDescription(f,"markettime"), item.description),
    numberCheck("wholesale", "Wholesale price", "money", f?.wholesale, item.unitPrice),
    numberCheck("retail", "Retail price", "money", f?.msrp, item.retailPrice),
    numberCheck("minimum", "Minimum order (vs our case pack)", "number", f?.casePack, item.minimumQuantity),
    numberCheck("increment", "Order in multiples of (vs our case pack)", "number", f?.casePack, item.quantityIncrement),
    codeCheck("upc", "UPC", f?.upc, item.upc1),
    photoCheck(f?.photos ?? 0, extras === null ? null : (hasMain ? 1 : 0) + extras, hasMain),
  ];
  const status = item.isAvailable === false ? "Not available" : item.showOnWebsite === false ? "Hidden from website" : "Available";
  return finish(String(item.name ?? ""), status, checks);
}

/* ── Faire ────────────────────────────────────────────────────────────── */

const FAIRE_STATE: Record<string, string> = { PUBLISHED: "Published", UNPUBLISHED: "Unpublished", DRAFT: "Draft" };
const isRefill = (name: string) => /\brefill\b/i.test(name);

export type FaireHit = { product: Record<string, unknown>; variant: Record<string, unknown> };

/**
 * Faire listings by upper-cased SKU, the one we judge (and push to) first. One
 * SKU can sit on several listings: the published, non-refill one leads.
 */
export function faireHitsBySku(products: Record<string, unknown>[]): Map<string, FaireHit[]> {
  const bySku = new Map<string, FaireHit[]>();
  for (const p of products) {
    if (p.lifecycle_state === "DELETED") continue;
    for (const v of (Array.isArray(p.variants) ? p.variants : []) as Record<string, unknown>[]) {
      const sku = typeof v.sku === "string" ? v.sku.trim() : "";
      if (!sku) continue;
      const list = bySku.get(sku.toUpperCase()) ?? [];
      list.push({ product: p, variant: v });
      bySku.set(sku.toUpperCase(), list);
    }
  }
  const rank = (h: FaireHit) => (h.product.lifecycle_state === "PUBLISHED" ? 0 : 2) + (isRefill(String(h.product.name ?? "")) ? 1 : 0);
  for (const [key, hits] of bySku) bySku.set(key, [...hits].sort((a, b) => rank(a) - rank(b)));
  return bySku;
}

function faireListing(hit: FaireHit, f: Fmg | undefined, alsoOn: string[]): SiteListing {
  const { product: p, variant: v } = hit;
  const cents = (x: unknown) => (numOrNull(x) === null ? null : (numOrNull(x) as number) / 100);
  const images = Array.isArray(p.images) ? p.images.length : 0;
  const short = plainText(f?.short);
  const checks: FieldCheck[] = [
    infoText("name", "Name", f?.name, p.name, NAME_NOTE),
    textCheck("description", "Description", listingDescription(f,"faire"), p.description),
    short.length > 75
      ? infoText("short", "Short description", f?.short, p.short_description, `Faire allows 75 characters; FMG's is ${short.length}.`)
      : textCheck("short", "Short description", f?.short, p.short_description),
    numberCheck("wholesale", "Wholesale price", "money", f?.wholesale, cents(v.wholesale_price_cents)),
    numberCheck("retail", "Retail price", "money", f?.msrp, cents(v.retail_price_cents)),
    numberCheck("case", "Case size", "number", f?.casePack, p.unit_multiplier),
    numberCheck("minimum", "Minimum order (vs our case pack)", "number", f?.casePack, p.minimum_order_quantity),
    codeCheck("upc", "UPC", f?.upc, v.gtin),
    photoCheck(f?.photos ?? 0, images, images > 0),
  ];
  return finish(String(p.name ?? ""), FAIRE_STATE[String(p.lifecycle_state)] ?? String(p.lifecycle_state ?? ""), checks, alsoOn);
}

/* ── Together ─────────────────────────────────────────────────────────── */

export async function loadMarketplaceCompare(): Promise<CompareResult> {
  const errors: CompareResult["errors"] = [];
  const fmg = await loadFmg();
  const rows = new Map<string, CompareRow>();
  const row = (sku: string, fallbackName: string): CompareRow => {
    const key = sku.trim().toUpperCase();
    let r = rows.get(key);
    if (!r) {
      const f = fmg.get(key);
      rows.set(key, (r = { sku: f?.part ?? sku.trim(), product: f?.name ?? fallbackName, brand: f?.brand ?? null, inFmg: !!f, markettime: null, faire: null }));
    }
    return r;
  };

  const markettime = async () => {
    if (!markettimeInventoryConfigured()) throw new Error("MarketTime isn't connected.");
    // Extra images come from their own read; without it the count is left out.
    const [items, images] = await Promise.all([listMarketTimeItems(), listMarketTimeItemImages().catch(() => null)]);
    for (const item of items) {
      const key = item.itemNumber.trim().toUpperCase();
      const r = row(item.itemNumber, String(item.name ?? ""));
      r.markettime = markettimeListing(item, fmg.get(key), images ? (images.get(key)?.extras.length ?? 0) : null);
    }
  };

  const faire = async () => {
    if (!faireInventoryConfigured()) throw new Error("Faire isn't connected.");
    for (const [key, sorted] of faireHitsBySku(await listFaireProductsRaw())) {
      const main = sorted[0];
      const sku = String(main.variant.sku).trim();
      const r = row(sku, String(main.product.name ?? ""));
      r.faire = faireListing(main, fmg.get(key), sorted.slice(1).map((h) => String(h.product.name ?? "")));
    }
  };

  await Promise.all(
    ([["MarketTime", markettime], ["Faire", faire]] as const).map(async ([site, job]) => {
      try {
        await job();
      } catch (e) {
        errors.push({ site, error: e instanceof Error ? e.message : String(e) });
      }
    }),
  );

  // Finished goods on neither site still get a row, so "not listed" is visible.
  for (const f of fmg.values()) row(f.part, f.name);

  return {
    rows: [...rows.values()].sort((a, b) => a.sku.localeCompare(b.sku, "en", { numeric: true })),
    errors,
    loadedAt: new Date().toISOString(),
  };
}

/* A few minutes of memory: the page loads the list, then one row in full, and
   each load reads three systems. Per server instance; ?fresh=1 skips it. */
let cached: { at: number; result: CompareResult } | null = null;

/** Drop the remembered copy (after a push changed a listing). */
export function forgetMarketplaceCompare(): void {
  cached = null;
}
const CACHE_MS = 5 * 60_000;

export async function marketplaceCompare(fresh = false): Promise<CompareResult> {
  if (!fresh && cached && Date.now() - cached.at < CACHE_MS) return cached.result;
  const result = await loadMarketplaceCompare();
  // Don't keep a partial read around.
  cached = result.errors.length ? null : { at: Date.now(), result };
  return result;
}

/** The list view: long text cut short (the full text comes with one row). */
export function trimForList(rows: CompareRow[], max = 160): CompareRow[] {
  const cut = (v: string | number | null) => (typeof v === "string" && v.length > max ? v.slice(0, max) + "…" : v);
  const site = (s: SiteListing | null) => (s ? { ...s, checks: s.checks.map((c) => ({ ...c, fmg: cut(c.fmg), site: cut(c.site) })) } : null);
  return rows.map((r) => ({ ...r, markettime: site(r.markettime), faire: site(r.faire) }));
}
