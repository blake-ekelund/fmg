/**
 * Put a product on MarketTime or Faire, switch its listing on, or take it
 * down. The rules are in lib/marketplaceListingRules.ts; changing what an
 * existing listing SAYS stays in lib/marketplacePush.ts.
 *
 * Everything here is one person's click on the Marketplaces tab. Like a push:
 * logged before the site is touched, read back after. Taking a listing down
 * hides it, and it can go back up with its reviews. Listings are only deleted
 * by deleteListings, when the product itself is deleted (lib/productRemoval.ts).
 *
 * MarketTime is staged hidden. Faire defaults to a draft unless the reviewer
 * explicitly chooses to let Faire publish during creation.
 */
import { supabaseServer } from "@/lib/supabaseServer";
import { createClaim, duplicateResponse, previousCreates, previousProductId, refusedCreate } from "@/lib/marketplaceListingAttempts";
import { markettimeIdentity } from "@/lib/markettime";
import { faireHitsBySku, forgetMarketplaceCompare, listingDescription, loadFmg, plainText } from "@/lib/marketplaceCompare";
import {
  createFaireProduct,
  deleteFaireListing,
  faireInventoryConfigured,
  getFaireProductRaw,
  levelsForSkus,
  listFaireProductsRaw,
  loadPointBStock,
  pushInventoryByVariantIds,
  readFaireInventoryByVariantIds,
} from "@/lib/faireInventory";
import {
  createMarketTimeItem,
  getMarketTimeItem,
  listAllMarketTimeItems,
  markettimeInventoryConfigured,
  putMarketTimeItem,
  type MtItem,
} from "@/lib/markettimeInventory";
import { finishLog, startLog, type ListingRef, type LoggedChange } from "@/lib/marketplacePush";
import { MARKETTIME_EXTRA_IMAGES, loadFmgPhotos } from "@/lib/marketplacePhotos";
import { setFairePhotos } from "@/lib/marketplaceImageSet";
import { setMarketTimePhotos } from "@/lib/marketplaceImageSetMt";
import { markSent } from "@/lib/marketplaceLiveStore";
import { SITE_NAME, descriptionFor, landed, type PushField, type PushSite } from "@/lib/marketplacePushRules";
import {
  faireBody,
  faireState,
  LISTING_LABEL,
  listingProblems,
  listingWarnings,
  markettimeBody,
  markettimeState,
  markettimeSwitch,
  nameProblem,
  similarListings,
  type ListingChoice,
  type ListingReference,
  type ListingSource,
  type ListingState,
} from "@/lib/marketplaceListingRules";

type Rec = Record<string, unknown>;
type Who = { id: string; name: string };

/** One product on one site: where it stands, and if it isn't there, what a new listing would say. */
export type ListingRow = { sku: string; state: ListingState; title: string; blocked: string | null; plan: NewListingPlan | null; target: string | null; instruction?: string; untracked?: boolean };
export type NewListingPlan = {
  name: string;
  problems: string[];
  warnings: string[];
  /** Faire only: the product types our listings already use, and the one to start with. */
  types?: { id: string; name: string }[];
  typeId?: string | null;
  /** The listing its type came from. */
  like?: string | null;
  sends: { label: string; value: string }[];
};
export type ListingOutcome = { state: ListingState; notes: string[] };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const upper = (s: unknown) => String(s ?? "").trim().toUpperCase();
const variantsOf = (p: Rec): Rec[] => (Array.isArray(p.variants) ? (p.variants as Rec[]) : []);

/* ── Reading ──────────────────────────────────────────────────────────── */

type Listed = { ref: ListingRef; state: ListingState; title: string; blocked: string | null };
type Read = { faire: Rec[]; markettime: MtItem[] };

async function readSite(site: PushSite): Promise<Read> {
  if (site === "markettime") {
    if (!markettimeInventoryConfigured()) throw new Error("MarketTime isn't connected.");
    return { faire: [], markettime: await listAllMarketTimeItems() };
  }
  if (!faireInventoryConfigured()) throw new Error("Faire isn't connected.");
  return { faire: await listFaireProductsRaw(), markettime: [] };
}

const targetId = (ref: ListingRef) => "recordID" in ref ? String(ref.recordID) : `${ref.productId}/${ref.variantId}`;
const changed = "The listing changed since review. Refresh and review the current record before trying again.";

