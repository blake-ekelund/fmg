/**
 * Publish available stock to MarketTime, so reps and retailers ordering there
 * see what we can actually ship. The MarketTime twin of lib/faireInventory.ts.
 *
 * API (verified read-only against the live account 2026-12-04; the write path
 * follows the published spec at publicapi.markettime.com/v3/api-docs and must
 * be proven on ONE item before the switch goes on — see the cron route):
 *
 *   GET /mtpublic/api/v1/{whoAmI}/items?offset=N&recordSize=250
 *       every item, full record. The page-size param is `recordSize` (max 250);
 *       `size` is silently ignored and you get 50. `offset` counts rows.
 *   PUT /mtpublic/api/v1/{whoAmI}/items/{recordID}
 *       body is a whole Item. There is no inventory-only endpoint, so we send
 *       the record exactly as MarketTime returned it with just the quantity
 *       changed. It rejects dateAdded / dateModified / userAdded /
 *       userModified, so those are stripped.
 *
 * Our Fishbowl part numbers ARE the MarketTime item numbers, so there is no
 * mapping table.
 *
 * ── What we send ─────────────────────────────────────────────────────────────
 * qtyAvailable = Point B's live AVAILABLE count (what the Inventory page and
 * the storefronts use), falling back per part to the Fishbowl snapshot. Unlike
 * Faire there is nothing to add back: MarketTime keeps no committed count of
 * its own. isAvailable and nextAvailableDate are never touched; the team sets
 * those by hand.
 *
 * ── Absence is never a zero ──────────────────────────────────────────────────
 * Displays, prepacks and kits have no stock count on our side. They come back
 * in `missing` from levelsForSkus and are never sent, so MarketTime keeps
 * showing them as it does today.
 */

import { markettimeIdentity } from "@/lib/markettime";

const BASE = "https://publicapi.markettime.com";
const PAGE = 250;
/** PUT rejects these (spec: "Field(s) not allowed to be included"). */
const READ_ONLY = ["dateAdded", "dateModified", "userAdded", "userModified"];
/** Fields a quantity push is expected to change; everything else must not. */
const EXPECTED_TO_CHANGE = new Set([...READ_ONLY, "qtyAvailable", "qtyAvailableUpdated", "updatedFields", "updatedItem"]);

export type MtItem = Record<string, unknown> & { recordID: number; itemNumber: string };

export function markettimeInventoryConfigured(): boolean {
  return markettimeIdentity() !== null;
}

