/**
 * Set a MarketTime item's photos from FMG in one go: the first chosen product
 * photo becomes the main image, the next ones (up to 6) the extra images, in
 * order. Extra images on MarketTime beyond that are taken off.
 *
 * How it works, from the live tests on the hidden item (see
 * putMarketTimeItemImage in lib/markettimeInventory.ts):
 *   - MarketTime stores what it is sent byte for byte, so a photo already in
 *     the right place is recognised by its fingerprint and not sent again;
 *   - a place that holds an image is REPLACED, a new one is ADDED, always as
 *     the next in line. Adds are sent one at a time, each waited for, so there
 *     is never a gap in the numbering (a gap leaves images that can't be
 *     deleted);
 *   - surplus images are deleted from the last one down. MarketTime doesn't
 *     always delete (see above); what it keeps is said, never hidden.
 *
 * Order of work, so nothing is lost:
 *   - every image about to be replaced or removed is first copied into FMG's
 *     storage;
 *   - the log row is written before MarketTime is touched;
 *   - afterwards the item is read back and compared with what was wanted.
 * Undo puts the earlier images back from those copies.
 */
import { supabaseServer } from "@/lib/supabaseServer";
import { forgetMarketplaceCompare } from "@/lib/marketplaceCompare";
import { markettimeState } from "@/lib/marketplaceListingRules";
import {
  getMarketTimeItem,
  getMarketTimeItemImages,
  listMarketTimeItems,
  markettimeImageUrl,
  markettimeInventoryConfigured,
  putMarketTimeItemImage,
  unexpectedChanges,
  type MtItem,
} from "@/lib/markettimeInventory";
import { MARKETTIME_EXTRA_IMAGES, loadFmgPhotos } from "@/lib/marketplacePhotos";
import { finishLog, startLog, type ListingRef, type PushLogRow, type PushOutcome } from "@/lib/marketplacePush";
import { IMAGE_MAX_BYTES, download, outcome, saveCopy, type ImageChange } from "@/lib/marketplaceImagePush";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const IMAGE_TYPES = ["image/jpeg", "image/png"];
const MT_IMAGE_FIELDS = ["primaryImageUrl", "additionalImageUrl", "hasImage"];

/** One image in its place: 0 is the main image, 1 and up the extras. `hash` "" = no image, or one that couldn't be read. */
type Held = { url: string; hash: string };
/** An image as it stood before a set. `copy` is FMG's saved copy, kept when the set replaced or removed it. */
type Before = { hash: string; copy?: string };
/** What to put in a place: a URL for MarketTime to fetch, and the fingerprint of that file. */
type Wanted = { url: string; hash: string };

export type MtPhotoSetChange = ImageChange & { set: true; before: Before[]; after: string[]; added: number; replaced: number; removed: number };

/** The item's images now, main first, each with its fingerprint. */
async function held(item: MtItem): Promise<Held[]> {
  const names = await getMarketTimeItemImages(item.recordID);
  const main = typeof item.primaryImageUrl === "string" ? item.primaryImageUrl : "";
  const urls = [main, ...names.extras.map((n) => markettimeImageUrl(item, n))];
  return Promise.all(urls.map(async (url) => ({ url, hash: url ? await download(url).then((f) => f.hash, () => "") : "" })));
}

/** Read again until `done`, or about 50 seconds have gone: MarketTime fetches images in the background. */
async function until(recordID: number, done: (now: Held[]) => boolean): Promise<Held[]> {
  let now: Held[] = [];
  for (let i = 0; i < 12; i++) {
    await sleep(i === 0 ? 2500 : 4000);
    const item = await getMarketTimeItem(recordID);
    if (!item) throw new Error("That item is no longer on MarketTime.");
    now = await held(item);
    if (done(now)) break;
  }
  return now;
}

/**
 * Make the item's images exactly `wanted` (main first). `wanted[0]` null leaves
 * the main image alone. Returns what MarketTime holds afterwards and anything
 * that didn't go as asked.
 */