function findListing(site: PushSite, read: Read, sku: string): Listed | null {
  const key = upper(sku);
  if (site === "markettime") {
    const matches = read.markettime.filter((i) => upper(i.itemNumber) === key);
    const active = matches.filter((i) => markettimeState(i) !== "deleted");
    const candidates = active.length ? active : matches;
    const mine = candidates[0];
    if (!mine) return null;
    const state = markettimeState(mine);
    return {
      ref: { recordID: mine.recordID }, state, title: String(mine.name ?? ""),
      blocked: candidates.length > 1 ? "Several MarketTime items match this number. Resolve them in MarketTime first."
        : mine.discontinued === true ? "MarketTime has it marked discontinued. Change that in MarketTime first." : null,
    };
  }
  // The comparison view ranks refills, but a write must have exactly one target.
  const hits = read.faire.flatMap((product) => variantsOf(product)
    .filter((v) => upper(v.sku) === key).map((variant) => ({ product, variant })));
  const active = hits.filter((h) => faireState(h.product) !== "none" && h.variant.lifecycle_state !== "DELETED");
  const hit = active[0] ?? hits[0];
  if (!hit) return null;
  const shared = variantsOf(hit.product).filter((v) => v.lifecycle_state !== "DELETED").length;
  return {
    ref: { productId: String(hit.product.id), variantId: String(hit.variant.id) },
    state: active.length ? faireState(hit.product) : "pending",
    title: String(hit.product.name ?? ""),
    blocked: !active.length ? "Faire has a deleted match. Check the original listing in Faire before reusing this SKU."
      : active.length > 1 ? "Several Faire listings match this SKU. Check the original and any refills in Faire."
      : shared > 1 ? "This Faire listing shares photos across variants. Manage it in Faire."
      : !hit.product.id || !hit.variant.id ? "Faire hasn't returned both listing IDs. Refresh before continuing."
      : hit.product.lifecycle_state === "PUBLISHED" ? "Live. Manage visibility in Faire."
      : !["DRAFT", "UNPUBLISHED"].includes(String(hit.product.lifecycle_state)) ? "Check the product status in Faire." : null,
  };
}

type Lookup = { listed?: Listed; pending?: string; rejectedId?: string };

/** Never mistake a delayed catalog page for a missing listing. The only fallback
 * is the original record by ID. A stale ID can stop a write, never redirect it. */
async function lookup(site: PushSite, read: Read, skus: string[]): Promise<Map<string, Lookup>> {
  const found = new Map<string, Lookup>();
  for (const sku of skus) {
    const listed = findListing(site, read, sku);
    if (listed) found.set(sku, { listed });
  }
  const missing = skus.filter((s) => !found.has(s));
  const attempts = await previousCreates(site, missing);
  for (const sku of missing) {
    const a = attempts.get(upper(sku));
    const productId = a && previousProductId(a);
    const recordID = a?.listing_ref.recordID;
    if (!a || (!recordID && !productId && a.status === "failed" && refusedCreate(a.detail ?? ""))) {
      found.set(sku, { rejectedId: a?.id });
      continue;
    }
    const remoteId = site === "faire" ? productId : recordID;
    let listed: Listed | null = null;
    if (site === "faire" && productId) {
      const product = await getFaireProductRaw(productId).catch(() => null);
      if (product?.id === productId) listed = findListing(site, { faire: [product], markettime: [] }, sku);
      if (listed && "variantId" in listed.ref && a.listing_ref.variantId && a.listing_ref.variantId !== listed.ref.variantId) listed = null;
    } else if (site === "markettime" && recordID) {
      const item = await getMarketTimeItem(recordID).catch(() => null);
      if (item?.recordID === recordID) listed = findListing(site, { faire: [], markettime: [item] }, sku);
    }
    const why = duplicateResponse(a.detail ?? "") ? "reported a duplicate" : "has an earlier creation request";
    found.set(sku, listed ? { listed } : {
      pending: `${SITE_NAME[site]} ${why}${remoteId ? " for " + remoteId : ""}. Refresh or check the original on the site. No new listing will be sent.`,
    });
  }
  return found;
}

async function stockFor(skus: string[]): Promise<Map<string, number>> {
  const pointb = await loadPointBStock(supabaseServer).catch(() => null);
  const { levels } = await levelsForSkus(supabaseServer, skus, { pointb });
  return new Map(levels.map((l) => [upper(l.sku), l.on_hand_quantity]));
}

type Catalog = { fmg: Awaited<ReturnType<typeof loadFmg>>; stock: Map<string, number> };
async function loadCatalog(skus: string[]): Promise<Catalog> {
  const [fmg, stock] = await Promise.all([loadFmg(), stockFor(skus).catch(() => new Map<string, number>())]);
  return { fmg, stock };
}