async function call(method: "GET" | "PUT" | "POST", path: string, body?: unknown): Promise<Record<string, unknown>> {
  const id = markettimeIdentity();
  if (!id) throw new Error("MarketTime isn't configured (API key or manufacturer id missing).");
  const res = await fetch(`${BASE}/mtpublic/api/v1/${encodeURIComponent(id.who)}${path}`, {
    method,
    headers: {
      "x-api-key": id.key,
      Accept: "application/json",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const text = await res.text().catch(() => "");
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    /* not JSON */
  }
  // MarketTime can answer 200 with success:false, so check both.
  if (!res.ok || json.success === false) {
    const err = json.error ? JSON.stringify(json.error) : text;
    throw new Error(`MarketTime ${method} ${path.split("?")[0]} failed (${res.status}): ${err.slice(0, 300)}`);
  }
  return json;
}

const isItem = (v: unknown): v is MtItem =>
  !!v && typeof v === "object" && Number.isFinite((v as MtItem).recordID) && typeof (v as MtItem).itemNumber === "string";

/** Every live item on the account (deleted and discontinued ones left out). */
export async function listMarketTimeItems(): Promise<MtItem[]> {
  const out: MtItem[] = [];
  const seen = new Set<number>();
  for (let offset = 0; offset < 20_000; ) {
    const json = await call("GET", `/items?offset=${offset}&recordSize=${PAGE}&sort=itemNumber&sortType=1`);
    const rows = Array.isArray(json.response) ? json.response : [];
    if (!rows.length) break;
    for (const r of rows) {
      if (!isItem(r) || seen.has(r.recordID)) continue;
      seen.add(r.recordID);
      if (r.recordDeleted === true || r.discontinued === true) continue;
      out.push(r);
    }
    offset += rows.length;
    const total = Number(json.total);
    if (Number.isFinite(total) && offset >= total) break;
  }
  return out;
}

export async function getMarketTimeItem(recordID: number): Promise<MtItem | null> {
  const json = await call("GET", `/items/${recordID}`);
  const r = Array.isArray(json.response) ? json.response[0] : json.response;
  return isItem(r) ? r : null;
}

/** What MarketTime holds for an item now; null = no quantity (not tracked). */
export function currentQty(item: MtItem): number | null {
  const q = item.qtyAvailable;
  return typeof q === "number" && Number.isFinite(q) ? q : null;
}

/** Today in New York as yyyy-MM-dd, the format qtyAvailableUpdated takes. */
function todayEastern(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}

/**
 * Change some fields of one item. MarketTime has no partial update, so the
 * record goes back exactly as it was read with only `changes` applied.
 * `item` must be a fresh read: anything edited on MarketTime since would be
 * overwritten with the older copy.
 */
export async function putMarketTimeItem(item: MtItem, changes: Record<string, unknown>): Promise<void> {
  const body: Record<string, unknown> = { ...item, ...changes };
  for (const k of READ_ONLY) delete body[k];
  await call("PUT", `/items/${item.recordID}`, body);
}

/**
 * POST /items: a new item. Returns its record id, found by item number when
 * the answer doesn't carry it. Only lib/marketplaceListing.ts calls this.
 */
export async function createMarketTimeItem(body: Record<string, unknown>): Promise<number> {
  const json = await call("POST", "/items", body);
  const r = Array.isArray(json.response) ? json.response[0] : json.response;
  if (isItem(r)) return r.recordID;
  const key = String(body.itemNumber ?? "").trim().toUpperCase();
  const made = (await listAllMarketTimeItems()).find((i) => i.itemNumber.trim().toUpperCase() === key && i.recordDeleted !== true);
  if (!made) throw new Error("MarketTime said yes but the new item isn't on the account yet. Check MarketTime before trying again.");
  return made.recordID;
}

/** Set one item's available quantity, sending the rest of its record back unchanged. */
export async function setMarketTimeQty(item: MtItem, qty: number): Promise<void> {
  await putMarketTimeItem(item, { qtyAvailable: qty, qtyAvailableUpdated: todayEastern() });
}

/** Every item, deleted and discontinued ones included (the write test picks a discontinued one). */
export async function listAllMarketTimeItems(): Promise<MtItem[]> {
  const out: MtItem[] = [];
  const seen = new Set<number>();
  for (let offset = 0; offset < 20_000; ) {
    const json = await call("GET", `/items?offset=${offset}&recordSize=${PAGE}&sort=itemNumber&sortType=1`);
    const total = Number(json.total);
    const rows = json.response;
    if (!Array.isArray(rows) || !rows.every(isItem) || (!rows.length && total > offset)) {
      throw new Error("MarketTime returned an incomplete catalog. Refresh before publishing.");
    }
    if (!rows.length) return out;
    for (const item of rows) {
      if (seen.has(item.recordID)) throw new Error("MarketTime repeated a page. Refresh before publishing.");
      seen.add(item.recordID);
      out.push(item);
    }
    offset += rows.length;
    if (total > 0 && offset === total) return out;
    if (total > 0 && offset > total) throw new Error("MarketTime's catalog changed while reading. Refresh before publishing.");
  }
  throw new Error("MarketTime's catalog is too large to check for duplicates.");
}

/**
 * Fields that differ between two reads of the same item, other than the ones a
 * quantity push is meant to change. Empty = the push touched nothing else.
 */
export function unexpectedChanges(
  before: MtItem,
  after: MtItem,
  alsoExpected: string[] = [],
): { field: string; before: unknown; after: unknown }[] {
  const out: { field: string; before: unknown; after: unknown }[] = [];
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (EXPECTED_TO_CHANGE.has(k) || alsoExpected.includes(k)) continue;
    if (JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null)) {
      out.push({ field: k, before: before[k] ?? null, after: after[k] ?? null });
    }
  }
  return out;
}

export type QtyChange = { item: MtItem; from: number | null; to: number };

