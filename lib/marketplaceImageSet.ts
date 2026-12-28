/**
 * Set a Faire listing's whole photo list from FMG, in one go:
 *
 *   1. the product's own photos (the ones Sassy and Natural Inspirations
 *      show), in FMG's order, first;
 *   2. then any photos already on the listing that the person chose to KEEP;
 *   3. every other photo on the listing is REMOVED.
 *
 * FMG's photos are the assumed set. A photo FMG put on the listing earlier is
 * recognised from the push log and reused, not uploaded twice. Photos FMG
 * didn't put there can't be matched to FMG's files (Faire re-encodes what it
 * is given), so they are either kept or removed.
 *
 * A KEPT photo is also saved onto the product (Blake, 2026-12-05): Faire's copy
 * is downloaded and added to the product's photos through the same store as
 * every upload (lib/images/registry.ts: fingerprinted, optimized, described by
 * Sage), as an "other" photo, so it sorts after the ones already there. The log
 * remembers which Faire image it is, so from then on it is one of the
 * product's own photos here and is never offered or sent twice. It is Faire's
 * re-encoded copy, not the original file. Undoing the set leaves it on the product.
 *
 * Order of work, so a failure never leaves the listing short:
 *   - every photo about to be removed is first copied into FMG's storage;
 *   - the log row is written before Faire is touched;
 *   - new photos are added one at a time, then the order is set, each read back;
 *   - only when the new ones are there, in order, are the unwanted ones deleted.
 * Undo puts the earlier list back: removed photos return from the saved
 * copies, added ones are deleted, the order and tags are restored.
 *
 * MarketTime is not handled here: lib/marketplaceImageSetMt.ts sets its main
 * image and extra images.
 */
import { supabaseServer } from "@/lib/supabaseServer";
import { faireHitsBySku, forgetMarketplaceCompare } from "@/lib/marketplaceCompare";
import { deleteFaireProductImage, faireInventoryConfigured, getFaireProductRaw, listFaireProductsRaw, patchFaireProduct } from "@/lib/faireInventory";
import { loadFmgPhotos } from "@/lib/marketplacePhotos";
import { finishLog, startLog, type ListingRef, type PushLogRow, type PushOutcome } from "@/lib/marketplacePush";
import { IMAGE_MAX_BYTES, download, faireImages, faireUntil, outcome, saveCopy, type FaireImage, type ImageChange } from "@/lib/marketplaceImagePush";
import type { FollowOutcome } from "@/lib/marketplaceImageSetMt";
import { PRODUCT_BUCKET, describeAndSave, linkToProduct, productInfo, productNaming, storeImage } from "@/lib/images/registry";

type Rec = Record<string, unknown>;

/** One photo of the listing as it stood before a set. `copy` is FMG's saved copy of a removed one. */
type Before = { id: string; url: string; sequence: number; tags: string[]; copy?: string };
/**
 * One photo of the listing after a set, in order. `fmg` is the FMG photo it
 * came from, or, with `saved`, the product photo made from it when it was kept.
 */
type After = { id: string; fmg?: string; saved?: true };

export type PhotoSetChange = ImageChange & { set: true; before: Before[]; after: After[]; added: number; kept: number; removed: number; saved?: number };

/** A slot in the list we want: an image already on the listing, or a URL for Faire to fetch. */
type Wanted = { id?: string; url?: string; fmg?: string; tags?: string[] };

const LOG = "marketplace_push_log";

/**
 * Faire image id → the FMG photo URL it was made from, read from the push log
 * (single adds and earlier sets that weren't undone). Later rows win.
 */
