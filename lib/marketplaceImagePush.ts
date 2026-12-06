/**
 * Phase 4 of the marketplace-listings project: push one FMG photo to a
 * product's existing listing, and undo it. Built on what the live image test
 * found (scripts/marketplace-image-test.ts), and deliberately narrow:
 *
 *   MarketTime  SET THE MAIN IMAGE. The current main image is downloaded and
 *               saved in FMG's storage first, because MarketTime keeps no
 *               history; undo sends that saved copy back. The page now sets the
 *               main image and the extras together (lib/marketplaceImageSetMt.ts).
 *   Faire       ADD A PHOTO to the end of the listing's photos. The whole list
 *               is sent back with every image's id, order and tags (Faire
 *               clears the tags of any image sent without them), plus the new
 *               one. Undo deletes just the image that was added. Reordering,
 *               replacing the main photo and deleting are not offered.
 *
 * Nothing here deletes a photo that FMG didn't add. Every push is written to
 * marketplace_push_log before the site is touched, and read back after.
 *
 * Limits: neither site publishes image rules, so the checks before sending are
 * ours (a JPEG or PNG that downloads, no larger than 20 MB). Anything a site
 * rejects comes back as its own message, is shown as is, and is logged.
 */
import { createHash } from "node:crypto";
import { supabaseServer } from "@/lib/supabaseServer";
import { faireHitsBySku, forgetMarketplaceCompare } from "@/lib/marketplaceCompare";
import { faireInventoryConfigured, deleteFaireProductImage, getFaireProductRaw, listFaireProductsRaw, patchFaireProduct } from "@/lib/faireInventory";
import {
  getMarketTimeItem,
  listMarketTimeItems,
  markettimeInventoryConfigured,
  putMarketTimeItemImage,
  unexpectedChanges,
  type MtItem,
} from "@/lib/markettimeInventory";
import { finishLog, startLog, type ListingRef, type PushLogRow, type PushOutcome } from "@/lib/marketplacePush";
import { SITE_NAME, type PushSite } from "@/lib/marketplacePushRules";

export const IMAGE_MAX_BYTES = 20 * 1024 * 1024;
const IMAGE_TYPES = ["image/jpeg", "image/png"];

/** What an image push writes into the log's `changes`. */
export type ImageChange = {
  field: "image";
  label: string;
  kind: "image";
  /** MarketTime: FMG's saved copy of the image that was replaced (null = there was none). Faire: null. */
  from: string | null;
  /** The FMG photo that was sent. */
  to: string;
  /** Faire: the id Faire gave the added image. */
  siteImageId?: string;
  /** A short hash of the file sent, to recognise it on the site later. */
  hash?: string;
  /** True when this row set the listing's whole photo list (lib/marketplaceImageSet.ts). */
  set?: boolean;
};

type Rec = Record<string, unknown>;
export type FaireImage = { id: string; url: string; sequence: number; tags?: string[] };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function download(url: string): Promise<{ buf: Buffer; hash: string; type: string }> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`The image couldn't be downloaded (${res.status}).`);
  const buf = Buffer.from(await res.arrayBuffer());
  return {
    buf,
    hash: createHash("sha256").update(buf).digest("hex").slice(0, 16),
    type: (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase(),
  };
}

/** The FMG photo to send, checked. It must belong to this product. */
async function fmgPhoto(sku: string, assetId: string): Promise<{ url: string; hash: string; fileName: string }> {
  const { data, error } = await supabaseServer.from("media_kit_assets").select("id, part, storage_path").eq("id", assetId).maybeSingle();
  const row = data as { id: string; part: string; storage_path: string } | null;
  if (error || !row) throw new Error("That photo isn't in FMG any more.");
  if (row.part.trim().toUpperCase() !== sku.trim().toUpperCase()) throw new Error("That photo belongs to a different product.");
  const url = supabaseServer.storage.from("media-kit").getPublicUrl(row.storage_path).data.publicUrl;
  const file = await download(url);
  if (!IMAGE_TYPES.includes(file.type)) throw new Error(`Only JPEG and PNG photos are sent. This one is ${file.type || "an unknown type"}.`);
  if (file.buf.length > IMAGE_MAX_BYTES) throw new Error(`This photo is ${Math.round(file.buf.length / 1024 / 1024)} MB. The most we send is 20 MB.`);
  return { url, hash: file.hash, fileName: row.storage_path.split("/").pop() ?? row.storage_path };
}