/** Push the changes a few at a time. One failure never stops the rest. */
export async function pushMarketTimeQty(changes: QtyChange[]): Promise<{ sent: number; failed: { itemNumber: string; error: string }[] }> {
  let sent = 0;
  const failed: { itemNumber: string; error: string }[] = [];
  const queue = [...changes];
  const worker = async () => {
    for (let c = queue.shift(); c; c = queue.shift()) {
      try {
        await setMarketTimeQty(c.item, c.to);
        sent++;
      } catch (e) {
        failed.push({ itemNumber: c.item.itemNumber, error: e instanceof Error ? e.message : String(e) });
      }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return { sent, failed };
}

/**
 * PUT /bulk-import/itemImage: give MarketTime a URL to download as an item's
 * image. imageNumber 0 is the main image; 1 to 6 are the extra images.
 *
 * What live tests on the hidden item found (2026-12-06):
 *   - An image is stored byte for byte, as <itemNumber>.jpg (main) or
 *     <itemNumber>_<n>.jpg (extra n), usually within seconds.
 *   - A number that already holds an image REPLACES it. A new number ADDS one,
 *     always as the next in line whatever number was sent, so ONLY EVER ADD AT
 *     count + 1: an image added with a gap (number 3 when one extra existed)
 *     ended up as number 2 and could then not be deleted, and neither could
 *     the one before it.
 *   - `remove` (recordDeleted) takes an extra image off. It worked every time
 *     for images added in order, also after being replaced, and the ones after
 *     it move down. When MarketTime finds nothing to delete it says so, and
 *     that is thrown here.
 */
export async function putMarketTimeItemImage(itemNumber: string, imagePath: string, imageNumber = 0, remove = false): Promise<void> {
  const id = markettimeIdentity();
  if (!id) throw new Error("MarketTime isn't configured (API key or manufacturer id missing).");
  const json = await call("PUT", "/bulk-import/itemImage", [{ itemNumber, manufacturerID: id.who, imagePath, imageNumber, ...(remove ? { recordDeleted: "true" } : {}) }]);
  const errors = (json.response as { validationErrors?: unknown[] } | undefined)?.validationErrors ?? [];
  if (errors.length) throw new Error(`MarketTime wouldn't ${remove ? "remove" : "take"} the image: ${JSON.stringify(errors).slice(0, 300)}`);
}

/** An item's images as MarketTime files them: file names, the extras in order. */
export type MtImages = { main: string; extras: string[] };

const imagesOf = (r: Record<string, unknown>): MtImages => ({
  main: typeof r.primaryImageUrl === "string" ? r.primaryImageUrl : "",
  extras: (Array.isArray(r.additionalImageUrl) ? r.additionalImageUrl : []).filter((x): x is string => typeof x === "string" && !!x),
});

/**
 * GET /items/images/{id}. The ONLY read that reports extra images: GET /items
 * and GET /items/{id} answer additionalImageUrl null even when an item has them.
 */
export async function getMarketTimeItemImages(recordID: number): Promise<MtImages> {
  const json = await call("GET", `/items/images/${recordID}`);
  const r = Array.isArray(json.response) ? json.response[0] : json.response;
  if (!r || typeof r !== "object") throw new Error("MarketTime didn't return that item's images.");
  return imagesOf(r as Record<string, unknown>);
}

/** Every item's images, by upper-cased item number (GET /items/images, paged). */
export async function listMarketTimeItemImages(): Promise<Map<string, MtImages>> {
  const out = new Map<string, MtImages>();
  for (let offset = 0; offset < 20_000; offset += 250) {
    const json = await call("GET", `/items/images?offset=${offset}&size=250&sort=itemNumber&sortType=1`);
    const rows = (Array.isArray(json.response) ? json.response : []) as Record<string, unknown>[];
    for (const r of rows) if (typeof r.itemNumber === "string") out.set(r.itemNumber.trim().toUpperCase(), imagesOf(r));
    if (rows.length < 250) break;
  }
  return out;
}

/** Where MarketTime serves an item's image files from (the folder of its main image). */
export function markettimeImageUrl(item: MtItem, fileName: string): string {
  if (/^https?:\/\//i.test(fileName)) return fileName;
  const main = typeof item.primaryImageUrl === "string" ? item.primaryImageUrl.split("?")[0] : "";
  const dir = main.includes("/") ? main.replace(/[^/]+$/, "") : `https://reptime-prod-item-images.s3.us-east-2.amazonaws.com/${markettimeIdentity()?.who ?? ""}/`;
  return dir + fileName;
}
