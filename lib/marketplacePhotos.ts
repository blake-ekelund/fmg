/**
 * Phase 4 of the marketplace-listings project, the read-only half: one
 * product's photos in FMG set beside the images its MarketTime and Faire
 * listings hold now. Nothing here writes (lib/marketplaceImagePush.ts does).
 *
 * Photos can't be matched automatically. Both sites re-host and re-encode what
 * they are given (MarketTime on its own S3, Faire on its CDN), so a file in
 * FMG and the same picture on a site share neither a URL nor their bytes. The
 * page shows both sets for a person to look at.
 *
 * How each site holds images:
 *   MarketTime  one primary image and up to 6 additional ones per item
 *               (primaryImageUrl, additionalImageUrl). Images are sent as a URL
 *               for MarketTime to download (PUT /bulk-import/itemImage). The
 *               extras are only reported by GET /items/images/{id}.
 *   Faire       an ordered list on the PRODUCT, shared by every variant on the
 *               listing; the first is the hero. Variants can also carry their
 *               own. Images are sent as a URL on PATCH /products/{id}.
 */
import { supabaseServer } from "@/lib/supabaseServer";
import { faireHitsBySku } from "@/lib/marketplaceCompare";
import { faireInventoryConfigured, listFaireProductsRaw } from "@/lib/faireInventory";
import { getMarketTimeItemImages, listMarketTimeItems, markettimeImageUrl, markettimeInventoryConfigured } from "@/lib/markettimeInventory";

/** MarketTime's published cap on additional images. */
export const MARKETTIME_EXTRA_IMAGES = 6;

export type FmgPhoto = { id: string; type: string; url: string; fileName: string };
export type SitePhoto = {
  url: string;
  label: string;
  width?: number;
  height?: number;
  /** Faire: the image's id on the listing (only the listing's own photos have one here). */
  id?: string;
  /** The FMG photo this image came from, when FMG put it there. */
  fmgUrl?: string;
};
export type SitePhotos = {
  listed: boolean;
  title: string;
  photos: SitePhoto[];
  /** An FMG photo can be pushed to this listing (lib/marketplaceImagePush.ts). */
  pushable?: boolean;
  note?: string;
  error?: string;
};
export type ProductPhotos = { sku: string; fmg: FmgPhoto[]; markettime: SitePhotos; faire: SitePhotos };

const TYPE_ORDER = ["front", "benefits", "lifestyle", "ingredients", "fragrance", "other"];
const TYPE_WORDS: Record<string, string> = {
  front: "Front",
  benefits: "Benefits",
  lifestyle: "Lifestyle",
  ingredients: "Ingredients",
  fragrance: "Fragrance",
  other: "Other",
};

/** A product's photos in the order FMG shows them: hand-set order first, then by type. */
export async function loadFmgPhotos(part: string): Promise<FmgPhoto[]> {
  const { data, error } = await supabaseServer.from("media_kit_assets").select("id, asset_type, storage_path, sort_order").eq("part", part);
  if (error) throw new Error(`Couldn't read FMG's photos: ${error.message}`);
  const rows = (data ?? []) as { id: string; asset_type: string | null; storage_path: string; sort_order: number | null }[];
  const rank = (t: string | null) => {
    const i = TYPE_ORDER.indexOf(t ?? "other");
    return i < 0 ? TYPE_ORDER.length : i;
  };
  return rows
    .filter((r) => r.storage_path)
    .sort((a, b) => (a.sort_order ?? 999) - (b.sort_order ?? 999) || rank(a.asset_type) - rank(b.asset_type) || a.storage_path.localeCompare(b.storage_path))
    .map((r) => ({
      id: r.id,
      type: TYPE_WORDS[r.asset_type ?? "other"] ?? "Other",
      url: supabaseServer.storage.from("media-kit").getPublicUrl(r.storage_path).data.publicUrl,
      fileName: r.storage_path.split("/").pop() ?? r.storage_path,
    }));
}