/** Keep a copy of a site's image in FMG's storage; returns its public URL. */
export async function saveCopy(site: PushSite, name: string, url: string): Promise<string> {
  const file = await download(url);
  const ext = file.type.includes("png") ? "png" : "jpg";
  const stamp = new Date().toISOString().replace(/[^0-9]/g, "").slice(0, 14);
  const key = `marketplace-backups/${site}/${stamp}-${name.replace(/[^A-Za-z0-9_-]+/g, "_")}.${ext}`;
  const up = await supabaseServer.storage.from("media-kit").upload(key, file.buf, { contentType: file.type || "image/jpeg", upsert: true });
  if (up.error) throw new Error(`The current image couldn't be saved first, so nothing was sent: ${up.error.message}`);
  return supabaseServer.storage.from("media-kit").getPublicUrl(key).data.publicUrl;
}

export const outcome = async (logId: string, notes: string[]): Promise<PushOutcome> => {
  const status = notes.length ? "check" : "ok";
  const detail = notes.join(" ") || null;
  return { status, detail, log: await finishLog(logId, { status, detail }) };
};

/* ── MarketTime: the main image ───────────────────────────────────────── */

const mtMain = (item: MtItem) => (typeof item.primaryImageUrl === "string" ? item.primaryImageUrl : "");
const MT_IMAGE_FIELDS = ["primaryImageUrl", "additionalImageUrl", "hasImage"];

/** Send a URL as the main image and wait for MarketTime to show a file with that hash. */
async function setMarketTimeMain(recordID: number, itemNumber: string, url: string, wantHash: string): Promise<{ before: MtItem; after: MtItem; landed: boolean }> {
  const before = await getMarketTimeItem(recordID);
  if (!before) throw new Error("That item is no longer on MarketTime.");
  await putMarketTimeItemImage(itemNumber, url, 0);
  let after = before;
  let landed = false;
  // MarketTime downloads the image in the background, usually within seconds.
  for (let i = 0; i < 12 && !landed; i++) {
    await sleep(i === 0 ? 2000 : 4000);
    after = (await getMarketTimeItem(recordID)) ?? after;
    const main = mtMain(after);
    landed = !!main && (await download(main).then((f) => f.hash === wantHash, () => false));
  }
  return { before, after, landed };
}

/* ── Faire: add one photo ─────────────────────────────────────────────── */

export const faireImages = (p: Rec): FaireImage[] => [...((p.images as FaireImage[] | undefined) ?? [])].sort((a, b) => a.sequence - b.sequence);
const signature = (list: FaireImage[]) => list.map((i) => `${i.id}@${i.sequence}[${(i.tags ?? []).join(",")}]`).join(" ");

export async function faireUntil(productId: string, done: (list: FaireImage[]) => boolean): Promise<FaireImage[]> {
  let list = faireImages(await getFaireProductRaw(productId));
  // Faire's reads lag its writes by a few seconds.
  for (let i = 0; i < 10 && !done(list); i++) {
    await sleep(3000);
    list = faireImages(await getFaireProductRaw(productId));
  }
  return list;
}

/* ── Push ─────────────────────────────────────────────────────────────── */