async function arrange(item: MtItem, start: Held[], wanted: (Wanted | null)[]): Promise<{ after: Held[]; notes: string[] }> {
  const notes: string[] = [];
  let now = start;
  const extrasNow = () => Math.max(0, now.length - 1);

  // 1. Replace what is in the wrong place (the main image and extras that exist).
  const replace = wanted.map((w, n) => (w && n < start.length && start[n].hash !== w.hash ? n : -1)).filter((n) => n >= 0);
  for (const n of replace) await putMarketTimeItemImage(item.itemNumber, wanted[n]!.url, n);
  if (replace.length) now = await until(item.recordID, (h) => replace.every((n) => h[n]?.hash === wanted[n]!.hash));
  const stale = replace.filter((n) => now[n]?.hash !== wanted[n]!.hash);
  if (stale.length) notes.push(`MarketTime accepted ${stale.length === 1 ? "a photo" : `${stale.length} photos`} but isn't showing ${stale.length === 1 ? "it" : "them"} yet (${stale.map((n) => (n === 0 ? "the main image" : `extra ${n}`)).join(", ")}). Check again in a few minutes.`);

  // 2. Add the new ones, one at a time, each as the next in line.
  for (let n = Math.max(1, start.length); n < wanted.length; n++) {
    const w = wanted[n]!;
    const next = extrasNow() + 1;
    await putMarketTimeItemImage(item.itemNumber, w.url, next);
    now = await until(item.recordID, (h) => h.length - 1 >= next);
    if (extrasNow() < next) {
      notes.push(`MarketTime accepted extra image ${next} but isn't showing it yet, so the ones after it weren't sent. Update MarketTime's photos again in a few minutes.`);
      break;
    }
  }

  // 3. Take off the surplus, from the last one down.
  const keep = Math.max(1, wanted.length) - 1;
  while (extrasNow() > keep) {
    const n = extrasNow();
    try {
      await putMarketTimeItemImage(item.itemNumber, now[n].url, n, true);
    } catch {
      break;
    }
    now = await until(item.recordID, (h) => h.length - 1 < n);
    if (extrasNow() >= n) break;
  }
  const left = extrasNow() - keep;
  if (left > 0) notes.push(`MarketTime wouldn't remove ${left === 1 ? "an extra image" : `${left} extra images`} (it has ${extrasNow()}, ${keep} wanted). Take ${left === 1 ? "it" : "them"} off on MarketTime.`);

  const end = await getMarketTimeItem(item.recordID);
  const others = end ? unexpectedChanges(item, end, MT_IMAGE_FIELDS).map((c) => c.field) : [];
  if (others.length) notes.push(`Other fields on the item changed at the same time: ${others.slice(0, 8).join(", ")}.`);
  return { after: now, notes };
}