function prepare(site: PushSite, sku: string, read: Read, { fmg, stock }: Catalog) {
  const f = fmg.get(upper(sku));
  if (!f) throw new Error(`FMG has no finished-good product ${sku}.`);
  const source: ListingSource = {
    sku: f.part,
    name: f.name,
    description: listingDescription(f,site) ?? null,
    short: f.short,
    wholesale: f.wholesale,
    retail: f.msrp,
    casePack: f.casePack,
    upc: f.upc,
    photos: f.photos,
    stock: stock.get(upper(f.part)) ?? null,
  };

  // Only live listings are worth copying the filing from or warning about.
  const hits = faireHitsBySku(read.faire);
  const listed =
    site === "faire"
      ? [...hits.entries()].filter(([, h]) => faireState(h[0].product) === "live").map(([sku, h]) => ({ sku: fmg.get(sku)?.part ?? sku, title: String(h[0].product.name ?? "") }))
      : read.markettime.filter((i) => markettimeState(i) === "live").map((i) => ({ sku: i.itemNumber.trim(), title: String(i.name ?? "") }));
  const similar = similarListings(
    { sku: f.part, name: f.name },
    listed.map((l) => ({ ...l, name: fmg.get(upper(l.sku))?.name ?? null })),
  );

  let reference: ListingReference | null = null;
  const types = new Map<string, string>();
  if (site === "faire") {
    for (const p of read.faire) {
      const t = p.taxonomy_type as Rec | undefined;
      if (typeof t?.id === "string" && typeof t.name === "string") types.set(t.id, t.name);
    }
    const hit = similar.like ? hits.get(upper(similar.like))?.[0] : undefined;
    const t = hit?.product.taxonomy_type as Rec | undefined;
    if (similar.like && hit) {
      reference = {
        sku: similar.like,
        ...(typeof t?.id === "string" ? { typeId: t.id, typeName: String(t.name ?? "") } : {}),
        ...(typeof hit.variant.tariff_code === "string" && hit.variant.tariff_code ? { tariffCode: hit.variant.tariff_code } : {}),
        ...(typeof hit.product.made_in_country === "string" && hit.product.made_in_country ? { madeIn: hit.product.made_in_country } : {}),
      };
    }
  }
  return { source, similar, reference, types };
}

/** Where these products stand on a site, and what a new listing would say for the ones not there. One read of the site for all of them; changes nothing. */
export async function planListings(site: PushSite, skus: string[]): Promise<ListingRow[]> {
  const read = await readSite(site);
  const found = await lookup(site, read, skus);
  const needed = skus.filter((sku) => {
    const { listed, pending } = found.get(sku)!;
    return !pending && !listed?.blocked && listed?.state !== "live";
  });
  const catalog = needed.length ? await loadCatalog(needed) : null;
  return skus.map((sku): ListingRow => {
    const { listed, pending } = found.get(sku)!;
    const row: ListingRow = { sku, state: listed?.state ?? (pending ? "pending" : "none"), title: listed?.title ?? "",
      blocked: pending ?? listed?.blocked ?? null, plan: null, target: listed ? targetId(listed.ref) : null };
    if (row.blocked || row.state === "live") return row;
    const product = catalog?.fmg.get(upper(sku));
    if (!product || product.archived) return { ...row, blocked: product ? "Restore this archived product in FMG first." : "Only finished goods can be listed." };
    row.untracked = !catalog!.stock.has(upper(sku));
    if (listed) {
      row.instruction = site === "faire"
        ? "Reuse this Faire draft or hidden listing. Add FMG photos only if empty, then finish publishing in Faire."
        : row.state === "deleted"
          ? "Restore this exact item as hidden. Keep its details and existing photos. Review again to put it live."
          : "Reuse this item. FMG fills an empty photo set and checks prices before publishing.";
    } else {
      row.plan = newListingPlan(site, sku, read, catalog!);
    }
    return row;
  });
}

