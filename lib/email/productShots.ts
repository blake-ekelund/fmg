import type { EmailBlock } from "@/components/templates/types";

/**
 * A product an email features, with its own photo (found by
 * lib/email/productPhotos.ts). The writer is told which photo belongs to which
 * product; afterwards any product card it still left empty is filled here, so
 * a featured product never ships with "click to add an image".
 */
export type ProductShot = {
  /** The product's name as the email should say it, e.g. "Ho Ho Glow". */
  product: string;
  fragrance?: string | null;
  size?: string | null;
  /** e.g. "$25" */
  price?: string | null;
  url: string;
};

const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Read `product_images` from a request body: well-formed entries only, at most `max`. */
export function readProductShots(raw: unknown, max = 8): ProductShot[] {
  if (!Array.isArray(raw)) return [];
  const text = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
  const out: ProductShot[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const product = text(o.product, 120);
    const url = text(o.url, 600);
    if (!product || !/^https:\/\//.test(url) || out.some((x) => x.url === url)) continue;
    out.push({ product, url, fragrance: text(o.fragrance, 80) || null, size: text(o.size, 30) || null, price: text(o.price, 20) || null });
    if (out.length >= max) break;
  }
  return out;
}

/** The prompt section that hands the writer each product's photo and facts. */
export function productShotsPrompt(shots: ProductShot[]): string {
  if (!shots.length) return "";
  const lines = shots.map((s) => {
    const facts = [s.fragrance ? `fragrance: ${s.fragrance}` : "", s.size ? `size: ${s.size}` : "", s.price ? `price: ${s.price}` : ""].filter(Boolean).join(", ");
    return `- ${s.product}${facts ? ` (${facts})` : ""} → ${s.url}`;
  });
  return `PRODUCT PHOTOS — the real photo of each product this email features, straight from the catalog. Rules for these:
- Give every one of these products a product block (or an image beside its text) and use its photo as that block's "imageUrl", copied exactly. Never put a photo on a different product.
- They are photos of single products on a plain background: use them in product cards and columns, not as the hero or a wide banner, unless the brief says so.
- With these you DO have a good photo of every product, so show the products as a grid with photos, not as a text list. An odd one out sits centred on its own row.
- The fragrance, size and price given here are real: use them as written and do not invent others.
${lines.join("\n")}`;
}

/**
 * Give each product card that has no photo the photo of the product it names.
 * A card matches when its name contains the product's name or the other way
 * round. Each photo is used once. Returns the blocks and the products whose
 * photo is still nowhere in the email.
 */
export function fillProductPhotos(blocks: EmailBlock[], shots: ProductShot[]): { blocks: EmailBlock[]; missing: string[] } {
  if (!shots.length) return { blocks, missing: [] };
  const used = new Set<string>();
  const json = JSON.stringify(blocks);
  for (const s of shots) if (json.includes(JSON.stringify(s.url).slice(1, -1))) used.add(s.url);

  // The photo for a card with this name, or "". The longest product name that
  // fits wins ("Mini Body Butter" before "Body Butter").
  const photoFor = (cardName: string): string => {
    const name = plain(cardName);
    if (!name) return "";
    const hit = shots
      .filter((s) => !used.has(s.url))
      .filter((s) => {
        const p = plain(s.product);
        return p && (name.includes(p) || p.includes(name));
      })
      .sort((a, z) => z.product.length - a.product.length)[0];
    if (!hit) return "";
    used.add(hit.url);
    return hit.url;
  };

  const fill = (b: EmailBlock): EmailBlock => {
    if (b.type === "section") {
      return { ...b, columns: b.columns.map((c) => ({ ...c, blocks: c.blocks.map(fill) })) };
    }
    if (b.type === "columns") {
      return { ...b, items: b.items.map((it) => (it.imageUrl.trim() ? it : { ...it, imageUrl: photoFor(it.heading) || it.imageUrl })) };
    }
    if (b.type !== "product" || b.imageUrl.trim()) return b;
    const url = photoFor(b.name);
    return url ? { ...b, imageUrl: url } : b;
  };

  const out = blocks.map(fill);
  return { blocks: out, missing: shots.filter((s) => !used.has(s.url)).map((s) => s.product) };
}