export async function setMarketTimePhotos(input: {
  sku: string;
  /** Listing setup may only fill an empty hidden record on this exact item. */
  emptyRecord?: number;
  /** FMG photo ids, in the order wanted: the first is the main image. */
  use: string[];
  user: { id: string; name: string };
  /** scripts/marketplace-image-set-test.ts only: aim at an item by its record id and send these URLs. The page's route never sets it. */
  testTarget?: { recordID: number; photoUrls: string[] };
}): Promise<PushOutcome> {
  if (!markettimeInventoryConfigured()) throw new Error("MarketTime isn't connected.");
  const t = input.testTarget;
  const key = input.sku.trim().toUpperCase();
  const recordID = input.emptyRecord ?? t?.recordID;
  const item = recordID !== undefined ? await getMarketTimeItem(recordID) : (await listMarketTimeItems()).find((i) => i.itemNumber.trim().toUpperCase() === key);
  if (!item) throw new Error(`${input.sku} isn't listed on MarketTime. This only updates listings that already exist.`);

  let urls: string[];
  if (t) urls = t.photoUrls;
  else {
    const mine = await loadFmgPhotos(input.sku.trim());
    const ids = [...new Set(input.use)];
    urls = ids.map((id) => mine.find((p) => p.id === id)?.url ?? "");
    if (urls.some((u) => !u)) throw new Error("One of those photos isn't on this product any more. Reload the page and try again.");
  }
  if (!urls.length) throw new Error("Choose at least one photo: MarketTime's main image can't be removed from here.");
  if (urls.length > MARKETTIME_EXTRA_IMAGES + 1) throw new Error(`MarketTime holds a main image and ${MARKETTIME_EXTRA_IMAGES} extra ones. Choose ${MARKETTIME_EXTRA_IMAGES + 1} photos at most.`);
  const wanted: Wanted[] = await Promise.all(
    urls.map(async (url) => {
      const file = await download(url);
      if (!IMAGE_TYPES.includes(file.type)) throw new Error(`Only JPEG and PNG photos are sent. One of these is ${file.type || "an unknown type"}.`);
      if (file.buf.length > IMAGE_MAX_BYTES) throw new Error(`One of these photos is ${Math.round(file.buf.length / 1024 / 1024)} MB. The most we send is 20 MB.`);
      return { url, hash: file.hash };
    }),
  );

  const start = await held(item);
  if (input.emptyRecord !== undefined && (item.recordID !== input.emptyRecord || item.itemNumber.trim().toUpperCase() !== key
    || markettimeState(item) !== "hidden" || start.some((p) => p.url) || String(item.hasImage) === "1" || item.hasImage === true)) {
    throw new Error("The item changed or has photos. Review them in MarketTime.");
  }
  const same = (n: number) => !!start[n] && start[n].hash === wanted[n]?.hash;
  if (start.length === wanted.length && wanted.every((_, n) => same(n))) throw new Error("MarketTime already shows exactly these photos in this order.");

  // Copies first: everything this is about to replace or remove.
  const before: Before[] = [];
  for (let n = 0; n < start.length; n++) {
    const goes = n >= wanted.length || !same(n);
    before.push({ hash: start[n].hash, ...(goes && start[n].url && start[n].hash ? { copy: await saveCopy("markettime", `${item.itemNumber}-${n}`, start[n].url) } : {}) });
  }
  const added = Math.max(0, wanted.length - Math.max(1, start.length));
  const removed = Math.max(0, start.length - wanted.length);
  const replaced = wanted.filter((_, n) => n < start.length && !same(n)).length;
  const parts = [replaced && `${replaced} replaced`, added && `${added} added`, removed && `${removed} removed`].filter(Boolean).join(", ");
  const change: MtPhotoSetChange = {
    field: "image",
    label: `Photos set (main image and ${wanted.length - 1} extra${parts ? `; ${parts}` : ""})`,
    kind: "image",
    from: null,
    to: wanted[0].url,
    set: true,
    before,
    after: [],
    added,
    replaced,
    removed,
  };
  const logId = await startLog({
    user_id: input.user.id,
    user_name: input.user.name,
    site: "markettime",
    sku: t ? input.sku : item.itemNumber,
    product: String(item.name ?? ""),
    listing_ref: { recordID: item.recordID },
    listing_title: String(item.name ?? ""),
    changes: [change],
  });
  try {
    const r = await arrange(item, start, wanted);
    await finishLog(logId, { changes: [{ ...change, after: r.after.map((h) => h.hash) }] });
    return await outcome(logId, r.notes);
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    await finishLog(logId, { status: "failed", detail });
    throw new Error(`MarketTime didn't take it: ${detail}`);
  } finally {
    forgetMarketplaceCompare();
  }
}

/**
 * What following a new photo order did. "none": nothing to do (not listed, no
 * photos there, or already in order). "held": MarketTime was left alone, and why.
 */
export type FollowOutcome = { status: "none" | "ok" | "check" | "held"; detail: string | null };

/** One at a time per product, so two quick drags can't race each other onto the item. */
const following = new Map<string, Promise<FollowOutcome>>();

/**
 * After a product's photos are put in a new order in FMG: put the SAME photos
 * on MarketTime in that order (Blake, 2026-12-08). The first becomes the main
 * image.
 *
 * It only ever reorders. MarketTime stores what it is sent byte for byte, so
 * each image there is matched to one of the product's photos by fingerprint.
 * When every image on MarketTime is one of the product's photos, they are sent
 * again in FMG's order through setMarketTimePhotos (same copies, log and undo).
 * When MarketTime shows an image that isn't one of the product's photos, nothing
 * is touched: which photos it shows is still chosen by a person, with the button.
 */
export async function followMarketTimePhotoOrder(sku: string, user: { id: string; name: string }): Promise<FollowOutcome> {
  const key = sku.trim().toUpperCase();
  const before = following.get(key);
  const run = (async () => {
    if (before) await before.catch(() => undefined);
    return followOnce(sku.trim(), user);
  })();
  following.set(key, run);
  try {
    return await run;
  } finally {
    if (following.get(key) === run) following.delete(key);
  }
}