function newListingPlan(site: PushSite, sku: string, read: Read, catalog: Catalog): NewListingPlan {
  const { source: p, similar, reference, types } = prepare(site, sku, read, catalog);
  const usd = (v: number | null) => (v === null ? "—" : `$${v.toFixed(2)}`);
  return {
    name: p.name,
    problems: listingProblems(site, p),
    warnings: listingWarnings(site, p, similar.older),
    ...(site === "faire"
      ? {
          types: [...types].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
          typeId: reference?.typeId ?? null,
          like: reference?.typeId ? reference.sku : null,
        }
      : {}),
    sends: [
      { label: "Wholesale", value: usd(p.wholesale) },
      { label: "Retail", value: usd(p.retail) },
      { label: "Order in multiples of", value: p.casePack ? String(p.casePack) : "—" },
      { label: "UPC", value: p.upc || "—" },
      { label: "Stock", value: p.stock === null ? "No count" : p.stock.toLocaleString("en-US") },
      { label: "Photos", value: String(site === "markettime" ? Math.min(p.photos, MARKETTIME_EXTRA_IMAGES + 1) : p.photos) },
      { label: "Description", value: descriptionFor(site, plainText(p.description)) || "—" },
    ],
  };
}

/* ── Writing ──────────────────────────────────────────────────────────── */

const WORD = LISTING_LABEL;
/** A log line for a listing as a whole. It isn't a field, so it can't be undone like one: the checklist is its undo. */
const listingChange = (label: string, from: ListingState, to: ListingState | "Out of stock" | "Deleted"): LoggedChange =>
  ({ field: "listing", label, kind: "text", from: WORD[from], to: to in WORD ? WORD[to as ListingState] : to }) as unknown as LoggedChange;

const logRow = (site: PushSite, sku: string, title: string, ref: ListingRef | Rec, change: LoggedChange, user: Who): Rec => ({
  user_id: user.id,
  user_name: user.name,
  site,
  sku,
  product: title,
  listing_ref: ref,
  listing_title: title,
  changes: [change],
});

/** Verify the original ID and SKU again before changing visibility or adding photos. */
async function exactMarketTime(recordID: number, sku: string): Promise<MtItem> {
  const item = await getMarketTimeItem(recordID);
  if (!item || item.recordID !== recordID || upper(item.itemNumber) !== upper(sku) || item.discontinued === true) throw new Error(changed);
  return item;
}

type Verified = {
  ref: ListingRef; state: ListingState; description: string; wholesale: number; retail: number;
  upc: string; photos: boolean; warnings: string[];
};

async function verify(ref: ListingRef, sku: string): Promise<Verified> {
  if ("recordID" in ref) {
    const item = await exactMarketTime(ref.recordID, sku);
    return { ref, state: markettimeState(item), description: String(item.description ?? ""),
      wholesale: Number(item.unitPrice), retail: Number(item.retailPrice), upc: String(item.upc1 ?? ""),
      photos: !!item.primaryImageUrl || String(item.hasImage) === "1" || item.hasImage === true, warnings: [] };
  }
  const product = await getFaireProductRaw(ref.productId);
  const variants = variantsOf(product).filter((v) => v.lifecycle_state !== "DELETED");
  const variant = variants[0];
  if (product.id !== ref.productId || !["DRAFT", "UNPUBLISHED", "PUBLISHED"].includes(String(product.lifecycle_state))
    || variants.length !== 1 || !variant.id || upper(variant.sku) !== upper(sku)
    || (ref.variantId && ref.variantId !== variant.id)) throw new Error(changed);
  const prices = Array.isArray(variant.prices) ? variant.prices as Rec[] : [];
  const price = prices.find((v) => (v.geo_constraint as Rec)?.country === "USA") ?? prices[0];
  const cents = (v: unknown) => Number((v as Rec | undefined)?.amount_minor) / 100;
  const warnings = Array.isArray(product.publication_warnings) ? product.publication_warnings : [];
  return {
    ref: { productId: ref.productId, variantId: String(variant.id) }, state: faireState(product),
    description: String(product.description ?? ""), wholesale: cents(price?.wholesale_price), retail: cents(price?.retail_price),
    upc: String(variant.gtin ?? ""), photos: Array.isArray(product.images) && product.images.length > 0,
    warnings: warnings.map((w) => "Faire: " + (typeof w === "string" ? w : String(w?.message ?? w?.code ?? "Check publication warnings on the draft."))),
  };
}

/** Only reads are retried. A newly created Faire draft can briefly return 404. */
async function verifyCreated(ref: ListingRef, sku: string): Promise<Verified> {
  for (let i = 0; ; i++) {
    try {
      return await verify(ref, sku);
    } catch (e) {
      if (i >= 4 || !/\b404\b/.test(message(e))) throw e;
      await sleep(750 * 2 ** i);
    }
  }
}

function checkBarcode(p: ListingSource, got: Verified) {
  const digits = (v: string) => v.replace(/\D/g, "").replace(/^0+/, "");
  if (p.upc && got.upc && digits(p.upc) !== digits(got.upc)) throw new Error("This listing has a different barcode. Confirm its identity on the site first.");
}

