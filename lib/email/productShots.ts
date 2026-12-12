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
  /** What this email's readers pay, e.g. "$25" (retail for shoppers, wholesale for wholesale buyers). */
  price?: string | null;
  /** Wholesale emails only: the suggested retail price. */
  retailPrice?: string | null;
  /** Who the price is for; decides how the writer is told to show it. */
  priceFor?: "d2c" | "wholesale" | "both";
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
    const priceFor = o.priceFor === "wholesale" || o.priceFor === "both" ? o.priceFor : "d2c";
    out.push({
      product,
      url,
      fragrance: text(o.fragrance, 80) || null,
      size: text(o.size, 30) || null,
      price: text(o.price, 20) || null,
      retailPrice: text(o.retailPrice, 20) || null,
      priceFor,
    });
    if (out.length >= max) break;
  }
  return out;
}

/** The prompt section that hands the writer each product's photo and facts. */
export function productShotsPrompt(shots: ProductShot[]): string {
  if (!shots.length) return "";
  const priceFor = shots[0].priceFor ?? "d2c";
  const wholesale = priceFor === "wholesale";
  const priceRule = wholesale
    ? `- This email goes to wholesale buyers. A product's "price" is its wholesale price exactly as given here, never the retail price. You may mention the suggested retail in the description ("Suggested retail $25") when it is given.`
    : priceFor === "both"
      ? `- This email goes to shoppers and wholesale buyers, who pay different prices: leave every product's "price" as "" and state no prices.`
      : `- This email goes to retail shoppers. A product's "price" is the price given here.`;
  const lines = shots.map((s) => {
    const facts = [
      s.fragrance ? `fragrance: ${s.fragrance}` : "",
      s.size ? `size: ${s.size}` : "",
      s.price ? `${wholesale ? "wholesale price" : "price"}: ${s.price}` : "no price",
      wholesale && s.retailPrice ? `suggested retail: ${s.retailPrice}` : "",
    ]
      .filter(Boolean)
      .join(", ");
    return `- ${s.product}${facts ? ` (${facts})` : ""} → ${s.url}`;
  });
  return `PRODUCT PHOTOS — the real photo of each product this email features, straight from the catalog. Rules for these:
- Give every one of these products a product block (or an image beside its text) and use its photo as that block's "imageUrl", copied exactly. Never put a photo on a different product.
- They are photos of single products on a plain background: use them in product cards and columns, not as the hero or a wide banner, unless the brief says so.
- With these you DO have a good photo of every product, so show the products as a grid with photos, not as a text list. An odd one out sits centred on its own row.
- The fragrance and size given here are real: use them as written and do not invent others.
${priceRule}
- A product marked "no price" gets "price": "". Never make up, round or convert a price.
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
