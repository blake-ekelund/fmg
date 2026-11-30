/**
 * Bundles — predetermined groupings of products that save a percentage when
 * bought together. Website only, retail only: no bundle product, no Fishbowl
 * kit, never wholesale. Built on Catalog → Bundles; the table is
 * `storefront_bundles` (migration 20261130020000). The storefront recognizes
 * the grouping in a bag and prices it (ni/src/lib/bundle-engine.ts).
 *
 * Shared by the API route and the page. No server-only imports here.
 */

export type BundleBrand = "NI" | "Sassy";
export type BundleStatus = "draft" | "coming_soon" | "live";

/** A piece of a bundle. Keep in step with the storefront's BundleSlot. */
export type BundleSlot =
  | { kind: "product"; part: string; name: string; quantity: number }
  | { kind: "type"; type: string; name: string; quantity: number }
  /** A piece with no product behind it: can be shown, can't be sold. */
  | { kind: "note"; name: string; quantity: number };

export type Bundle = {
  id: string;
  created_at: string;
  updated_at: string;
  brand: BundleBrand;
  slug: string;
  name: string;
  short_description: string;
  long_description: string;
  /** One benefit per line. */
  benefits: string;
  images: string[];
  slots: BundleSlot[];
  same_scent: boolean;
  percent_off: number | null;
  status: BundleStatus;
  is_gift: boolean;
  coming_label: string | null;
  remind: boolean;
  sort_order: number;
};

/** A product that can go in a bundle. */
export type BundleProductOption = {
  part: string;
  brand: BundleBrand;
  /** "Cyprès Hand + Body Lotion". */
  label: string;
  fragrance: string;
  form: string;
  msrp: number | null;
  images: string[];
  /** Units the storefront can still sell: none when it's switched off or down
   *  to the reserve. Null = no count, so stock doesn't limit it. */
  sellable: number | null;
};

/** The storefront stops selling an item at this many left (its SAFETY_STOCK). */
export const RETAIL_RESERVE = 18;

/** How many of a bundle the stock allows, and the pieces that stop it. Shared
 *  with ordinary sales of the same products, so it is a ceiling. */
export function bundleStock(
  b: { slots: BundleSlot[]; same_scent: boolean },
  products: BundleProductOption[],
): { canMake: number | null; out: string[]; tightest: string | null } {
  const units = (p: BundleProductOption) => p.sellable ?? Infinity;
  const ways = (s: BundleSlot) =>
    s.kind === "product"
      ? products.filter((p) => p.part === s.part)
      : s.kind === "type"
        ? products.filter((p) => typeKey(p.form) === typeKey(s.type))
        : [];
  const real = b.slots.filter((s) => s.kind !== "note");
  if (!real.length) return { canMake: null, out: [], tightest: null };
  const out = [...new Set(real.filter((s) => !ways(s).some((p) => units(p) >= s.quantity)).map((s) => s.name))];
  // Same scent: each scent makes its own; unscented pieces go with any.
  const scents = b.same_scent ? [...new Set(real.flatMap((s) => ways(s).map((p) => p.fragrance)).filter(Boolean))] : [];
  const makes = (scent: string | null) => {
    let n = Infinity;
    let tightest: string | null = null;
    for (const s of real) {
      const total = ways(s)
        .filter((p) => !scent || !p.fragrance || p.fragrance === scent)
        .reduce((sum, p) => sum + units(p), 0);
      const m = Math.floor(total / s.quantity);
      if (m < n) {
        n = m;
        tightest = s.name;
      }
    }
    return { n, tightest };
  };
  if (scents.length) {
    const n = scents.reduce((sum, sc) => sum + makes(sc).n, 0);
    return { canMake: Number.isFinite(n) ? n : null, out, tightest: null };
  }
  const { n, tightest } = makes(null);
  return { canMake: Number.isFinite(n) ? n : null, out, tightest };
}

export const BUNDLE_STATUS_LABEL: Record<BundleStatus, string> = {
  draft: "Draft",
  coming_soon: "Coming soon",
  live: "On sale",
};

export const BUNDLES_MIGRATION_HINT =
  "Bundles need a database update first — run supabase/migrations/20261130020000_storefront_bundles.sql (npx supabase db push).";

/** "Cyprès Indulgence for Him" → "cypres-indulgence-for-him". */
export function slugify(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
}

/** Product type as the storefront compares it (its bundleType). */
export function typeKey(form: string): string {
  return form
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:.*\s)?spf (\d+) lip butter$/, "lip butter spf $1");
}

/** Product type as people read it: lip butter flavors fold into one. */
export function typeLabel(form: string): string {
  return form.trim().replace(/^(?:.*\s)?SPF (\d+) Lip Butter$/i, "Lip Butter SPF $1");
}

/** What the pieces cost bought one by one, lowest and highest (a "any scent"
 *  piece can vary). Pieces with no product count as nothing. */
export function piecesPrice(slots: BundleSlot[], products: BundleProductOption[]): { low: number; high: number } {
  let low = 0;
  let high = 0;
  for (const s of slots) {
    const prices =
      s.kind === "product"
        ? products.filter((p) => p.part === s.part).map((p) => p.msrp ?? 0)
        : s.kind === "type"
          ? products.filter((p) => typeKey(p.form) === typeKey(s.type) && p.msrp).map((p) => p.msrp as number)
          : [];
    if (!prices.length) continue;
    low += Math.min(...prices) * s.quantity;
    high += Math.max(...prices) * s.quantity;
  }
  return { low, high };
}

/** Why a bundle can't go on sale, or null when it can. */
export function saleProblem(b: { slots: BundleSlot[]; percent_off: number | null }): string | null {
  const note = b.slots.find((s) => s.kind === "note");
  if (note) return `"${note.name}" isn't a product yet. Add it as a product, or remove it, before putting the bundle on sale.`;
  const pieces = b.slots.reduce((n, s) => n + s.quantity, 0);
  if (pieces < 2) return "A bundle needs at least two pieces before it can go on sale.";
  if (pieces > 24) return "A bundle can hold up to 24 pieces.";
  if (!b.percent_off) return "Set a percentage off before putting the bundle on sale.";
  return null;
}
