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
 * A new listing goes: create hidden → read back → add photos → switch on. If
 * anything before the last step isn't clean, it stays hidden and says why.
 */
import { supabaseServer } from "@/lib/supabaseServer";
import { markettimeIdentity } from "@/lib/markettime";
import { faireHitsBySku, forgetMarketplaceCompare, loadFmg, plainText } from "@/lib/marketplaceCompare";
import {
  createFaireProduct,
  deleteFaireListing,
  faireInventoryConfigured,
  getFaireProductRaw,
  levelsForSkus,
  listFaireProductsRaw,
  loadPointBStock,
  patchFaireProduct,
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
export type ListingRow = { sku: string; state: ListingState; title: string; blocked: string | null; plan: NewListingPlan | null };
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
const skusOn = (p: Rec) => variantsOf(p).filter((v) => typeof v.sku === "string" && v.sku.trim() && v.lifecycle_state !== "DELETED");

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

function findListing(site: PushSite, read: Read, sku: string): Listed | null {
  const key = upper(sku);
  if (site === "markettime") {
    const mine = read.markettime
      .filter((i) => upper(i.itemNumber) === key && markettimeState(i) !== "none")
      .sort((a, b) => Number(markettimeState(a) === "ended") - Number(markettimeState(b) === "ended"))[0];
    if (!mine) return null;
    const state = markettimeState(mine);
    return {
      ref: { recordID: mine.recordID },
      state,
      title: String(mine.name ?? ""),
      blocked: state === "ended" ? "MarketTime has it marked discontinued. Change that in MarketTime first." : null,
    };
  }
  const hit = faireHitsBySku(read.faire).get(key)?.[0];
  if (!hit) return null;
  const shared = skusOn(hit.product).length;
  return {
    ref: { productId: String(hit.product.id), variantId: String(hit.variant.id) },
    state: faireState(hit.product),
    title: String(hit.product.name ?? ""),
    blocked: shared > 1 ? `This Faire listing holds ${shared} products, so switching it here would switch them all. Do it in Faire.` : null,
  };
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
    description: f.long,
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
  const found = new Map(skus.map((s) => [s, findListing(site, read, s)]));
  const missing = skus.filter((s) => !found.get(s));
  const catalog = missing.length ? await loadCatalog(missing) : null;
  return skus.map((sku) => {
    const mine = found.get(sku);
    if (mine) return { sku, state: mine.state, title: mine.title, blocked: mine.blocked, plan: null };
    if (!catalog!.fmg.has(upper(sku))) return { sku, state: "none", title: "", blocked: "Only finished goods can be listed.", plan: null };
    return { sku, state: "none", title: "", blocked: null, plan: newListingPlan(site, sku, read, catalog!) };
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

const WORD: Record<ListingState, string> = { none: "Not listed", hidden: "Hidden", live: "Live", ended: "Discontinued" };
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

async function stateOf(site: PushSite, ref: ListingRef): Promise<ListingState> {
  if ("recordID" in ref) return markettimeState(await getMarketTimeItem(ref.recordID));
  return faireState(await getFaireProductRaw(ref.productId));
}

/** Switch an existing listing on or off and wait for the site to show it. */
async function switchListing(site: PushSite, sku: string, listed: Listed, live: boolean, user: Who): Promise<ListingOutcome> {
  const want: ListingState = live ? "live" : "hidden";
  const logId = await startLog(logRow(site, sku, listed.title, listed.ref, listingChange(live ? "Put live" : "Taken down", listed.state, want), user));
  try {
    if ("recordID" in listed.ref) {
      const item = await getMarketTimeItem(listed.ref.recordID);
      if (!item) throw new Error("that item is no longer there.");
      await putMarketTimeItem(item, markettimeSwitch(item, live));
    } else {
      await patchFaireProduct(listed.ref.productId, { lifecycle_state: live ? "PUBLISHED" : "UNPUBLISHED" });
    }
    let now = await stateOf(site, listed.ref);
    for (let i = 0; i < 8 && now !== want; i++) {
      await sleep(2500);
      now = await stateOf(site, listed.ref);
    }
    const notes = now === want ? [] : [`${SITE_NAME[site]} took the change but still shows it as ${WORD[now].toLowerCase()}. Check it on ${SITE_NAME[site]}.`];
    await finishLog(logId, { status: notes.length ? "check" : "ok", detail: notes.join(" ") || null });
    return { state: now, notes };
  } catch (e) {
    await finishLog(logId, { status: "failed", detail: message(e) });
    throw new Error(`${SITE_NAME[site]} didn't take it: ${message(e)}`);
  }
}

/** The site may take a few seconds to list what was just created. */
async function addPhotos(site: PushSite, sku: string, user: Who): Promise<string[]> {
  const all = (await loadFmgPhotos(sku)).map((p) => p.id);
  const use = site === "markettime" ? all.slice(0, MARKETTIME_EXTRA_IMAGES + 1) : all;
  for (let i = 0; ; i++) {
    try {
      const r = site === "markettime" ? await setMarketTimePhotos({ sku, use, user }) : await setFairePhotos({ sku, use, keep: [], user });
      return r.status === "ok" ? [] : [r.detail ?? "The photos need a look."];
    } catch (e) {
      if (i < 5 && /isn't listed on/.test(message(e))) {
        await sleep(4000);
        continue;
      }
      return [`The photos didn't go on: ${message(e)}`];
    }
  }
}

async function createListing(site: PushSite, sku: string, read: Read, choice: ListingChoice, goLive: boolean, user: Who): Promise<ListingOutcome> {
  const { source: p, reference, types } = prepare(site, sku, read, await loadCatalog([sku]));
  const problem = nameProblem(site, choice.name) ?? listingProblems(site, p)[0];
  if (problem) throw new Error(problem);
  if (site === "faire" && !types.has(choice.typeId ?? "")) throw new Error("Choose a Faire product type.");

  const title = choice.name.trim();
  const logId = await startLog(logRow(site, p.sku, title, {}, listingChange("Listing created", "none", "hidden"), user));
  let ref: ListingRef | null = null;
  const notes: string[] = [];
  try {
    let got: { sku: string; description: string; wholesale: number; retail: number };
    if (site === "markettime") {
      const who = markettimeIdentity()?.who ?? "";
      const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
      const recordID = await createMarketTimeItem(markettimeBody(p, choice, who, today));
      ref = { recordID };
      await finishLog(logId, { listing_ref: ref });
      const item = await getMarketTimeItem(recordID);
      if (!item) throw new Error("it was created but couldn't be read back.");
      got = { sku: item.itemNumber, description: String(item.description ?? ""), wholesale: Number(item.unitPrice), retail: Number(item.retailPrice) };
    } else {
      // One token per product per day: a repeated click can't make two.
      const made = await createFaireProduct(faireBody(p, choice, reference, `fmg-${p.sku}-${new Date().toISOString().slice(0, 10)}`));
      const product = await getFaireProductRaw(String(made.id));
      const variant = variantsOf(product)[0];
      ref = { productId: String(made.id), variantId: String(variant?.id ?? "") };
      await finishLog(logId, { listing_ref: ref });
      if (!variant) throw new Error("it was created without its product option.");
      const price = (Array.isArray(variant.prices) ? (variant.prices as Rec[])[0] : undefined) ?? {};
      const cents = (v: unknown) => Number((v as Rec | undefined)?.amount_minor) / 100;
      got = { sku: String(variant.sku ?? ""), description: String(product.description ?? ""), wholesale: cents(price.wholesale_price), retail: cents(price.retail_price) };
    }
    if (upper(got.sku) !== upper(p.sku)) notes.push("It came back with a different part number.");
    if (!landed({ kind: "text" }, descriptionFor(site, plainText(p.description)), got.description)) notes.push("Its description didn't come back as sent.");
    if (!landed({ kind: "money" }, p.wholesale, got.wholesale) || !landed({ kind: "money" }, p.retail, got.retail)) notes.push("Its prices didn't come back as sent.");
    if ((await stateOf(site, ref)) === "live") notes.push(`${SITE_NAME[site]} made it live straight away, though we asked for it hidden.`);
  } catch (e) {
    await finishLog(logId, { status: "failed", detail: message(e) });
    throw new Error(
      ref
        ? `${SITE_NAME[site]} made the listing, but ${message(e)} Look at it on ${SITE_NAME[site]} before trying again.`
        : `${SITE_NAME[site]} didn't take it: ${message(e)}`,
    );
  }
  await finishLog(logId, { status: notes.length ? "check" : "ok", detail: notes.join(" ") || null });

  // FMG put these values there, so later saves keep them in step, like any push.
  const sent: { field: PushField; value: string | number | null }[] = [
    { field: "description", value: descriptionFor(site, plainText(p.description)) },
    { field: "wholesale", value: p.wholesale },
    { field: "retail", value: p.retail },
    ...(p.upc ? [{ field: "upc" as const, value: p.upc }] : []),
  ];
  if (!notes.length) await markSent(site, p.sku, sent, user.name, true).catch(() => notes.push("Later edits won't be sent on their own until you push once."));

  notes.push(...(await addPhotos(site, p.sku, user)));
  const state = await stateOf(site, ref);
  if (!goLive || state === "live") return { state, notes };
  if (notes.length) return { state, notes: [...notes, "It's still hidden. Fix this, then tick the box again to put it live."] };
  return switchListing(site, p.sku, { ref, state, title, blocked: null }, true, user);
}

/**
 * Make the product live on a site, or not. Creates the listing when there is
 * none. `seen` is the state the person was shown; if it has moved, nothing is
 * sent.
 */
export async function setListing(input: {
  site: PushSite;
  sku: string;
  live: boolean;
  seen: ListingState;
  /** For a new listing: its name and Faire type, and whether to leave it hidden. */
  choice?: ListingChoice;
  user: Who;
}): Promise<ListingOutcome> {
  const { site, live, user } = input;
  const read = await readSite(site);
  const mine = findListing(site, read, input.sku);
  const now = mine?.state ?? "none";
  if (now !== input.seen) throw new Error(`${SITE_NAME[site]} has changed since this page read it (it's now ${WORD[now].toLowerCase()}). Nothing was sent. Try again.`);
  try {
    if (mine) {
      if (mine.blocked) throw new Error(mine.blocked);
      if (now === (live ? "live" : "hidden")) return { state: now, notes: [] };
      return await switchListing(site, input.sku, mine, live, user);
    }
    if (!input.choice) throw new Error("Review the new listing first.");
    return await createListing(site, input.sku, read, input.choice, live, user);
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
    .filter((i) => upper(i.itemNumber) === key && markettimeState(i) !== "none")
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
      if (!item || markettimeState(item) === "none") return null;
      // Switched off in the same change, so it stops selling even if the delete isn't taken.
      await putMarketTimeItem(item, { ...markettimeSwitch(item, false), recordDeleted: true });
      return (await until(async () => markettimeState(await getMarketTimeItem(item.recordID)) === "none")) ? null : "MarketTime still shows it after the delete.";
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
