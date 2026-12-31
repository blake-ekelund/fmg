/**
 * Push one product's description and prices (and, to MarketTime, its UPC)
 * from FMG to its existing listing on MarketTime or Faire, with a log that
 * lets the push be undone.
 *
 * pushToListing is the push someone clicks, after a preview. The first time a
 * field is pushed that way it goes LIVE on that site; from then on a save of
 * that field is sent by pushLive (called only from lib/marketplaceLive.ts,
 * after a person's save, never on a schedule). Undoing a push turns live off
 * for its fields.
 *
 * Every push:
 *   1. reads the listing fresh and works out the plan (lib/marketplacePushRules.ts)
 *   2. refuses if the listing changed since the preview the person saw
 *   3. writes a log row BEFORE touching the site (no log, no push)
 *   4. writes only the chosen fields
 *   5. reads the listing back: the fields must hold what was sent, and nothing
 *      else on the listing may have moved
 *   6. records the outcome on the log row
 * Undo writes the logged "before" values back, and only if the listing still
 * holds what the push left there.
 */
import { supabaseServer } from "@/lib/supabaseServer";
import { faireHitsBySku, forgetMarketplaceCompare, listingDescription, loadFmg, plainText } from "@/lib/marketplaceCompare";
import {
  getMarketTimeItem,
  listMarketTimeItems,
  markettimeInventoryConfigured,
  putMarketTimeItem,
  unexpectedChanges,
  type MtItem,
} from "@/lib/markettimeInventory";
import {
  faireInventoryConfigured,
  getFaireProductRaw,
  listFaireProductsRaw,
  patchFaireProduct,
  patchFaireVariant,
  patchFaireVariantPrices,
} from "@/lib/faireInventory";
import {
  FIELD_LABEL,
  SITE_NAME,
  descriptionFor,
  landed,
  planLines,
  selectionProblem,
  type PlanLine,
  type PushField,
  type PushSite,
  type SiteValues,
} from "@/lib/marketplacePushRules";
import { markSent, turnOff } from "@/lib/marketplaceLiveStore";

export type ListingRef = { recordID: number } | { productId: string; variantId: string };

export type PushPlan = {
  separateDescription?: boolean;
  site: PushSite;
  sku: string;
  product: string;
  /** The listing's own title and state on the site. */
  title: string;
  status: string;
  ref: ListingRef;
  lines: PlanLine[];
  readAt: string;
};

export type LoggedChange = { field: PushField; label: string; kind: "text" | "money"; from: string | number | null; to: string | number | null };

export type PushLogRow = {
  id: string;
  created_at: string;
  user_name: string | null;
  site: PushSite;
  sku: string;
  product: string | null;
  listing_title: string | null;
  changes: LoggedChange[];
  status: "started" | "ok" | "check" | "failed";
  detail: string | null;
  undo_of: string | null;
  undone_at: string | null;
  undone_by: string | null;
  /** True for a live update (sent after a save), false or absent for a push someone clicked. */
  auto?: boolean;
};

export type PushOutcome = { status: "ok" | "check"; detail: string | null; log: PushLogRow | null };

type Rec = Record<string, unknown>;
type Values = Partial<Record<PushField, string | number>>;
type Target = { ref: ListingRef; title: string; status: string; now: SiteValues };

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* ── Reading a listing ────────────────────────────────────────────────── */

function mtTarget(item: MtItem): Target {
  return {
    ref: { recordID: item.recordID },
    title: String(item.name ?? ""),
    status: item.isAvailable === false ? "Not available" : item.showOnWebsite === false ? "Hidden from website" : "Available",
    now: {
      description: String(item.description ?? ""),
      wholesale: num(item.unitPrice),
      retail: num(item.retailPrice),
      upc: String(item.upc1 ?? ""),
      sharedBy: 1,
      priceRegions: 1,
      currency: "USD",
    },
  };
}

const FAIRE_STATE: Record<string, string> = { PUBLISHED: "Published", UNPUBLISHED: "Unpublished", DRAFT: "Draft" };
const variantsOf = (p: Rec): Rec[] => (Array.isArray(p.variants) ? (p.variants as Rec[]) : []);
const pricesOf = (v: Rec): Rec[] => (Array.isArray(v.prices) ? (v.prices as Rec[]) : []);
const minor = (price: unknown): number | null => {
  const n = num((price as Rec | undefined)?.amount_minor);
  return n === null ? null : n / 100;
};