/** Fill only a completely empty set. Photo writers recheck both ID and emptiness
 * immediately before their own writes. Never replace a merchant's existing photos. */
async function fillPhotos(got: Verified, sku: string, user: Who): Promise<string[]> {
  if (got.photos || got.state !== "hidden") return [];
  try {
    const use = (await loadFmgPhotos(sku)).map((p) => p.id);
    if (!use.length) return ["No photos on file. Add photos in FMG, then review this listing again."];
    const ref = got.ref;
    const result = "recordID" in ref
      ? await setMarketTimePhotos({ sku, use: use.slice(0, MARKETTIME_EXTRA_IMAGES + 1), user, emptyRecord: ref.recordID })
      : await setFairePhotos({ sku, use, keep: [], user, emptyDraft: ref });
    return result.status === "ok" ? [] : [result.detail ?? "Check the photos on the listing."];
  } catch (e) {
    return [`Check the photos on the existing listing. ${message(e)}`];
  }
}

function verifyContent(site: PushSite, p: ListingSource, got: Verified): string[] {
  const notes = [...got.warnings];
  if (!landed({ kind: "text" }, descriptionFor(site, plainText(p.description)), got.description)) notes.push("Check the description against FMG.");
  if (!landed({ kind: "money" }, p.wholesale, got.wholesale) || !landed({ kind: "money" }, p.retail, got.retail)) notes.push("Check the wholesale and retail prices against FMG.");
  if (p.upc && !got.upc) notes.push("Check the missing barcode on the listing.");
  return notes;
}

async function changeMarketTime(sku: string, ref: { recordID: number }, from: ListingState, title: string, live: boolean, user: Who): Promise<ListingOutcome> {
  const restoring = from === "deleted";
  const want = live ? "live" : "hidden";
  const change = listingChange(restoring ? "Restored hidden" : live ? "Put live" : "Taken down", from, want);
  const item = await exactMarketTime(ref.recordID, sku);
  if (markettimeState(item) !== from || (restoring && live)) throw new Error(changed);
  const logId = await startLog(logRow("markettime", sku, title, ref, change, user));
  try {
    await putMarketTimeItem(item, { ...markettimeSwitch(item, live), ...(restoring ? { recordDeleted: false } : {}) });
    let now = markettimeState(await exactMarketTime(ref.recordID, sku));
    for (let i = 0; i < 8 && now !== want; i++) {
      await sleep(2500);
      now = markettimeState(await exactMarketTime(ref.recordID, sku));
    }
    const notes = now === want ? [] : [`MarketTime item ${ref.recordID} still shows “${WORD[now]}”. Check it in MarketTime before continuing.`];
    await finishLog(logId, { status: notes.length ? "check" : "ok", detail: notes.join(" ") || null });
    return { state: now, notes };
  } catch (e) {
    const detail = `Check MarketTime item ${ref.recordID}${restoring ? " or ask MarketTime to restore that number" : ""}. No new item was requested. ${message(e)}`;
    await finishLog(logId, { status: "check", detail });
    throw new Error(detail);
  }
}

const finishInFaire = "Open the existing listing in Faire to check stock and finish publishing. Refresh FMG afterward.";

/** A recovery never issues a create, rewrites product copy or replaces an image. */
async function resumeListing(site: PushSite, listed: Listed, p: ListingSource, user: Who, allowUntracked: boolean): Promise<ListingOutcome> {
  const { ref, title } = listed;
  let got = await verify(ref, p.sku);
  if (got.state !== listed.state) throw new Error(changed);
  checkBarcode(p, got);
  const restored = got.state === "deleted";
  if (restored && "recordID" in ref) {
    const result = await changeMarketTime(p.sku, ref, "deleted", title, false, user);
    if (result.state !== "hidden") return result;
    got = await verify(ref, p.sku);
    checkBarcode(p, got);
  }
  if (got.state !== "hidden") throw new Error(changed);
  const notes = verifyContent(site, p, got);
  notes.push(...await fillPhotos(got, p.sku, user));
  if ("productId" in ref) return { state: "hidden", notes: [...notes, finishInFaire] };
  if (restored) return { state: "hidden", notes: [...notes, `Restored item ${ref.recordID}. Review again to put it live.`] };
  if (p.stock === null && !allowUntracked) notes.push("Confirm the missing stock count before publishing.");
  if (notes.length) return { state: "hidden", notes };
  return changeMarketTime(p.sku, ref, "hidden", title, true, user);
}