export async function knownFaireMatches(sku: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const { data } = await supabaseServer
    .from(LOG)
    .select("changes, status, undo_of, undone_at, created_at")
    .eq("site", "faire")
    .eq("sku", sku.trim())
    .order("created_at", { ascending: true })
    .limit(200);
  for (const row of (data ?? []) as { changes: unknown; status: string; undo_of: string | null; undone_at: string | null }[]) {
    if (row.undo_of || (row.status !== "ok" && row.status !== "check")) continue;
    for (const c of (Array.isArray(row.changes) ? row.changes : []) as Partial<PhotoSetChange>[]) {
      if (c.kind !== "image") continue;
      // A kept photo saved onto the product stays on both sides when the set is
      // undone, so that match holds either way.
      if (c.set) for (const a of c.after ?? []) if (a.fmg && (a.saved || !row.undone_at)) out.set(a.id, a.fmg);
      if (row.undone_at) continue;
      if (!c.set && c.siteImageId && c.to) out.set(c.siteImageId, c.to);
    }
  }
  return out;
}

/**
 * A photo that is removed and later put back comes back under a NEW Faire id.
 * Earlier log rows for the listing still name the old id, which would make
 * their own undo think the listing had been changed by someone else. Rewrite
 * the old id to the new one in every row that can still be undone.
 */
async function renameImages(sku: string, renamed: Map<string, string>): Promise<void> {
  if (!renamed.size) return;
  const { data } = await supabaseServer.from(LOG).select("id, changes").eq("site", "faire").eq("sku", sku).is("undone_at", null).is("undo_of", null).limit(200);
  const swap = (id: string) => renamed.get(id) ?? id;
  for (const row of (data ?? []) as { id: string; changes: unknown }[]) {
    const changes = (Array.isArray(row.changes) ? row.changes : []) as Partial<PhotoSetChange>[];
    if (!changes.some((c) => c.kind === "image")) continue;
    const next = changes.map((c) => ({
      ...c,
      ...(c.siteImageId ? { siteImageId: swap(c.siteImageId) } : {}),
      ...(c.before ? { before: c.before.map((b) => ({ ...b, id: swap(b.id) })) } : {}),
      ...(c.after ? { after: c.after.map((a) => ({ ...a, id: swap(a.id) })) } : {}),
    }));
    if (JSON.stringify(next) !== JSON.stringify(changes)) await supabaseServer.from(LOG).update({ changes: next }).eq("id", row.id);
  }
}

/** Faire shows the first photo as the hero; the rest keep their own tags. */
const tagsAt = (position: number, own: string[] | undefined): string[] => {
  if (position === 0) return ["Hero"];
  const rest = (own ?? []).filter((t) => t !== "Hero");
  return rest.length ? rest : ["Product"];
};

/**
 * Make the listing's photos exactly `wanted`, in that order. Three steps, in
 * this order so the listing is never left short:
 *   1. ADD the new photos, one at a time. One at a time because that is the
 *      only sure way to know which id Faire gave which photo: sent a URL it has
 *      seen before, Faire can hand back the old image, in its old position.
 *   2. ORDER every photo (the wanted ones first, the ones about to go last)
 *      and set the hero, in a separate call, and read it back.
 *   3. DELETE the unwanted ones.
 * Returns the final list and the id each wanted slot ended up as.
 */