function faireTarget(product: Rec, variantId: string): Target {
  const variant = variantsOf(product).find((v) => v.id === variantId);
  if (!variant) throw new Error("That product is no longer on the Faire listing.");
  const prices = pricesOf(variant);
  const first = prices[0] as Rec | undefined;
  return {
    ref: { productId: String(product.id), variantId },
    title: String(product.name ?? ""),
    status: FAIRE_STATE[String(product.lifecycle_state)] ?? String(product.lifecycle_state ?? ""),
    now: {
      description: String(product.description ?? ""),
      wholesale: minor(first?.wholesale_price),
      retail: minor(first?.retail_price),
      upc: String(variant.gtin ?? ""),
      sharedBy: variantsOf(product).filter((v) => typeof v.sku === "string" && v.sku.trim() && v.lifecycle_state !== "DELETED").length,
      priceRegions: prices.length,
      currency: first ? String((first.wholesale_price as Rec | undefined)?.currency ?? "") || null : null,
    },
  };
}

async function findTarget(site: PushSite, sku: string): Promise<Target | null> {
  const key = sku.trim().toUpperCase();
  if (site === "markettime") {
    if (!markettimeInventoryConfigured()) throw new Error("MarketTime isn't connected.");
    const item = (await listMarketTimeItems()).find((i) => i.itemNumber.trim().toUpperCase() === key);
    return item ? mtTarget(item) : null;
  }
  if (!faireInventoryConfigured()) throw new Error("Faire isn't connected.");
  const main = faireHitsBySku(await listFaireProductsRaw()).get(key)?.[0];
  return main ? faireTarget(main.product, String(main.variant.id)) : null;
}

async function readTarget(site: PushSite, ref: ListingRef): Promise<Target> {
  if (site === "markettime" && "recordID" in ref) {
    const item = await getMarketTimeItem(ref.recordID);
    if (!item) throw new Error("That item is no longer on MarketTime.");
    return mtTarget(item);
  }
  if (site === "faire" && "productId" in ref) return faireTarget(await getFaireProductRaw(ref.productId), ref.variantId);
  throw new Error("The log entry doesn't say which listing it was.");
}

/** What a push of this product to this site would change. Reads only. */
export async function buildPushPlan(site: PushSite, sku: string): Promise<PushPlan> {
  const f = (await loadFmg()).get(sku.trim().toUpperCase());
  if (!f) throw new Error(`FMG has no finished-good product ${sku}.`);
  const target = await findTarget(site, sku);
  if (!target) throw new Error(`${f.part} isn't listed on ${SITE_NAME[site]}. This push only updates listings that already exist.`);
  return {
    site,
    sku: f.part,
    product: f.name,
    title: target.title,
    status: target.status,
    ref: target.ref,
    separateDescription:f.siteCopy?.[site]!==undefined,
    lines: planLines(site, { description: plainText(listingDescription(f,site)), wholesale: f.wholesale, retail: f.msrp, upc: f.upc }, target.now),
    readAt: new Date().toISOString(),
  };
}

/** The plan for every FMG product listed on a site, from one read of each. Reads only. */
export async function buildAllPushPlans(site: PushSite): Promise<PushPlan[]> {
  const fmg = await loadFmg();
  const targets = new Map<string, Target>();
  if (site === "markettime") {
    for (const item of await listMarketTimeItems()) targets.set(item.itemNumber.trim().toUpperCase(), mtTarget(item));
  } else {
    for (const [key, hits] of faireHitsBySku(await listFaireProductsRaw())) targets.set(key, faireTarget(hits[0].product, String(hits[0].variant.id)));
  }
  const readAt = new Date().toISOString();
  const out: PushPlan[] = [];
  for (const [key, target] of targets) {
    const f = fmg.get(key);
    if (!f) continue;
    out.push({
      site,
      sku: f.part,
      product: f.name,
      title: target.title,
      status: target.status,
      ref: target.ref,
      separateDescription:f.siteCopy?.[site]!==undefined,
      lines: planLines(site, { description: plainText(listingDescription(f,site)), wholesale: f.wholesale, retail: f.msrp, upc: f.upc }, target.now),
      readAt,
    });
  }
  return out.sort((x, y) => x.sku.localeCompare(y.sku, "en", { numeric: true }));
}

/* ── Writing ──────────────────────────────────────────────────────────── */

const valueOf = (now: SiteValues, f: PushField): string | number | null => now[f] ?? null;