async function followOnce(sku: string, user: { id: string; name: string }): Promise<FollowOutcome> {
  const none: FollowOutcome = { status: "none", detail: null };
  if (!markettimeInventoryConfigured()) return none;
  const item = (await listMarketTimeItems()).find((i) => i.itemNumber.trim().toUpperCase() === sku.toUpperCase());
  if (!item) return none;
  const start = await held(item);
  if (!start[0]?.url) return none; // no main image there: nothing to put in order
  if (start.some((h) => !h.hash)) {
    return { status: "held", detail: "One of MarketTime's images couldn't be read, so its photos weren't put in the new order. Click Update MarketTime's photos to send them." };
  }

  const mine = await loadFmgPhotos(sku);
  const hashes = await Promise.all(mine.map((p) => download(p.url).then((f) => f.hash, () => "")));
  const onSite = new Set(start.map((h) => h.hash));
  const use: { id: string; hash: string }[] = [];
  mine.forEach((p, n) => {
    const hash = hashes[n];
    if (hash && onSite.has(hash) && !use.some((u) => u.hash === hash)) use.push({ id: p.id, hash });
  });
  if (use.length !== start.length) {
    const other = start.length - use.length;
    return {
      status: "held",
      detail: `MarketTime shows ${other === 1 ? "a photo that isn't" : `${other} photos that aren't`} one of this product's photos, so its photos weren't put in the new order. Click Update MarketTime's photos to send them.`,
    };
  }
  if (use.map((u) => u.hash).join() === start.map((h) => h.hash).join()) return none;
  const done = await setMarketTimePhotos({ sku, use: use.map((u) => u.id), user });
  return { status: done.status === "ok" ? "ok" : "check", detail: done.detail ?? null };
}

/** Put the item's images back to how they were before a set. */
export async function undoMarketTimePhotoSet(row: PushLogRow & { listing_ref: ListingRef }, user: { id: string; name: string }): Promise<PushOutcome> {
  if (row.site !== "markettime" || !("recordID" in row.listing_ref)) throw new Error("The log entry doesn't say which listing it was.");
  const change = (row.changes as unknown as MtPhotoSetChange[])[0];
  const item = await getMarketTimeItem(row.listing_ref.recordID);
  if (!item) throw new Error("That item is no longer on MarketTime.");
  const start = await held(item);
  if (start.map((h) => h.hash).join() !== change.after.join()) {
    throw new Error("MarketTime's photos have been changed since this was done, so putting the earlier ones back would overwrite newer work. Nothing was changed.");
  }
  // The earlier image for each place: still there (same fingerprint), or FMG's saved copy.
  const wanted: (Wanted | null)[] = change.before.map((b, n) => {
    if (start[n]?.hash === b.hash) return { url: start[n].url, hash: b.hash };
    if (b.copy) return { url: b.copy, hash: b.hash };
    if (n === 0) return null; // there was no main image before; MarketTime can't be left without one from here
    throw new Error("One of the earlier photos has no saved copy, so they can't be put back from here.");
  });
  if (!wanted.length) wanted.push(null);
  const undo: ImageChange = { field: "image", label: "Photos put back", kind: "image", from: null, to: change.to, set: true };
  const logId = await startLog({
    user_id: user.id,
    user_name: user.name,
    site: row.site,
    sku: row.sku,
    product: row.product,
    listing_ref: row.listing_ref,
    listing_title: row.listing_title,
    undo_of: row.id,
    changes: [undo],
  });
  try {
    const r = await arrange(item, start, wanted);
    if (wanted[0] === null) r.notes.push("MarketTime had no main image before, and FMG can't remove one. Take it off on MarketTime.");
    const done = await outcome(logId, r.notes);
    await supabaseServer.from("marketplace_push_log").update({ undone_at: new Date().toISOString(), undone_by: user.name }).eq("id", row.id);
    return done;
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    await finishLog(logId, { status: "failed", detail });
    throw new Error(`MarketTime didn't take it: ${detail}`);
  } finally {
    forgetMarketplaceCompare();
  }
}