async function arrange(productId: string, before: FaireImage[], wanted: Wanted[]): Promise<{ after: FaireImage[]; ids: (string | null)[]; notes: string[] }> {
  const notes: string[] = [];
  const keepIds = new Set(wanted.map((w) => w.id).filter((x): x is string => !!x));
  const remove = before.filter((i) => !keepIds.has(i.id));
  const asSent = (i: FaireImage, sequence: number, tags: string[]) => ({ id: i.id, url: i.url, sequence, tags });

  // 1. Add.
  let list = before;
  const ids: (string | null)[] = wanted.map((w) => w.id ?? null);
  for (let n = 0; n < wanted.length; n++) {
    const w = wanted[n];
    if (w.id) continue;
    const had = new Set(list.map((i) => i.id));
    const end = list.length ? Math.max(...list.map((i) => i.sequence)) + 1 : 0;
    await patchFaireProduct(productId, {
      images: [...list.map((i) => asSent(i, i.sequence, i.tags?.length ? i.tags : ["Product"])), { url: w.url, sequence: end, tags: [list.length ? "Product" : "Hero"] }],
    });
    list = await faireUntil(productId, (l) => l.some((i) => !had.has(i.id)));
    const added = list.filter((i) => !had.has(i.id));
    if (added.length !== 1) {
      // Nothing has been removed yet, so the listing still has everything it had.
      throw new Error(
        added.length
          ? `Faire shows ${added.length} new photos where one was sent, so nothing was removed. Look at the listing on Faire.`
          : "Faire accepted a new photo but isn't showing it, so nothing was removed. Look at the listing on Faire, then try again.",
      );
    }
    ids[n] = added[0].id;
  }

  // 2. Order.
  const byId = new Map(list.map((i) => [i.id, i]));
  const order = [...(ids as string[]), ...remove.map((i) => i.id)];
  const inOrder = (l: FaireImage[]) => l.map((i) => i.id).join() === order.join();
  const heroFirst = (l: FaireImage[]) => (l[0]?.tags ?? []).includes("Hero") && l.slice(1).every((i) => !(i.tags ?? []).includes("Hero"));
  if (!inOrder(list) || !heroFirst(list) || wanted.some((w) => w.tags)) {
    await patchFaireProduct(productId, {
      images: order.map((id, n) => asSent(byId.get(id)!, n, n < wanted.length ? (wanted[n].tags ?? tagsAt(n, byId.get(id)!.tags)) : tagsAt(1, byId.get(id)!.tags))),
    });
    list = await faireUntil(productId, (l) => inOrder(l) && heroFirst(l));
    if (!inOrder(list)) {
      throw new Error("Faire didn't put the photos in the order that was sent, so nothing was removed. Look at the listing on Faire, then try again.");
    }
  }

  // 3. Delete.
  for (const i of remove) await deleteFaireProductImage(productId, i.id);
  const gone = new Set(remove.map((i) => i.id));
  const after = await faireUntil(productId, (l) => !l.some((i) => gone.has(i.id)));
  if (after.some((i) => gone.has(i.id))) notes.push("Faire accepted the removals but still shows some of those photos. Check again in a minute.");
  if (after.filter((i) => !gone.has(i.id)).map((i) => i.id).join() !== ids.join()) notes.push("The photos on the listing aren't in the order that was sent. Look at the listing on Faire.");
  return { after, ids, notes };
}

async function checkedUrl(url: string): Promise<void> {
  const file = await download(url);
  if (!["image/jpeg", "image/png"].includes(file.type)) throw new Error(`Only JPEG and PNG photos are sent. One of these is ${file.type || "an unknown type"}.`);
  if (file.buf.length > IMAGE_MAX_BYTES) throw new Error(`One of these photos is ${Math.round(file.buf.length / 1024 / 1024)} MB. The most we send is 20 MB.`);
}

/**
 * Save Faire's copy of a kept photo onto the product. Returns the product
 * photo's public URL, the same one loadFmgPhotos gives for it.
 */
async function saveOntoProduct(part: string, image: FaireImage, userId: string): Promise<{ url: string; describe: () => Promise<unknown> }> {
  const p = await productInfo(part);
  if (!p) throw new Error(`${part} isn't a product in FMG.`);
  const file = await download(image.url);
  if (!file.type.startsWith("image/")) throw new Error(`Faire sent ${file.type || "an unknown type"}, not a picture.`);
  const { baseName, ctx } = productNaming(p, "other");
  const stored = await storeImage({ bytes: file.buf, contentType: file.type, bucket: PRODUCT_BUCKET, dir: `inventory_products/${part}/other`, baseName });
  await linkToProduct(part, stored.path, "other", userId);
  return { url: stored.url, describe: () => (stored.deduped ? Promise.resolve() : describeAndSave(PRODUCT_BUCKET, stored.path, stored.data, ctx)) };
}