/** Other fields that moved on a Faire product between two reads. */
function faireOtherChanges(before: Rec, after: Rec, fields: PushField[], variantId: string): string[] {
  const clean = (p: Rec): Rec => JSON.parse(JSON.stringify(p, (k, v) => (k === "updated_at" ? undefined : v))) as Rec;
  const a = clean(before);
  const b = clean(after);
  const out: string[] = [];
  const same = (x: unknown, y: unknown) => JSON.stringify(x ?? null) === JSON.stringify(y ?? null);
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (k === "variants" || (k === "description" && fields.includes("description"))) continue;
    if (!same(a[k], b[k])) out.push(k);
  }
  const priced = fields.includes("wholesale") || fields.includes("retail");
  const PRICE_KEYS = ["prices", "wholesale_price_cents", "retail_price_cents"];
  const byId = new Map(variantsOf(b).map((v) => [String(v.id), v]));
  for (const v of variantsOf(a)) {
    const w = byId.get(String(v.id));
    if (!w) {
      out.push(`variant ${String(v.sku ?? v.id)} is gone`);
      continue;
    }
    for (const k of new Set([...Object.keys(v), ...Object.keys(w)])) {
      if (priced && v.id === variantId && PRICE_KEYS.includes(k)) continue;
      if (k === "gtin" && v.id === variantId && fields.includes("upc")) continue;
      if (!same(v[k], w[k])) out.push(`variant ${String(v.sku ?? v.id)}: ${k}`);
    }
  }
  if (variantsOf(b).length !== variantsOf(a).length) out.push("the number of variants");
  return out;
}

/**
 * Write these values to the listing and read it back.
 * Returns what the listing holds afterwards and any other field that moved.
 */
async function write(site: PushSite, ref: ListingRef, values: Values): Promise<{ now: SiteValues; others: string[] }> {
  const fields = Object.keys(values) as PushField[];
  if (site === "markettime" && "recordID" in ref) {
    // MarketTime has no partial update: read the record this second, send it
    // back whole with only our fields changed.
    const before = await getMarketTimeItem(ref.recordID);
    if (!before) throw new Error("That item is no longer on MarketTime.");
    const changes: Rec = {};
    if (values.description !== undefined) changes.description = values.description;
    if (values.wholesale !== undefined) changes.unitPrice = values.wholesale;
    if (values.retail !== undefined) changes.retailPrice = values.retail;
    if (values.upc !== undefined) changes.upc1 = values.upc;
    await putMarketTimeItem(before, changes);
    const after = await getMarketTimeItem(ref.recordID);
    if (!after) throw new Error("MarketTime took the change but the item couldn't be read back.");
    return { now: mtTarget(after).now, others: unexpectedChanges(before, after, Object.keys(changes)).map((c) => c.field) };
  }
  if (site === "faire" && "productId" in ref) {
    const before = await getFaireProductRaw(ref.productId);
    if (values.description !== undefined) await patchFaireProduct(ref.productId, { description: values.description });
    if (values.wholesale !== undefined || values.retail !== undefined) {
      const variant = variantsOf(before).find((v) => v.id === ref.variantId);
      const price = variant ? pricesOf(variant)[0] : undefined;
      if (!variant || !price) throw new Error("That Faire listing has no price to replace.");
      const amount = (cur: unknown, next: number | string | undefined) =>
        next === undefined ? cur : { ...(cur as Rec), amount_minor: Math.round(Number(next) * 100) };
      await patchFaireVariantPrices(ref.variantId, [
        { ...price, wholesale_price: amount(price.wholesale_price, values.wholesale), retail_price: amount(price.retail_price, values.retail) },
      ]);
    }
    // The barcode is the variant's GTIN. Faire's API can set or change one but
    // not remove it (blank is refused, null is ignored: tested 2026-12-06).
    if (values.upc !== undefined) {
      if (!String(values.upc)) throw new Error("Faire had no barcode before, and it can't remove one once it's set. To take it off, clear the GTIN on the listing in Faire.");
      await patchFaireVariant(ref.productId, ref.variantId, { gtin: String(values.upc) });
    }
    // Faire's reads lag its writes by a few seconds.
    let after = await getFaireProductRaw(ref.productId);
    const there = (p: Rec) => {
      const now = faireTarget(p, ref.variantId).now;
      return fields.every((f) => landed({ kind: f === "wholesale" || f === "retail" ? "money" : "text" }, values[f] ?? null, valueOf(now, f)));
    };
    for (let i = 0; i < 8 && !there(after); i++) {
      await sleep(2500);
      after = await getFaireProductRaw(ref.productId);
    }
    return { now: faireTarget(after, ref.variantId).now, others: faireOtherChanges(before, after, fields, ref.variantId) };
  }
  throw new Error("That listing reference doesn't belong to this site.");
}

