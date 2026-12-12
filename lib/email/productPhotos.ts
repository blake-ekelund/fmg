import { supabaseServer } from "@/lib/supabaseServer";

/**
 * The front photo of each product an email features, looked up by name.
 *
 * The email writer only gives a product card a photo when it is sure the photo
 * is of that product, and from the general Image Library list it usually
 * wasn't, so cards came out saying "click to add an image". This finds the
 * product in the catalog (inventory_products) and takes its own front photo
 * (media_kit_assets, the photos on the product page), so the match is certain.
 *
 * A name can be one product ("Ho Ho Glow Mini Hand Creme", or a part number)
 * or a whole line ("Hand + Body Lotion", which comes in many fragrances). For
 * a line, one fragrance is picked: one that is sold on the storefront, and a
 * different fragrance from the products already chosen when there is a choice.
 */

export type ProductPhoto = {
  /** The name as it was asked for. */
  asked: string;
  part: string;
  /** How to name it in the email, e.g. "Hand + Body Lotion" or "Ho Ho Glow". */
  name: string;
  fragrance: string | null;
  size: string | null;
  /** Retail price, e.g. "$25", when the catalog has one. */
  price: string | null;
  url: string;
};

type ProductRow = {
  part: string;
  brand: string | null;
  display_name: string | null;
  product_name: string | null;
  product_form: string | null;
  fragrance: string | null;
  collection: string | null;
  size: string | null;
  is_tester: boolean | null;
  storefront_channel: string | null;
  msrp: number | string | null;
};

const PART = /^\d{3}-\d{2}-\d{2}$/;
/** Words that are in every name (or in none), so they can't tell products apart. */
const NOISE = new Set(["the", "and", "a", "of", "in", "our", "sassy", "co", "natural", "inspirations", "ni", "l"]);

/** Lower case, accents off (crème = creme), punctuation to spaces. */
const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const wordsOf = (s: string) => plain(s).split(" ").filter((w) => w && !NOISE.has(w));

const priceOf = (v: number | string | null): string | null => {
  const n = Number(v);
  if (v === null || v === "" || !Number.isFinite(n) || n <= 0) return null;
  return "$" + (Number.isInteger(n) ? String(n) : n.toFixed(2));
};

export async function findProductPhotos(
  names: string[],
  brand: "ni" | "sassy" | "both",
  max = 8,
): Promise<{ found: ProductPhoto[]; missing: string[] }> {
  const asked = [...new Set(names.map((n) => n.trim()).filter(Boolean))].slice(0, max);
  if (!asked.length) return { found: [], missing: [] };

  let pq = supabaseServer
    .from("inventory_products")
    .select("part, brand, display_name, product_name, product_form, fragrance, collection, size, is_tester, storefront_channel, msrp")
    .order("part", { ascending: true })
    .limit(2000);
  if (brand !== "both") pq = pq.eq("brand", brand === "ni" ? "NI" : "Sassy");
  const [{ data: pData, error: pErr }, { data: aData, error: aErr }] = await Promise.all([
    pq,
    supabaseServer
      .from("media_kit_assets")
      .select("part, storage_path, is_primary, sort_order")
      .eq("asset_type", "front")
      .order("part", { ascending: true })
      .order("id", { ascending: true })
      .limit(5000),
  ]);
  if (pErr || aErr) return { found: [], missing: asked };

  // One front photo per product: the primary one, else the first in its order.
  const front = new Map<string, string>();
  const rank = (a: { is_primary: boolean | null; sort_order: number | null }) => (a.is_primary ? -1 : 0) * 1e6 + (a.sort_order ?? 0);
  const best = new Map<string, number>();
  for (const a of (aData ?? []) as { part: string; storage_path: string; is_primary: boolean | null; sort_order: number | null }[]) {
    const r = rank(a);
    if (!front.has(a.part) || r < (best.get(a.part) ?? 0)) {
      front.set(a.part, a.storage_path);
      best.set(a.part, r);
    }
  }

  const products = ((pData ?? []) as ProductRow[]).filter(
    (p) => front.has(p.part) && !p.is_tester && !/\btester\b/i.test(p.display_name ?? ""),
  );
  const hay = new Map(
    products.map((p) => [p.part, " " + plain([p.display_name, p.product_name, p.product_form, p.fragrance, p.collection, p.size].filter(Boolean).join(" ")) + " "]),
  );

  const found: ProductPhoto[] = [];
  const missing: string[] = [];
  const usedParts = new Set<string>();
  const usedFragrances = new Set<string>();

  for (const name of asked) {
    let pick: ProductRow | undefined;
    if (PART.test(name)) {
      pick = products.find((p) => p.part === name);
    } else {
      const words = wordsOf(name);
      if (words.length) {
        const matches = products.filter((p) => !usedParts.has(p.part) && words.every((w) => hay.get(p.part)!.includes(w)));
        const score = (p: ProductRow) =>
          (p.storefront_channel && p.storefront_channel !== "off" ? 4 : 0) +
          (p.fragrance && usedFragrances.has(plain(p.fragrance)) ? 0 : 2) +
          // The closest name wins: "Body Butter" should not pick "Mini Body Butter Trio".
          1 / (1 + Math.max(0, hay.get(p.part)!.trim().split(" ").length - words.length));
        pick = matches.sort((a, b) => score(b) - score(a) || a.part.localeCompare(b.part))[0];
      }
    }
    if (!pick) {
      missing.push(name);
      continue;
    }
    usedParts.add(pick.part);
    if (pick.fragrance) usedFragrances.add(plain(pick.fragrance));
    found.push({
      asked: name,
      part: pick.part,
      name: (pick.product_name || pick.display_name || name).trim(),
      fragrance: pick.fragrance,
      size: pick.size,
      price: priceOf(pick.msrp),
      url: supabaseServer.storage.from("media-kit").getPublicUrl(front.get(pick.part)!).data.publicUrl,
    });
  }
  return { found, missing };
}