async function createListing(site: PushSite, read: Read, catalog: Catalog, input: ListingRequest, rejectedId?: string): Promise<ListingOutcome> {
  const { sku, choice, user } = input;
  if (!choice) throw new Error("Review the new listing first.");
  const { source: p, reference, types } = prepare(site, sku, read, catalog);
  const problem = nameProblem(site, choice.name) ?? listingProblems(site, p)[0];
  if (problem) throw new Error(problem);
  if (site === "faire" && !types.has(choice.typeId ?? "")) throw new Error("Choose a Faire product type.");

  // Direct Faire publication is available only on the original POST, with
  // explicit consent, known stock, and all photos included. Default to draft.
  const direct = site === "faire" && input.live && input.publishOnCreate === true;
  if (direct && (p.stock === null || p.stock <= 0)) throw new Error("Review the stock count or save a Faire draft first.");
  const photos = direct ? await loadFmgPhotos(p.sku) : [];
  if (direct && (!photos.length || photos.length !== p.photos)) throw new Error("The photos changed. Review the product again.");
  const title = choice.name.trim();
  const claim = createClaim(site, p.sku, rejectedId);
  const logId = await startLog({ id: claim, ...logRow(site, p.sku, title, {}, listingChange("Listing created", "none", direct ? "live" : "hidden"), user) });
  let ref: ListingRef | undefined;
  let got: Verified;
  const notes: string[] = [];
  try {
    if (site === "markettime") {
      const who = markettimeIdentity()?.who ?? "";
      const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
      ref = { recordID: await createMarketTimeItem(markettimeBody(p, choice, who, today)) };
    } else {
      const body = faireBody(p, choice, reference, `fmg-${claim}`);
      if (direct) {
        delete body.lifecycle_state;
        body.images = photos.map(({ url }, sequence) => ({ url, sequence, tags: [sequence ? "Product" : "Hero"] }));
      }
      const made = await createFaireProduct(body);
      ref = { productId: String(made.id), variantId: String(variantsOf(made)[0]?.id ?? "") };
    }
    // Commit the reference *before* any GET, including the very first one.
    if (!await finishLog(logId, { listing_ref: ref })) throw new Error("Couldn't save the listing ID.");
    got = await verifyCreated(ref, p.sku);
    ref = got.ref;
    checkBarcode(p, got);
    if (got.state !== "hidden" && got.state !== "live") throw new Error(changed);
  } catch (e) {
    const why = message(e);
    if (!ref && refusedCreate(why)) {
      await finishLog(logId, { status: "failed", detail: why });
      throw new Error(why);
    }
    // Duplicate or unknown result: reconcile, never retry the POST.
    if (!ref && duplicateResponse(why)) {
      const fresh = await readSite(site).catch(() => null);
      const match = fresh && findListing(site, fresh, p.sku);
      if (match && !match.blocked) ref = match.ref;
    }
    const detail = `${SITE_NAME[site]} ${ref ? "record " + targetId(ref) : "creation request"} needs verification. Refresh to recover the original. No second listing was sent. ${why}`;
    await finishLog(logId, { status: "check", detail, ...(ref ? { listing_ref: ref } : {}) });
    return { state: "pending", notes: [detail] };
  }
  notes.push(...verifyContent(site, p, got));
  if (got.state === "live" && !direct) notes.push("The site made this listing live immediately. Check it on the site.");
  if (direct && !got.photos) notes.push("Faire hasn't confirmed the photos. Check them before continuing.");
  if (!notes.length) {
    const sent: { field: PushField; value: string | number | null }[] = [
      { field: "description", value: descriptionFor(site, plainText(p.description)) },
      { field: "wholesale", value: p.wholesale },
      { field: "retail", value: p.retail },
      ...(p.upc ? [{ field: "upc" as const, value: p.upc }] : []),
    ];
    await markSent(site, p.sku, sent, user.name, true).catch(() => notes.push("Later edits need a manual push."));
  }
  if (!direct) notes.push(...await fillPhotos(got, p.sku, user));
  if (site === "faire" && got.state !== "live") notes.push(finishInFaire);
  if (site === "markettime" && input.live && p.stock === null && !input.allowUntracked) notes.push("Review the missing stock count before putting this item live.");
  await finishLog(logId, { listing_ref: ref, status: notes.length ? "check" : "ok", detail: notes.join(" ") || null,
    changes: [listingChange("Listing created", "none", got.state)] });
  if ("recordID" in ref && input.live && got.state === "hidden" && !notes.length) {
    return changeMarketTime(p.sku, ref, "hidden", title, true, user);
  }
  return { state: got.state, notes };
}