/* ── The log ──────────────────────────────────────────────────────────── */

const LOG = "marketplace_push_log";
// Every column, so the newer ones (auto) show up once their migration is applied and nothing breaks before.
const LOG_COLUMNS = "*";

export async function readPushLog(opts: { sku?: string; limit?: number } = {}): Promise<{ rows: PushLogRow[]; ready: boolean }> {
  let q = supabaseServer.from(LOG).select(LOG_COLUMNS).order("created_at", { ascending: false }).limit(opts.limit ?? 30);
  if (opts.sku) q = q.eq("sku", opts.sku);
  const { data, error } = await q;
  if (error) return { rows: [], ready: false };
  return { rows: (data ?? []) as unknown as PushLogRow[], ready: true };
}

export async function startLog(row: Rec): Promise<string> {
  const { data, error } = await supabaseServer.from(LOG).insert(row).select("id").single();
  if (error?.code === "23505" && row.id) throw new Error("Another request already started this listing. Refresh to check it. No second listing was sent.");
  if (error || !data) {
    throw new Error("The push log isn't set up yet, so nothing was sent. (Migration 20261204100000_marketplace_push_log.sql needs to be applied.)");
  }
  return (data as { id: string }).id;
}

export async function finishLog(id: string, patch: Rec): Promise<PushLogRow | null> {
  const { data } = await supabaseServer.from(LOG).update(patch).eq("id", id).select(LOG_COLUMNS).single();
  return (data as unknown as PushLogRow) ?? null;
}

/** Send, read back, and judge. Shared by push and undo. */
async function sendAndCheck(site: PushSite, ref: ListingRef, changes: LoggedChange[], logId: string): Promise<PushOutcome> {
  const values: Values = {};
  for (const c of changes) values[c.field] = c.to ?? (c.kind === "money" ? 0 : "");
  let result: Awaited<ReturnType<typeof write>>;
  try {
    result = await write(site, ref, values);
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    await finishLog(logId, { status: "failed", detail });
    throw new Error(`${SITE_NAME[site]} didn't take it: ${detail}`);
  } finally {
    forgetMarketplaceCompare();
  }
  const missed = changes.filter((c) => !landed(c, values[c.field] ?? null, valueOf(result.now, c.field))).map((c) => c.label);
  const notes: string[] = [];
  if (missed.length) notes.push(`${SITE_NAME[site]} accepted the change but still shows the old ${missed.join(" and ").toLowerCase()}. Check again in a minute.`);
  if (result.others.length) notes.push(`Other fields on the listing changed at the same time: ${result.others.slice(0, 8).join(", ")}.`);
  const status = notes.length ? "check" : "ok";
  const detail = notes.join(" ") || null;
  return { status, detail, log: await finishLog(logId, { status, detail }) };
}

const sameAsSeen = (line: PlanLine, seen: unknown): boolean => {
  if (seen === undefined) return true;
  if (line.kind === "money") return num(seen) === num(line.from) || Math.round((num(seen) ?? 0) * 100) === Math.round((num(line.from) ?? 0) * 100);
  return String(seen ?? "") === String(line.from ?? "");
};

export async function pushToListing(input: {
  site: PushSite;
  sku: string;
  fields: PushField[];
  /** The site values the person was shown, by field. A push stops if they have moved. */
  seen?: Partial<Record<PushField, unknown>>;
  user: { id: string; name: string };
}): Promise<PushOutcome> {
  const plan = await buildPushPlan(input.site, input.sku);
  const problem = selectionProblem(plan.lines, input.fields);
  if (problem) throw new Error(problem);
  const chosen = plan.lines.filter((l) => input.fields.includes(l.field));
  const moved = chosen.filter((l) => !sameAsSeen(l, input.seen?.[l.field]));
  if (moved.length) {
    throw new Error(`The ${moved.map((l) => l.label.toLowerCase()).join(" and ")} on ${SITE_NAME[input.site]} changed since this preview was made. Preview again.`);
  }
  const changes: LoggedChange[] = chosen.map((l) => ({ field: l.field, label: l.label, kind: l.kind, from: l.from, to: l.to }));
  const logId = await startLog({
    user_id: input.user.id,
    user_name: input.user.name,
    site: input.site,
    sku: plan.sku,
    product: plan.product,
    listing_ref: plan.ref,
    listing_title: plan.title,
    changes,
  });
  const outcome = await sendAndCheck(input.site, plan.ref, changes, logId);
  // A clean push by hand is what makes these fields live on this site.
  if (outcome.status === "ok") {
    await markSent(input.site, plan.sku, changes.map((c) => ({ field: c.field, value: c.to })), input.user.name, true);
  }
  return outcome;
}