export async function setFairePhotos(input: {
  sku: string;
  /** FMG photos (media_kit_assets ids) to show. They go first, in FMG's order. */
  use: string[];
  /**
   * Ids of photos already on the listing to keep. They go after FMG's, in the
   * order they are in now, and each is saved onto the product (see the top).
   */
  keep: string[];
  /** Listing setup may only fill an empty draft on the reviewed product and option. */
  emptyDraft?: { productId: string; variantId: string };
  user: { id: string; name: string };
  /** scripts/marketplace-image-set-test.ts only: a listing by its site id, and photo URLs standing in for FMG's. */
  testTarget?: { ref: ListingRef; photoUrls: string[] };
}): Promise<PushOutcome> {
  if (!faireInventoryConfigured()) throw new Error("Faire isn't connected.");
  const t = input.testTarget;
  const sku = input.sku.trim();

  let productId: string;
  let variantId: string;
  if (input.emptyDraft) ({ productId, variantId } = input.emptyDraft);
  else if (t && "productId" in t.ref) ({ productId, variantId } = t.ref);
  else {
    const hit = faireHitsBySku(await listFaireProductsRaw()).get(sku.toUpperCase())?.[0];
    if (!hit) throw new Error(`${sku} isn't listed on Faire. This only updates listings that already exist.`);
    productId = String(hit.product.id);
    variantId = String(hit.variant.id);
  }
  const product = await getFaireProductRaw(productId);
  const shared = (Array.isArray(product.variants) ? (product.variants as Rec[]) : []).filter((v) => typeof v.sku === "string" && v.sku.trim() && v.lifecycle_state !== "DELETED").length;
  if (shared > 1) throw new Error(`This Faire listing holds ${shared} products that share one set of photos, so its photos aren't set from one product here.`);

  const before = faireImages(product);
  if (input.emptyDraft) {
    const active = (product.variants as Rec[]).filter((v) => v.lifecycle_state !== "DELETED");
    if (product.id !== productId || !["DRAFT", "UNPUBLISHED"].includes(String(product.lifecycle_state))
      || active.length !== 1 || active[0].id !== variantId || String(active[0].sku).trim().toUpperCase() !== sku.toUpperCase()
      || !Array.isArray(product.images) || product.images.length || (Array.isArray(active[0].images) && active[0].images.length)) {
      throw new Error("The draft changed or has photos. Review them in Faire.");
    }
  }
  const onListing = new Set(before.map((i) => i.id));
  const fmgUrls = t ? t.photoUrls : (await loadFmgPhotos(sku)).filter((p) => input.use.includes(p.id)).map((p) => p.url);
  const known = await knownFaireMatches(sku);

  // 1. FMG's photos, reusing the ones FMG already put there.
  const wanted: Wanted[] = [];
  const taken = new Set<string>();
  for (const url of fmgUrls) {
    const have = before.find((i) => known.get(i.id) === url && !taken.has(i.id));
    if (have) {
      taken.add(have.id);
      wanted.push({ id: have.id, fmg: url });
    } else wanted.push({ url, fmg: url });
  }
  // 2. The site's photos the person kept, after FMG's, in their current order.
  for (const i of before) {
    if (input.keep.includes(i.id) && onListing.has(i.id) && !taken.has(i.id)) {
      taken.add(i.id);
      wanted.push({ id: i.id, ...(known.get(i.id) ? { fmg: known.get(i.id) } : {}) });
    }
  }
  if (!wanted.length) throw new Error("A listing needs at least one photo. Choose one to use or one to keep.");

  const removed = before.filter((i) => !taken.has(i.id));
  const fresh = wanted.filter((w) => !w.id);
  if (!fresh.length && !removed.length && wanted.map((w) => w.id).join() === before.map((i) => i.id).join()) {
    throw new Error("Faire already shows exactly these photos in this order.");
  }
  for (const w of fresh) await checkedUrl(w.url!);

  // Keep a copy of everything about to be removed, so it can come back.
  const beforeLog: Before[] = [];
  for (const i of before) {
    const gone = removed.some((r) => r.id === i.id);
    beforeLog.push({ id: i.id, url: i.url, sequence: i.sequence, tags: i.tags ?? [], ...(gone ? { copy: await saveCopy("faire", `${productId}-${i.id}`, i.url) } : {}) });
  }

  const counts = { added: fresh.length, kept: wanted.length - fresh.length, removed: removed.length };
  const words = [counts.added && `${counts.added} added`, counts.removed && `${counts.removed} removed`, counts.kept && `${counts.kept} kept`].filter(Boolean).join(", ");
  const change: PhotoSetChange = { field: "image", label: `Photos set (${words})`, kind: "image", set: true, from: null, to: fmgUrls[0] ?? "", before: beforeLog, after: [], ...counts };
  const logId = await startLog({
    user_id: input.user.id,
    user_name: input.user.name,
    site: "faire",
    sku,
    product: String(product.name ?? ""),
    listing_ref: { productId, variantId },
    listing_title: String(product.name ?? ""),
    changes: [change],
  });
  try {
    const r = await arrange(productId, before, wanted);
    const after: After[] = r.ids.map((id, n) => ({ id: id ?? "", ...(wanted[n].fmg ? { fmg: wanted[n].fmg } : {}) })).filter((a) => a.id);
    // Faire is done. Now the kept photos FMG doesn't have yet go onto the
    // product. A failure here leaves Faire right and is reported, not thrown.
    const describes: (() => Promise<unknown>)[] = [];
    let failed = 0;
    if (!t) {
      for (const a of after) {
        const image = a.fmg ? undefined : before.find((i) => i.id === a.id);
        if (!image) continue;
        try {
          const made = await saveOntoProduct(sku, image, input.user.id);
          a.fmg = made.url;
          a.saved = true;
          describes.push(made.describe);
        } catch (e) {
          failed++;
          console.error("[marketplace] kept Faire photo not saved onto the product", sku, image.id, e instanceof Error ? e.message : e);
        }
      }
    }
    const saved = after.filter((a) => a.saved).length;
    await finishLog(logId, { changes: [{ ...change, after, ...(saved ? { saved, label: `${change.label.slice(0, -1)}, ${saved} saved to the product)` } : {}) }] });
    // Titles and alt text, after everything that matters is recorded.
    await Promise.all(describes.map((d) => d().catch(() => undefined)));
    if (failed) r.notes.push(`Faire is updated, but ${failed} kept photo${failed === 1 ? "" : "s"} couldn't be saved to this product's photos. Untick and tick Keep, then update Faire again to retry.`);
    return await outcome(logId, r.notes);
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    await finishLog(logId, { status: "failed", detail });
    throw new Error(`Faire didn't take it: ${detail}`);
  } finally {
    forgetMarketplaceCompare();
  }
}