type ListingRequest = {
  site: PushSite; sku: string; live: boolean; seen: ListingState; user: Who;
  target?: string | null; choice?: ListingChoice; allowUntracked?: boolean; publishOnCreate?: boolean;
};

export async function setListing(input: ListingRequest): Promise<ListingOutcome> {
  const { site, sku, live, user } = input;
  try {
    const read = await readSite(site);
    const { listed, pending, rejectedId } = (await lookup(site, read, [sku])).get(sku)!;
    if (pending) throw new Error(pending);
    if ((listed?.state ?? "none") !== input.seen || (listed ? targetId(listed.ref) : null) !== (input.target ?? null)) throw new Error(changed);
    if (listed) {
      if (listed.blocked) throw new Error(listed.blocked);
      if (!live) {
        if (listed.state !== "live") return { state: listed.state, notes: [] };
        if (!("recordID" in listed.ref)) throw new Error("Manage visibility in Faire.");
        return await changeMarketTime(sku, listed.ref, listed.state, listed.title, false, user);
      }
      if (listed.state === "live") return { state: "live", notes: [] };
    }
    const catalog = await loadCatalog([sku]);
    const product = catalog.fmg.get(upper(sku));
    if (!product || product.archived) throw new Error("Only current finished goods can be published.");
    if (listed) {
      const { source } = prepare(site, sku, read, catalog);
      return await resumeListing(site, listed, source, user, input.allowUntracked === true);
    }
    return await createListing(site, read, catalog, input, rejectedId);
  } finally {
    forgetMarketplaceCompare();
  }
}

/* ── When the product itself is archived or deleted ───────────────────── */

/** One listing of a product. A SKU can have more than one (a Faire refill beside the original). */
type Holding = { site: PushSite; sku: string; title: string; state: ListingState; item?: MtItem; product?: Rec; variant?: Rec };
export type ListedOn = { site: PushSite; title: string; state: ListingState };
export type SiteReads = Partial<Record<PushSite, Read>>;
const BOTH: PushSite[] = ["markettime", "faire"];

/** Both sites, read once. A site that can't be read is reported, never taken as "not listed". */
export async function readSites(): Promise<{ reads: SiteReads; errors: Partial<Record<PushSite, string>> }> {
  const reads: SiteReads = {};
  const errors: Partial<Record<PushSite, string>> = {};
  await Promise.all(
    BOTH.map(async (site) => {
      try {
        reads[site] = await readSite(site);
      } catch (e) {
        errors[site] = `${SITE_NAME[site]} couldn't be read: ${message(e)}`;
      }
    }),
  );
  return { reads, errors };
}

function holdings(reads: SiteReads, sku: string): Holding[] {
  const key = upper(sku);
  const mt = (reads.markettime?.markettime ?? [])
    .filter((i) => upper(i.itemNumber) === key && markettimeState(i) !== "deleted")
    .map((item): Holding => ({ site: "markettime", sku, title: String(item.name ?? ""), state: markettimeState(item), item }));
  const faire = (reads.faire ? (faireHitsBySku(reads.faire.faire).get(key) ?? []) : [])
    .filter((h) => h.variant.lifecycle_state !== "DELETED")
    .map((h): Holding => ({ site: "faire", sku, title: String(h.product.name ?? ""), state: faireState(h.product), product: h.product, variant: h.variant }));
  return [...mt, ...faire];
}

export const listedOn = (reads: SiteReads, sku: string): ListedOn[] => holdings(reads, sku).map(({ site, title, state }) => ({ site, title, state }));

/** Try `check` a few times: both sites can take a moment to show a change. */
async function until(check: () => Promise<boolean>): Promise<boolean> {
  for (let i = 0; ; i++) {
    if (await check()) return true;
    if (i >= 5) return false;
    await sleep(2000);
  }
}

/** Run one logged change on each listing. Returns what went wrong; empty = all done. */
async function each(list: Holding[], label: "Archived" | "Deleted", user: Who, act: (h: Holding) => Promise<string | null>): Promise<string[]> {
  const problems: string[] = [];
  for (const h of list) {
    const ref: ListingRef = h.item ? { recordID: h.item.recordID } : { productId: String(h.product!.id), variantId: String(h.variant!.id) };
    const to = label === "Deleted" ? "Deleted" : h.site === "faire" ? "Out of stock" : "hidden";
    try {
      const logId = await startLog(logRow(h.site, h.sku, h.title, ref, listingChange(label, h.state, to), user));
      try {
        const problem = await act(h);
        await finishLog(logId, { status: problem ? "check" : "ok", detail: problem });
        if (problem) problems.push(problem);
      } catch (e) {
        await finishLog(logId, { status: "failed", detail: message(e) });
        throw e;
      }
    } catch (e) {
      problems.push(`${SITE_NAME[h.site]} didn't take it: ${message(e)}`);
    }
  }
  if (list.length) forgetMarketplaceCompare();
  return problems;
}