export async function pushImage(input: {
  site: PushSite;
  sku: string;
  assetId: string;
  user: { id: string; name: string };
  /**
   * scripts/marketplace-image-push-test.ts only: aim at a listing by its site
   * id (the hidden test listings have no SKU to find them by) and send this
   * photo URL. The page's route never sets it.
   */
  testTarget?: { ref: ListingRef; photoUrl: string };
}): Promise<PushOutcome> {
  const key = input.sku.trim().toUpperCase();
  const t = input.testTarget;
  const photo = t ? await download(t.photoUrl).then((f) => ({ url: t.photoUrl, hash: f.hash, fileName: "test" })) : await fmgPhoto(input.sku, input.assetId);
  const who = { user_id: input.user.id, user_name: input.user.name };

  if (input.site === "markettime") {
    if (!markettimeInventoryConfigured()) throw new Error("MarketTime isn't connected.");
    const item = t && "recordID" in t.ref ? await getMarketTimeItem(t.ref.recordID) : (await listMarketTimeItems()).find((i) => i.itemNumber.trim().toUpperCase() === key);
    if (!item) throw new Error(`${input.sku} isn't listed on MarketTime. This only updates listings that already exist.`);
    const current = mtMain(item);
    if (current && (await download(current).then((f) => f.hash === photo.hash, () => false))) {
      throw new Error("MarketTime's main image is already this photo.");
    }
    const saved = current ? await saveCopy("markettime", item.itemNumber, current) : null;
    const change: ImageChange = { field: "image", label: "Main image", kind: "image", from: saved, to: photo.url, hash: photo.hash };
    const logId = await startLog({ ...who, site: "markettime", sku: t ? input.sku : item.itemNumber, product: String(item.name ?? ""), listing_ref: { recordID: item.recordID }, listing_title: String(item.name ?? ""), changes: [change] });
    try {
      const r = await setMarketTimeMain(item.recordID, item.itemNumber, photo.url, photo.hash);
      const notes: string[] = [];
      if (!r.landed) notes.push("MarketTime accepted the photo but isn't showing it yet. Check again in a few minutes.");
      const others = unexpectedChanges(r.before, r.after, MT_IMAGE_FIELDS).map((c) => c.field);
      if (others.length) notes.push(`Other fields on the item changed at the same time: ${others.slice(0, 8).join(", ")}.`);
      return await outcome(logId, notes);
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      await finishLog(logId, { status: "failed", detail });
      throw new Error(`MarketTime didn't take it: ${detail}`);
    } finally {
      forgetMarketplaceCompare();
    }
  }

  if (!faireInventoryConfigured()) throw new Error("Faire isn't connected.");
  const hit = t ? null : faireHitsBySku(await listFaireProductsRaw()).get(key)?.[0];
  if (!hit && !(t && "productId" in t.ref)) throw new Error(`${input.sku} isn't listed on Faire. This only updates listings that already exist.`);
  const productId = t && "productId" in t.ref ? t.ref.productId : String(hit!.product.id);
  const variantId = t && "productId" in t.ref ? t.ref.variantId : String(hit!.variant.id);
  const product = await getFaireProductRaw(productId);
  const shared = (Array.isArray(product.variants) ? (product.variants as Rec[]) : []).filter((v) => typeof v.sku === "string" && v.sku.trim() && v.lifecycle_state !== "DELETED").length;
  if (shared > 1) throw new Error(`This Faire listing holds ${shared} products that share one set of photos, so one product's photo isn't added to it from here.`);
  const before = faireImages(product);
  const change: ImageChange = { field: "image", label: "Added photo", kind: "image", from: null, to: photo.url, hash: photo.hash };
  const logId = await startLog({ ...who, site: "faire", sku: input.sku.trim(), product: String(product.name ?? ""), listing_ref: { productId, variantId }, listing_title: String(product.name ?? ""), changes: [change] });
  try {
    const next = before.length ? Math.max(...before.map((i) => i.sequence)) + 1 : 0;
    await patchFaireProduct(productId, {
      images: [...before.map((i) => ({ id: i.id, url: i.url, sequence: i.sequence, tags: i.tags ?? [] })), { url: photo.url, sequence: next, tags: [before.length ? "Product" : "Hero"] }],
    });
    const after = await faireUntil(productId, (l) => l.length > before.length);
    const added = after.filter((i) => !before.some((b) => b.id === i.id));
    const kept = after.filter((i) => before.some((b) => b.id === i.id));
    const notes: string[] = [];
    if (added.length !== 1) notes.push(added.length ? `Faire shows ${added.length} new photos where one was sent.` : "Faire accepted the photo but isn't showing it yet. Check again in a minute.");
    if (signature(kept) !== signature(before)) notes.push("The listing's other photos changed (their order or tags). Look at the listing on Faire.");
    if (added.length === 1) await finishLog(logId, { changes: [{ ...change, siteImageId: added[0].id }] });
    return await outcome(logId, notes);
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    await finishLog(logId, { status: "failed", detail });
    throw new Error(`Faire didn't take it: ${detail}`);
  } finally {
    forgetMarketplaceCompare();
  }
}