/** One at a time per product, so two quick drags can't race each other onto the listing. */
const following = new Map<string, Promise<FollowOutcome>>();

/**
 * After a product's photos are put in a new order in FMG: put the SAME photos
 * on Faire in that order (Blake, 2026-12-08). The first becomes the hero. The
 * Faire side of followMarketTimePhotoOrder.
 *
 * It only ever reorders. A photo on the listing is known to be one of the
 * product's from the push log (knownFaireMatches). When every photo on the
 * listing is one of the product's, they are put in FMG's order through
 * setFairePhotos (same log and undo; nothing is added, removed or uploaded).
 * When the listing has a photo FMG didn't put there, nothing is touched: it
 * would have to be kept or removed, and a person decides that with the button.
 * A listing shared by several products is left alone too.
 */
export async function followFairePhotoOrder(sku: string, user: { id: string; name: string }): Promise<FollowOutcome> {
  const key = sku.trim().toUpperCase();
  const earlier = following.get(key);
  const run = (async () => {
    if (earlier) await earlier.catch(() => undefined);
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
  if (!faireInventoryConfigured()) return none;
  const hit = faireHitsBySku(await listFaireProductsRaw()).get(sku.toUpperCase())?.[0];
  if (!hit) return none;
  const product = await getFaireProductRaw(String(hit.product.id));
  const shared = (Array.isArray(product.variants) ? (product.variants as Rec[]) : []).filter((v) => typeof v.sku === "string" && v.sku.trim() && v.lifecycle_state !== "DELETED").length;
  if (shared > 1) return none;
  const before = faireImages(product);
  if (!before.length) return none;

  const [mine, known] = await Promise.all([loadFmgPhotos(sku), knownFaireMatches(sku)]);
  const taken = new Set<string>();
  const use: string[] = [];
  const order: string[] = [];
  for (const p of mine) {
    const have = before.find((i) => known.get(i.id) === p.url && !taken.has(i.id));
    if (!have) continue;
    taken.add(have.id);
    use.push(p.id);
    order.push(have.id);
  }
  if (order.length !== before.length) {
    const other = before.length - order.length;
    return {
      status: "held",
      detail: `Faire shows ${other === 1 ? "a photo that isn't" : `${other} photos that aren't`} one of this product's photos, so its photos weren't put in the new order. Click Update Faire's photos to set them.`,
    };
  }
  if (order.join() === before.map((i) => i.id).join()) return none;
  const done = await setFairePhotos({ sku, use, keep: [], user });
  return { status: done.status === "ok" ? "ok" : "check", detail: done.detail ?? null };
}

/** Put the listing's photos back to how they were before a set. */
export async function undoPhotoSet(row: PushLogRow & { listing_ref: ListingRef }, user: { id: string; name: string }): Promise<PushOutcome> {
  if (row.site !== "faire" || !("productId" in row.listing_ref)) throw new Error("The log entry doesn't say which listing it was.");
  const change = (row.changes as unknown as PhotoSetChange[])[0];
  const productId = row.listing_ref.productId;
  const current = faireImages(await getFaireProductRaw(productId));
  // The same photos must be there (their order alone doesn't matter: it is about to be put back).
  const sorted = (l: string[]) => [...l].sort().join();
  if (sorted(current.map((i) => i.id)) !== sorted(change.after.map((a) => a.id))) {
    throw new Error("The listing's photos have been changed since this was done, so putting the earlier ones back would overwrite newer work. Nothing was changed.");
  }
  const here = new Set(current.map((i) => i.id));
  const wanted: Wanted[] = [];
  const earlier = [...change.before].sort((x, y) => x.sequence - y.sequence);
  for (const b of earlier) {
    if (here.has(b.id)) wanted.push({ id: b.id, tags: b.tags });
    else if (b.copy) wanted.push({ url: b.copy, tags: b.tags });
    else throw new Error("One of the removed photos has no saved copy, so the earlier photos can't be put back from here.");
  }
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
    const r = await arrange(productId, current, wanted);
    const done = await outcome(logId, r.notes);
    await supabaseServer.from(LOG).update({ undone_at: new Date().toISOString(), undone_by: user.name }).eq("id", row.id);
    // The photos that came back have new ids: keep the older rows pointing at them.
    const renamed = new Map<string, string>();
    earlier.forEach((b, n) => {
      const now = r.ids[n];
      if (now && now !== b.id) renamed.set(b.id, now);
    });
    await renameImages(row.sku, renamed);
    return done;
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    await finishLog(logId, { status: "failed", detail });
    throw new Error(`Faire didn't take it: ${detail}`);
  } finally {
    forgetMarketplaceCompare();
  }
}