/**
 * A live update: send these fields of an already-read plan. Only
 * lib/marketplaceLive.ts calls this, and only for fields that are live and
 * that its rules allow. Logged like any push (marked auto), so it can be undone.
 */
export async function pushLive(plan: PushPlan, fields: PushField[], user: { id: string; name: string }): Promise<PushOutcome> {
  const problem = selectionProblem(plan.lines, fields);
  if (problem) throw new Error(problem);
  const changes: LoggedChange[] = plan.lines
    .filter((l) => fields.includes(l.field))
    .map((l) => ({ field: l.field, label: l.label, kind: l.kind, from: l.from, to: l.to }));
  const logId = await startLog({
    user_id: user.id,
    user_name: user.name,
    site: plan.site,
    sku: plan.sku,
    product: plan.product,
    listing_ref: plan.ref,
    listing_title: plan.title,
    changes,
    auto: true,
  });
  return sendAndCheck(plan.site, plan.ref, changes, logId);
}

/** Put back what a logged push replaced. */
export async function undoPush(logId: string, user: { id: string; name: string }): Promise<PushOutcome> {
  const { data, error } = await supabaseServer.from(LOG).select(LOG_COLUMNS).eq("id", logId).maybeSingle();
  if (error || !data) throw new Error("That push isn't in the log.");
  const row = data as unknown as PushLogRow & { listing_ref: ListingRef };
  if (row.undone_at) throw new Error("That push was already undone.");
  if (row.status === "failed") throw new Error("That push never reached the site, so there is nothing to undo.");
  // Creating, hiding or showing a listing (lib/marketplaceListing.ts) is reversed with the checklist.
  if ((row.changes as { field?: string }[]).some((c) => c.field === "listing")) {
    throw new Error("Use the Where it's live checklist to put this listing up or take it down.");
  }
  // A photo push is undone its own way (lib/marketplaceImagePush.ts).
  if ((row.changes as { kind?: string }[]).some((c) => c.kind === "image")) {
    const { undoImagePush } = await import("@/lib/marketplaceImagePush");
    return undoImagePush(row, user);
  }
  const target = await readTarget(row.site, row.listing_ref);
  const drifted = row.changes.filter((c) => !landed(c, c.to, valueOf(target.now, c.field)));
  if (drifted.length) {
    throw new Error(
      `The ${drifted.map((c) => c.label.toLowerCase()).join(" and ")} on ${SITE_NAME[row.site]} has been changed since this push, so undoing it would overwrite newer work. Nothing was changed.`,
    );
  }
  const changes: LoggedChange[] = row.changes.map((c) => ({
    ...c,
    from: valueOf(target.now, c.field),
    to: c.field === "description" && row.site === "markettime" ? descriptionFor("markettime", String(c.from ?? "")) : c.from,
  }));
  const id = await startLog({
    user_id: user.id,
    user_name: user.name,
    site: row.site,
    sku: row.sku,
    product: row.product,
    listing_ref: row.listing_ref,
    listing_title: row.listing_title,
    changes,
    undo_of: row.id,
  });
  const outcome = await sendAndCheck(row.site, row.listing_ref, changes, id);
  await supabaseServer.from(LOG).update({ undone_at: new Date().toISOString(), undone_by: user.name }).eq("id", row.id);
  // Otherwise the next save would send the same values straight back.
  await turnOff(row.site, row.sku, row.changes.map((c) => c.field), user.name);
  return outcome;
}

/**
 * For scripts/marketplace-push-test.ts only: read one listing by its site id,
 * and push logged changes to it, through the same log, write and read-back a
 * real push uses. Real pushes go through pushToListing, which works from FMG's
 * values and a SKU; the hidden test listings have neither.
 */
export async function readListingByRef(site: PushSite, ref: ListingRef): Promise<{ title: string; status: string; now: SiteValues }> {
  const t = await readTarget(site, ref);
  return { title: t.title, status: t.status, now: t.now };
}

export async function pushTestChanges(site: PushSite, ref: ListingRef, label: string, changes: LoggedChange[]): Promise<PushOutcome> {
  const title = (await readTarget(site, ref)).title;
  const id = await startLog({ user_name: "write test", site, sku: label, product: "Push test", listing_ref: ref, listing_title: title, changes });
  return sendAndCheck(site, ref, changes, id);
}

export { FIELD_LABEL };