/* ── Undo ─────────────────────────────────────────────────────────────── */

export async function undoImagePush(row: PushLogRow & { listing_ref: ListingRef }, user: { id: string; name: string }): Promise<PushOutcome> {
  const change = (row.changes as unknown as ImageChange[])[0];
  // A whole-list change is put back by the code that made it.
  if (change.set) {
    if (row.site === "markettime") {
      const { undoMarketTimePhotoSet } = await import("@/lib/marketplaceImageSetMt");
      return undoMarketTimePhotoSet(row, user);
    }
    const { undoPhotoSet } = await import("@/lib/marketplaceImageSet");
    return undoPhotoSet(row, user);
  }
  const base = { user_id: user.id, user_name: user.name, site: row.site, sku: row.sku, product: row.product, listing_ref: row.listing_ref, listing_title: row.listing_title, undo_of: row.id };
  const markUndone = () => supabaseServer.from("marketplace_push_log").update({ undone_at: new Date().toISOString(), undone_by: user.name }).eq("id", row.id);

  if (row.site === "markettime" && "recordID" in row.listing_ref) {
    if (!change.from) throw new Error("MarketTime had no image before this push, and FMG can't remove one. Take it off on MarketTime.");
    const item = await getMarketTimeItem(row.listing_ref.recordID);
    if (!item) throw new Error("That item is no longer on MarketTime.");
    const current = mtMain(item);
    const currentHash = current ? await download(current).then((f) => f.hash, () => "") : "";
    if (change.hash && currentHash !== change.hash) {
      throw new Error("MarketTime's main image has been changed since this push, so undoing it would overwrite newer work. Nothing was changed.");
    }
    const original = await download(change.from);
    const undo: ImageChange = { field: "image", label: "Main image", kind: "image", from: null, to: change.from, hash: original.hash };
    const logId = await startLog({ ...base, changes: [undo] });
    try {
      const r = await setMarketTimeMain(row.listing_ref.recordID, item.itemNumber, change.from, original.hash);
      const notes: string[] = [];
      if (!r.landed) notes.push("MarketTime accepted the earlier image but isn't showing it yet. Check again in a few minutes.");
      const others = unexpectedChanges(r.before, r.after, MT_IMAGE_FIELDS).map((c) => c.field);
      if (others.length) notes.push(`Other fields on the item changed at the same time: ${others.slice(0, 8).join(", ")}.`);
      const done = await outcome(logId, notes);
      await markUndone();
      return done;
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      await finishLog(logId, { status: "failed", detail });
      throw new Error(`MarketTime didn't take it: ${detail}`);
    } finally {
      forgetMarketplaceCompare();
    }
  }

  if (row.site === "faire" && "productId" in row.listing_ref) {
    const productId = row.listing_ref.productId;
    if (!change.siteImageId) throw new Error("The log doesn't say which photo Faire added, so it can't be removed from here. Take it off on Faire.");
    const before = faireImages(await getFaireProductRaw(productId));
    if (!before.some((i) => i.id === change.siteImageId)) throw new Error("That photo is no longer on the Faire listing. Nothing was changed.");
    const undo: ImageChange = { field: "image", label: "Removed photo", kind: "image", from: change.to, to: change.to, siteImageId: change.siteImageId };
    const logId = await startLog({ ...base, changes: [undo] });
    try {
      await deleteFaireProductImage(productId, change.siteImageId);
      const after = await faireUntil(productId, (l) => !l.some((i) => i.id === change.siteImageId));
      const notes: string[] = [];
      if (after.some((i) => i.id === change.siteImageId)) notes.push("Faire accepted the removal but still shows the photo. Check again in a minute.");
      const rest = before.filter((i) => i.id !== change.siteImageId);
      if (after.filter((i) => i.id !== change.siteImageId).map((i) => i.id).join() !== rest.map((i) => i.id).join()) {
        notes.push("The listing's other photos changed. Look at the listing on Faire.");
      }
      const done = await outcome(logId, notes);
      await markUndone();
      return done;
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      await finishLog(logId, { status: "failed", detail });
      throw new Error(`Faire didn't take it: ${detail}`);
    } finally {
      forgetMarketplaceCompare();
    }
  }
  throw new Error("The log entry doesn't say which listing it was.");
}

export { SITE_NAME };