const NOT_LISTED = (site: string): SitePhotos => ({ listed: false, title: "", photos: [], note: `This product isn't on ${site}.` });

async function markettimePhotos(key: string): Promise<SitePhotos> {
  if (!markettimeInventoryConfigured()) return { listed: false, title: "", photos: [], error: "MarketTime isn't connected." };
  const item = (await listMarketTimeItems()).find((i) => i.itemNumber.trim().toUpperCase() === key);
  if (!item) return NOT_LISTED("MarketTime");
  const photos: SitePhoto[] = [];
  // MarketTime keeps an image's address when its file is replaced, so the
  // address carries the item's last change to get past the browser's copy.
  const fresh = (url: string) => `${url}${url.includes("?") ? "&" : "?"}v=${encodeURIComponent(String(item.dateModified ?? ""))}`;
  if (typeof item.primaryImageUrl === "string" && item.primaryImageUrl) photos.push({ url: fresh(item.primaryImageUrl), label: "Main" });
  (await getMarketTimeItemImages(item.recordID)).extras.forEach((name, n) => photos.push({ url: fresh(markettimeImageUrl(item, name)), label: `Extra ${n + 1}` }));
  return {
    listed: true,
    title: String(item.name ?? ""),
    photos,
    pushable: true,
    note: `MarketTime holds one main image and up to ${MARKETTIME_EXTRA_IMAGES} extra ones.`,
  };
}

async function fairePhotos(key: string): Promise<SitePhotos> {
  if (!faireInventoryConfigured()) return { listed: false, title: "", photos: [], error: "Faire isn't connected." };
  const hit = faireHitsBySku(await listFaireProductsRaw()).get(key)?.[0];
  if (!hit) return NOT_LISTED("Faire");
  type Img = { id?: unknown; url?: unknown; sequence?: unknown; width?: unknown; height?: unknown };
  const list = (v: unknown): Img[] => (Array.isArray(v) ? (v as Img[]) : []);
  const bySeq = (a: Img, b: Img) => Number(a.sequence ?? 0) - Number(b.sequence ?? 0);
  const shape = (i: Img, label: string): SitePhoto => ({
    url: String(i.url ?? ""),
    label,
    ...(Number(i.width) ? { width: Number(i.width), height: Number(i.height) } : {}),
  });
  const product = list(hit.product.images)
    .sort(bySeq)
    .map((i, n) => ({ ...shape(i, n === 0 ? "Main" : `Photo ${n + 1}`), ...(typeof i.id === "string" ? { id: i.id } : {}) }));
  const own = list(hit.variant.images).sort(bySeq).map((i) => shape(i, "This option's own"));
  const shared = (Array.isArray(hit.product.variants) ? hit.product.variants : []).filter(
    (v) => typeof (v as { sku?: unknown }).sku === "string" && (v as { lifecycle_state?: unknown }).lifecycle_state !== "DELETED",
  ).length;
  return {
    listed: true,
    title: String(hit.product.name ?? ""),
    photos: [...product, ...own].filter((p) => p.url),
    pushable: shared <= 1,
    note:
      shared > 1
        ? `This Faire listing holds ${shared} products, and its photos are shared by all of them, so photos aren't added to it from here.`
        : "Faire shows the first photo as the main one.",
  };
}

/** FMG's photos for one product beside what each site shows now. */
export async function loadProductPhotos(sku: string): Promise<ProductPhotos> {
  const key = sku.trim().toUpperCase();
  const safe = (job: Promise<SitePhotos>) =>
    job.catch((e): SitePhotos => ({ listed: false, title: "", photos: [], error: e instanceof Error ? e.message : String(e) }));
  const [fmg, markettime, faire] = await Promise.all([loadFmgPhotos(sku.trim()), safe(markettimePhotos(key)), safe(fairePhotos(key))]);
  return { sku: sku.trim(), fmg, markettime, faire };
}