/**
 * Stop an archived product selling. MarketTime: not available, not shown.
 * Faire: out of stock, because its on/off state is read-only in its API and a
 * listing with none left reads "sales paused" (24 of 24, 2026-12-16). Faire
 * goes by variant, so other products on a shared listing keep selling. The
 * stock sync keeps it at nothing while the product is archived (archivedOffFaire).
 */
export function archiveListings(reads: SiteReads, sku: string, user: Who): Promise<string[]> {
  return each(holdings(reads, sku).filter((h) => h.state === "live"), "Archived", user, async (h) => {
    if (h.item) {
      const item = await getMarketTimeItem(h.item.recordID);
      if (!item) return null;
      await putMarketTimeItem(item, markettimeSwitch(item, false));
      return (await until(async () => markettimeState(await getMarketTimeItem(item.recordID)) !== "live")) ? null : "MarketTime took the change but still shows it as live.";
    }
    const id = String(h.variant!.id);
    const stock = async () => (await readFaireInventoryByVariantIds([id])).get(id);
    const committed = Math.max(0, (await stock())?.committed ?? 0);
    await pushInventoryByVariantIds([{ product_variant_id: id, on_hand_quantity: committed }], { confirm: true });
    const out = await until(async () => {
      const left = (await stock())?.available;
      return typeof left === "number" && left <= 0;
    });
    return out ? null : "Faire took the change but still shows stock for it.";
  });
}

/** Delete every listing of a product, hidden and discontinued ones too. This can't be undone from here. */
export function deleteListings(reads: SiteReads, sku: string, user: Who): Promise<string[]> {
  return each(holdings(reads, sku), "Deleted", user, async (h) => {
    if (h.item) {
      const item = await getMarketTimeItem(h.item.recordID);
      if (!item || markettimeState(item) === "deleted") return null;
      // Switched off in the same change, so it stops selling even if the delete isn't taken.
      await putMarketTimeItem(item, { ...markettimeSwitch(item, false), recordDeleted: true });
      return (await until(async () => ["none", "deleted"].includes(markettimeState(await getMarketTimeItem(item.recordID))))) ? null : "MarketTime still shows it after the delete.";
    }
    const productId = String(h.product!.id);
    const fresh = await getFaireProductRaw(productId);
    if (faireState(fresh) === "none") return null;
    const variantId = String(h.variant!.id);
    const left = variantsOf(fresh).filter((v) => v.lifecycle_state !== "DELETED");
    if (!left.some((v) => v.id === variantId)) return null;
    // Other products on the same listing keep it.
    await deleteFaireListing(productId, left.length > 1 ? variantId : undefined);
    const gone = await until(async () => {
      const now = await getFaireProductRaw(productId).catch((e) => {
        if (/\(404\)/.test(message(e))) return null;
        throw e;
      });
      return faireState(now) === "none" || !variantsOf(now!).some((v) => v.id === variantId && v.lifecycle_state !== "DELETED");
    });
    return gone ? null : "Faire still shows it after the delete.";
  });
}

/** SKUs that archiving took off Faire and that are still archived. The stock sync leaves these with none to sell. */
export async function archivedOffFaire(): Promise<Set<string>> {
  const { data: log, error } = await supabaseServer
    .from("marketplace_push_log")
    .select("sku")
    .eq("site", "faire")
    .neq("status", "failed")
    .contains("changes", JSON.stringify([{ field: "listing", label: "Archived" }]))
    .limit(1000);
  if (error) throw new Error(`Couldn't read which products are off Faire: ${error.message}`);
  const skus = [...new Set((log ?? []).map((r) => String((r as { sku: string }).sku)))];
  if (!skus.length) return new Set();
  const out = new Set<string>();
  for (let i = 0; i < skus.length; i += 100) {
    const { data, error: e2 } = await supabaseServer.from("inventory_products").select("part").eq("is_forecasted", false).in("part", skus.slice(i, i + 100));
    if (e2) throw new Error(`Couldn't read archived products: ${e2.message}`);
    for (const r of data ?? []) out.add(upper((r as { part: string }).part));
  }
  return out;
}
