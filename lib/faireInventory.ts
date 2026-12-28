/**
 * Push on-hand inventory to Faire — the API version of editing stock in the
 * brand portal.
 *
 *   GET   /external-api/v2/product-inventory/by-skus?skus=A&skus=B
 *   PATCH /external-api/v2/product-inventory/by-skus
 *         { inventories: [{ sku, on_hand_quantity }] }
 *
 * Keyed by SKU, and our Fishbowl part numbers ARE the Faire SKUs, so there is
 * no product/variant id mapping to maintain. Our existing brand access token
 * (X-FAIRE-ACCESS-TOKEN) authorises it — verified live 2026-08-21.
 *
 * ── Endpoint history (do not "simplify" this back) ───────────────────────────
 * Two older paths look right and are not:
 *   PATCH /api/v1/products/options/inventory-levels           — v1, dead since
 *       2025-12-15 (returns 404; this is what a stale third-party example
 *       sends you to).
 *   PATCH /external-api/v2/products/variants/inventory-levels-by-skus
 *       — v2 but marked Deprecated in Faire's own docs, which redirect to the
 *       product-variant-inventory section this module uses.
 *
 * ── We send ON HAND, not "available" ─────────────────────────────────────────
 * Faire's model splits three ways, and it owns two of them:
 *   on_hand_quantity   what the brand physically has  ← the ONLY field we send
 *   committed_quantity units Faire has allocated to unfulfilled FAIRE orders
 *   available_quantity on_hand − committed, computed by Faire
 *
 * So pushing Fishbowl's `available` (on hand − allocated − not available) would
 * double-deduct: Faire subtracts its own committed units again. We send
 * `on_hand` and let Faire do its own arithmetic.
 *
 * (2026-10-26: the source is now Point B AVAILABLE + Faire's own committed — see
 * levelsForSkus. The Fishbowl note below applies only to the per-part fallback.)
 *
 * Known imprecision, deliberately accepted: Fishbowl's `allocated` covers ALL
 * channels (storefront, wholesale, MarketTime), while Faire's committed only
 * covers Faire. Sending raw on_hand therefore slightly overstates what is truly
 * free for Faire to sell. The alternative — netting out non-Faire allocations —
 * needs per-channel allocation data the snapshot doesn't carry today. Erring
 * toward "listed" beats erring toward "delisted": see the kit trap below.
 *
 * ── The kit trap ─────────────────────────────────────────────────────────────
 * Every published variant on this account has allow_sales_when_out_of_stock =
 * false (218/218). Faire holds most of them UNTRACKED, which sells freely. The
 * moment we send a number, the out-of-stock gate goes live for that SKU.
 *
 * And 50 of 206 published SKUs have no availability row at all — the acrylic
 * box / prepack / gift-set KITS (507-*, 511-*, 512-*, 513-*, 517-*, 509, 411-*,
 * the -00-98 displays) plus the 191-* bar soaps. Fishbowl's Inventory
 * Availability report excludes them by design (no qohview tag in the Point B
 * location group) and they are among the best sellers on Faire — the $213
 * prepack displays. "Absent from the snapshot" and "zero on hand" must NEVER
 * collapse into the same signal.
 *
 * levelsForSkus() therefore only emits a level for a SKU it actually found a
 * row for. A SKU with no row comes back in `missing` and is never sent. No code
 * path in this module turns absence into a 0.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { synapseConfigured, getSynapseInventoryRows, rollUpSynapseInventory } from "@/lib/pointb";
import { buildVarianceRows, type FishbowlStock } from "@/lib/inventoryVariance";

const BASE = "https://www.faire.com/external-api/v2";

/** Same token/header as lib/faire.ts — the long value, not the apa_ app id. */
function faireToken(): string | null {
  for (const name of ["FAIRE_ACCESS_TOKEN", "FAIRE_API_KEY"]) {
    const v = (process.env[name] ?? "").trim();
    if (v.length > 20 && !v.startsWith("apa_")) return v;
  }
  return null;
}

export function faireInventoryConfigured(): boolean {
  return faireToken() !== null;
}

export type InventoryLevel = {
  sku: string;
  /** Units physically on hand. Faire nets its own committed units off this. */
  on_hand_quantity: number;
};

/**
 * Age of the newest inventory snapshot, in hours — the freshness check the
 * cron gates on. Null when there is no snapshot at all.
 */
export async function snapshotAgeHours(admin: SupabaseClient): Promise<number | null> {
  const { data, error } = await admin
    .from("inventory_uploads")
    .select("created_at")
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) throw new Error(`Couldn't read inventory_uploads: ${error.message}`);
  const at = data?.[0]?.created_at as string | undefined;
  if (!at) return null;
  const ms = Date.now() - new Date(at).getTime();
  return Number.isFinite(ms) ? ms / 3_600_000 : null;
}

export type LevelsResult = {
  levels: InventoryLevel[];
  /** SKUs with no availability row — deliberately NOT pushed. See header. */
  missing: string[];
  /** How many levels came from each source. */
  sources: { pointb: number; fishbowl: number };
};

/** Point B's sellable count per part (upper-cased), for parts it counts in the
 *  same unit as Fishbowl. Parts absent here fall back to Fishbowl. */
export type PointBStock = Map<string, number>;

/**
 * Point B's live AVAILABLE per part — physical minus Suspense / QC Hold, stock
 * committed to orders, and stock already picked (lib/pointb.ts rollup) — the
 * same number the Inventory page, Dashboard and storefronts use.
 *
 * Fishbowl's snapshot is read only to judge units: a part Point B counts in
 * cases while Fishbowl counts eaches is left out (it falls back to Fishbowl),
 * because 24 CS sent as 24 units would delist a well-stocked product.
 *
 * Returns null when Point B isn't configured. Throws when the read fails, so
 * the caller decides whether a Fishbowl-only run is acceptable.
 */
export async function loadPointBStock(admin: SupabaseClient): Promise<PointBStock | null> {
  if (!synapseConfigured()) return null;
  const synapse = rollUpSynapseInventory(await getSynapseInventoryRows());
  if (synapse.size === 0) throw new Error("Synapse returned 0 items.");

  const fishbowl: FishbowlStock[] = [];
  const { data: uploads } = await admin
    .from("inventory_uploads")
    .select("id")
    .order("created_at", { ascending: false })
    .limit(1);
  const uploadId = uploads?.[0]?.id;
  if (uploadId) {
    // .range() needs a stable .order() or PostgREST silently drops rows.
    for (let from = 0; from < 20_000; from += 1000) {
      const { data, error } = await admin
        .from("inventory_snapshot_items")
        .select("part, description, uom, on_hand, available, allocated")
        .eq("upload_id", uploadId)
        .order("part", { ascending: true })
        .range(from, from + 999);
      if (error) throw new Error(`Couldn't read inventory_snapshot_items: ${error.message}`);
      fishbowl.push(...((data ?? []) as FishbowlStock[]));
      if ((data ?? []).length < 1000) break;
    }
  }

  const out: PointBStock = new Map();
  for (const r of buildVarianceRows(fishbowl, synapse)) {
    if (r.synapse === null) continue;
    if (r.flags.includes("uom-mismatch") || r.flags.includes("mixed-uom")) continue;
    out.set(r.part, r.synapseAvailable ?? 0);
  }
  return out;
}

/**
 * On-hand quantities for the given SKUs.
 *
 * SOURCE: Point B first. When `opts.pointb` has the part, the level is Point B
 * AVAILABLE plus the units Faire itself already holds as committed
 * (`opts.faireCommitted`). Faire computes available = on_hand − committed, and
 * Point B's available has ALREADY taken out the Faire orders that reached the
 * warehouse — so sending it raw would deduct those orders twice. Adding Faire's
 * committed back makes Faire's available land exactly on Point B's sellable
 * count. (Only gap: a Faire order accepted but not yet at Point B is briefly
 * not reserved there either, so Faire overstates by that order until it lands.)
 *
 * Otherwise — no Point B (unconfigured, read failed, part not in Synapse, or a
 * unit mismatch) — it falls back to the Fishbowl snapshot's on_hand, the
 * original behaviour (Fishbowl's on_hand includes every channel's allocations,
 * so Faire nets only its own; a slight overstatement, accepted 2026-08-21).
 *
 * A SKU found in neither is returned in `missing` and never sent.
 */
export async function levelsForSkus(
  admin: SupabaseClient,
  skus: string[],
  opts: { pointb?: PointBStock | null; faireCommitted?: Map<string, number> } = {},
): Promise<LevelsResult> {
  const wanted = [...new Set(skus.map((s) => (s ?? "").trim()).filter(Boolean))];
  if (wanted.length === 0) return { levels: [], missing: [], sources: { pointb: 0, fishbowl: 0 } };

  const { data: uploads, error: upErr } = await admin
    .from("inventory_uploads")
    .select("id")
    .order("created_at", { ascending: false })
    .limit(1);
  if (upErr) throw new Error(`Couldn't read inventory_uploads: ${upErr.message}`);
  const uploadId = uploads?.[0]?.id;
  // No snapshot means no quantities. Refusing beats pushing zeroes.
  if (!uploadId) throw new Error("No inventory snapshot on file — refusing to push.");

  const { data, error } = await admin
    .from("inventory_snapshot_items")
    .select("part, on_hand")
    .eq("upload_id", uploadId)
    .in("part", wanted);
  if (error) throw new Error(`Couldn't read inventory_snapshot_items: ${error.message}`);

  const found = new Map<string, number>();
  for (const row of data ?? []) {
    const part = String((row as { part?: unknown }).part ?? "");
    const qty = Number((row as { on_hand?: unknown }).on_hand);
    // Fishbowl can report a negative on hand; Faire accepts negatives, but
    // sending one would read as "oversold" — clamp at 0 and let it go OOS.
    if (part && Number.isFinite(qty)) found.set(part, Math.max(0, Math.trunc(qty)));
  }

  const levels: InventoryLevel[] = [];
  const missing: string[] = [];
  const sources = { pointb: 0, fishbowl: 0 };
  for (const s of wanted) {
    const pb = opts.pointb?.get(s.toUpperCase());
    if (pb !== undefined) {
      const committed = Math.max(0, Math.trunc(opts.faireCommitted?.get(s) ?? 0));
      levels.push({ sku: s, on_hand_quantity: Math.max(0, Math.trunc(pb)) + committed });
      sources.pointb++;
    } else if (found.has(s)) {
      levels.push({ sku: s, on_hand_quantity: found.get(s) as number });
      sources.fishbowl++;
    } else {
      missing.push(s);
    }
  }
  return { levels, missing, sources };
}

/** What Faire holds for a SKU. `null` quantity means UNTRACKED (sells freely). */
export type FaireInventory = {
  onHand: number | null;
  committed: number | null;
  available: number | null;
};

const qty = (v: unknown): number | null => {
  const o = (v ?? {}) as { type?: string; quantity?: number };
  return o.type === "QUANTITY" && Number.isFinite(o.quantity) ? (o.quantity as number) : null;
};

/** Read current Faire inventory by variant id — the duplicate-SKU read path. */
export async function readFaireInventoryByVariantIds(
  variantIds: string[],
): Promise<Map<string, FaireInventory>> {
  const token = faireToken();
  if (!token) throw new Error("No Faire access token configured.");
  const out = new Map<string, FaireInventory>();
  const unique = [...new Set(variantIds.filter(Boolean))];
  for (let i = 0; i < unique.length; i += CHUNK) {
    const chunk = unique.slice(i, i + CHUNK);
    // The param is `ids`, NOT `product_variant_ids` (which the path and the
    // PATCH body both use). A wrong name returns 200 with an EMPTY inventories
    // map rather than a 400, so this silently reads as "everything untracked"
    // and makes a successful push look like a total failure. Verified 2026-08-21.
    const query = chunk.map((v) => `ids=${encodeURIComponent(v)}`).join("&");
    const res = await fetch(`${BASE}/product-inventory/by-product-variant-ids?${query}`, {
      headers: { "X-FAIRE-ACCESS-TOKEN": token, Accept: "application/json" },
      cache: "no-store",
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(
        `Faire GET product-inventory by-variant-ids failed (${res.status}): ${text.slice(0, 200)}`,
      );
    }
    const data = (await res.json()) as { inventories?: Record<string, Record<string, unknown>> };
    for (const [id, inv] of Object.entries(data.inventories ?? {})) {
      out.set(id, {
        onHand: qty(inv.on_hand_quantity),
        committed: qty(inv.committed_quantity),
        available: qty(inv.available_quantity),
      });
    }
  }
  return out;
}

/** Read current Faire inventory for these SKUs. Chunked; `skus` repeats. */
export async function readFaireInventory(skus: string[]): Promise<Map<string, FaireInventory>> {
  const token = faireToken();
  if (!token) throw new Error("No Faire access token configured.");
  const out = new Map<string, FaireInventory>();
  const unique = [...new Set(skus.filter(Boolean))];

  for (let i = 0; i < unique.length; i += CHUNK) {
    const chunk = unique.slice(i, i + CHUNK);
    const query = chunk.map((s) => `skus=${encodeURIComponent(s)}`).join("&");
    const res = await fetch(`${BASE}/product-inventory/by-skus?${query}`, {
      headers: { "X-FAIRE-ACCESS-TOKEN": token, Accept: "application/json" },
      cache: "no-store",
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Faire GET product-inventory failed (${res.status}): ${text.slice(0, 200)}`);
    }
    const data = (await res.json()) as { inventories?: Record<string, Record<string, unknown>> };
    for (const [sku, inv] of Object.entries(data.inventories ?? {})) {
      out.set(sku, {
        onHand: qty(inv.on_hand_quantity),
        committed: qty(inv.committed_quantity),
        available: qty(inv.available_quantity),
      });
    }
  }
  return out;
}

export type SkuUniverse = {
  /** Published SKUs safe for SKU-keyed calls (unambiguous). */
  skus: string[];
  /**
   * SKUs attached to MORE THAN ONE variant. Faire rejects the WHOLE request
   * with 400 "Skus match multiple product variations" if any is included, so
   * these never go through the SKU-keyed path — they go by variant id.
   */
  duplicates: DuplicateResolution[];
};

/**
 * How one duplicated SKU gets split across its listings.
 *
 * The rule (Blake, 2026-08-21): the REFILL listing stays untracked — in stock,
 * no quantity — and the base product carries the count. The same physical units
 * back both listings, so tracking each one would double-book the same stock;
 * leaving refills untracked keeps them sellable and puts the gate on the one
 * listing that should have it.
 */
export type DuplicateResolution = {
  sku: string;
  /** The listing that carries the count. Null when the rule can't decide. */
  targetVariantId: string | null;
  targetProduct: string | null;
  /** Listings deliberately left UNTRACKED (the refills). */
  untracked: string[];
  /** Set when this needs a human — no count is pushed for the SKU at all. */
  unresolved?: string;
};

/** A listing whose stock is backed by another listing's units. */
const isRefill = (productName: string) => /\brefills?\b/i.test(productName);

/**
 * Every SKU on a PUBLISHED Faire product, split into usable and ambiguous.
 * Unpublished products are skipped — they aren't for sale, so gating them on
 * stock would be noise.
 *
 * Ambiguity is real here, not a glitch to clean up: the same physical part is
 * often listed twice on purpose (e.g. 180-00-04 is both "Grapefruit Bergamot
 * Foot Balm" and "Foot Balm Display - Grapefruit Refill"). Those need the
 * sibling /product-inventory/by-product-variant-ids endpoint, which addresses
 * each listing separately. One IS a mistake worth fixing in Faire: 411-00-01
 * sits on both the "Ho Ho Glow" and "Holly Dazed" gift sets.
 */
export async function faireSkuUniverse(): Promise<SkuUniverse> {
  const token = faireToken();
  if (!token) throw new Error("No Faire access token configured.");
  type Listing = { sku: string; variantId: string; product: string; published: boolean };
  const listings: Listing[] = [];
  let params = "limit=250";
  for (let hop = 0; hop < 20; hop++) {
    const res = await fetch(`${BASE}/products?${params}`, {
      headers: { "X-FAIRE-ACCESS-TOKEN": token, Accept: "application/json" },
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Faire GET /products failed (${res.status}).`);
    const data = (await res.json()) as {
      products?: Array<{
        name?: string;
        lifecycle_state?: string;
        variants?: Array<{ sku?: string; id?: string }>;
      }>;
      cursor?: string;
    };
    for (const p of data.products ?? []) {
      for (const v of p.variants ?? []) {
        // Ambiguity is global — a SKU's variants count across ALL products,
        // published or not, because that is what Faire's lookup sees.
        if (v.sku && v.id) {
          listings.push({
            sku: v.sku,
            variantId: v.id,
            product: p.name ?? "",
            published: p.lifecycle_state === "PUBLISHED",
          });
        }
      }
    }
    if (!data.cursor || (data.products ?? []).length === 0) break;
    params = `limit=250&cursor=${encodeURIComponent(data.cursor)}`;
  }

  const bySku = new Map<string, Listing[]>();
  for (const l of listings) {
    const list = bySku.get(l.sku) ?? [];
    list.push(l);
    bySku.set(l.sku, list);
  }

  const skus: string[] = [];
  const duplicates: DuplicateResolution[] = [];
  for (const [sku, group] of bySku) {
    if (!group.some((l) => l.published)) continue; // nothing for sale under it
    if (group.length === 1) {
      skus.push(sku);
      continue;
    }
    const base = group.filter((l) => !isRefill(l.product));
    const refills = group.filter((l) => isRefill(l.product));
    if (base.length === 1) {
      duplicates.push({
        sku,
        targetVariantId: base[0].variantId,
        targetProduct: base[0].product,
        untracked: refills.map((l) => l.product),
      });
    } else {
      // Either every listing is a refill, or two non-refill products share a
      // SKU — which is a mistake in Faire, not something to guess at. Pushing
      // nothing keeps both listings selling until a human sorts it out.
      duplicates.push({
        sku,
        targetVariantId: null,
        targetProduct: null,
        untracked: [],
        unresolved: `${base.length} non-refill listings share this SKU: ${group.map((l) => l.product).join(" | ")}`,
      });
    }
  }
  return { skus: skus.sort(), duplicates: duplicates.sort((a, b) => a.sku.localeCompare(b.sku)) };
}

export type PushResult = { sent: number; chunks: number; dry: boolean; detail: string };

/** Faire documents no batch ceiling to us; 100 keeps requests small. */
const CHUNK = 100;

/**
 * PATCH the levels to Faire.
 *
 * `confirm` is required and has no default — this writes to live listings, so
 * the decision has to be made by the caller, in the open. The cron route
 * additionally gates on FAIRE_INVENTORY_SYNC='on' so a scheduled run can never
 * fire by accident; a targeted test can pass confirm without it.
 */
export async function pushInventoryLevels(
  levels: InventoryLevel[],
  opts: { confirm: boolean; dry?: boolean },
): Promise<PushResult> {
  const dry = !!opts.dry;
  if (levels.length === 0) return { sent: 0, chunks: 0, dry, detail: "Nothing to push." };
  if (!opts.confirm && !dry) {
    return { sent: 0, chunks: 0, dry, detail: "Refused: confirm was not set." };
  }
  const token = faireToken();
  if (!token) throw new Error("No Faire access token configured.");

  const chunks: InventoryLevel[][] = [];
  for (let i = 0; i < levels.length; i += CHUNK) chunks.push(levels.slice(i, i + CHUNK));

  if (dry) {
    return {
      sent: 0,
      chunks: chunks.length,
      dry,
      detail: `Would PATCH ${levels.length} SKU(s) in ${chunks.length} request(s).`,
    };
  }

  for (const chunk of chunks) {
    const res = await fetch(`${BASE}/product-inventory/by-skus`, {
      method: "PATCH",
      headers: {
        "X-FAIRE-ACCESS-TOKEN": token,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ inventories: chunk }),
      cache: "no-store",
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(
        `Faire PATCH product-inventory failed (${res.status}) on a ${chunk.length}-SKU chunk: ${text.slice(0, 300)}`,
      );
    }
  }
  return {
    sent: levels.length,
    chunks: chunks.length,
    dry,
    detail: `Pushed ${levels.length} SKU(s) to Faire in ${chunks.length} request(s).`,
  };
}

export type VariantLevel = { product_variant_id: string; on_hand_quantity: number };

/**
 * Same push, addressed by variant id — the only way to reach a SKU that sits on
 * more than one listing, since the SKU-keyed endpoint 400s on those.
 */
export async function pushInventoryByVariantIds(
  levels: VariantLevel[],
  opts: { confirm: boolean; dry?: boolean },
): Promise<PushResult> {
  const dry = !!opts.dry;
  if (levels.length === 0) return { sent: 0, chunks: 0, dry, detail: "Nothing to push." };
  if (!opts.confirm && !dry) {
    return { sent: 0, chunks: 0, dry, detail: "Refused: confirm was not set." };
  }
  const token = faireToken();
  if (!token) throw new Error("No Faire access token configured.");

  const chunks: VariantLevel[][] = [];
  for (let i = 0; i < levels.length; i += CHUNK) chunks.push(levels.slice(i, i + CHUNK));

  if (dry) {
    return {
      sent: 0,
      chunks: chunks.length,
      dry,
      detail: `Would PATCH ${levels.length} variant(s) in ${chunks.length} request(s).`,
    };
  }

  for (const chunk of chunks) {
    const res = await fetch(`${BASE}/product-inventory/by-product-variant-ids`, {
      method: "PATCH",
      headers: {
        "X-FAIRE-ACCESS-TOKEN": token,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ inventories: chunk }),
      cache: "no-store",
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(
        `Faire PATCH by-product-variant-ids failed (${res.status}) on a ${chunk.length}-variant chunk: ${text.slice(0, 300)}`,
      );
    }
  }
  return {
    sent: levels.length,
    chunks: chunks.length,
    dry,
    detail: `Pushed ${levels.length} variant(s) to Faire in ${chunks.length} request(s).`,
  };
}

/**
 * Every product on the Faire account, as Faire returns it (name, descriptions,
 * images, variants with prices). Read-only; lib/marketplaceCompare.ts uses it
 * to set our catalog beside the live listings.
 */
export async function listFaireProductsRaw(): Promise<Record<string, unknown>[]> {
  const token = faireToken();
  if (!token) throw new Error("No Faire access token configured.");
  const out: Record<string, unknown>[] = [];
  let params = "limit=50";
  for (let hop = 0; hop < 60; hop++) {
    const res = await fetch(`${BASE}/products?${params}`, {
      headers: { "X-FAIRE-ACCESS-TOKEN": token, Accept: "application/json" },
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Faire GET /products failed (${res.status}).`);
    const data = (await res.json()) as { products?: Record<string, unknown>[]; cursor?: string };
    if (!Array.isArray(data.products) || (data.cursor && !data.products.length)) {
      throw new Error("Faire returned an incomplete catalog. Refresh before publishing.");
    }
    out.push(...data.products);
    if (!data.cursor) return out;
    params = `limit=50&cursor=${encodeURIComponent(data.cursor)}`;
  }
  throw new Error("Faire's catalog is too large to check for duplicates.");
}

/** One Faire product, as Faire returns it. */
export async function getFaireProductRaw(productId: string): Promise<Record<string, unknown>> {
  const token = faireToken();
  if (!token) throw new Error("No Faire access token configured.");
  const res = await fetch(`${BASE}/products/${encodeURIComponent(productId)}`, {
    headers: { "X-FAIRE-ACCESS-TOKEN": token, Accept: "application/json" },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Faire GET /products/{id} failed (${res.status}): ${(await res.text().catch(() => "")).slice(0, 200)}`);
  return (await res.json()) as Record<string, unknown>;
}

/** POST /products: a new product, in the lifecycle_state given. Only lib/marketplaceListing.ts calls this. */
export async function createFaireProduct(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const token = faireToken();
  if (!token) throw new Error("No Faire access token configured.");
  const res = await fetch(`${BASE}/products`, {
    method: "POST",
    headers: { "X-FAIRE-ACCESS-TOKEN": token, Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const text = await res.text().catch(() => "");
  if (!res.ok) throw new Error(`Faire POST /products failed (${res.status}): ${text.slice(0, 400)}`);
  const made = JSON.parse(text) as Record<string, unknown>;
  if (typeof made.id !== "string") throw new Error("Faire said yes but didn't say which product it made. Check Faire before trying again.");
  return made;
}

/**
 * PATCH /products/{id}: change only the fields sent (name, description,
 * short_description …). The first use is scripts/marketplace-write-test.ts,
 * which proves on a draft product that nothing else moves.
 */
export async function patchFaireProduct(productId: string, changes: Record<string, unknown>): Promise<Record<string, unknown>> {
  const token = faireToken();
  if (!token) throw new Error("No Faire access token configured.");
  const res = await fetch(`${BASE}/products/${encodeURIComponent(productId)}`, {
    method: "PATCH",
    headers: { "X-FAIRE-ACCESS-TOKEN": token, Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(changes),
    cache: "no-store",
  });
  const text = await res.text().catch(() => "");
  if (!res.ok) throw new Error(`Faire PATCH /products/{id} failed (${res.status}): ${text.slice(0, 300)}`);
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/**
 * PATCH /products/{id}/variants/{variant_id}: change only the variant fields
 * sent (the first use is gtin, the barcode).
 */
export async function patchFaireVariant(productId: string, variantId: string, changes: Record<string, unknown>): Promise<void> {
  const token = faireToken();
  if (!token) throw new Error("No Faire access token configured.");
  const send = () =>
    fetch(`${BASE}/products/${encodeURIComponent(productId)}/variants/${encodeURIComponent(variantId)}`, {
      method: "PATCH",
      headers: { "X-FAIRE-ACCESS-TOKEN": token, Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(changes),
      cache: "no-store",
    });
  let res = await send();
  // Faire limits how fast one product's variants can be changed; wait and try again.
  for (let i = 0; i < 4 && res.status === 429; i++) {
    await new Promise((r) => setTimeout(r, 8000));
    res = await send();
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Faire PATCH /products/{id}/variants/{id} failed (${res.status}): ${text.slice(0, 300)}`);
  }
}

/**
 * PATCH /product-prices/by-product-variant-ids: replace one variant's prices.
 * `prices` is the variant's whole price list as Faire returns it (one entry
 * per region), with the amounts changed.
 */
export async function patchFaireVariantPrices(variantId: string, prices: unknown[]): Promise<void> {
  const token = faireToken();
  if (!token) throw new Error("No Faire access token configured.");
  const res = await fetch(`${BASE}/product-prices/by-product-variant-ids`, {
    method: "PATCH",
    headers: { "X-FAIRE-ACCESS-TOKEN": token, Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ prices: [{ product_variant_id: variantId, prices }], accept_partial_success: true }),
    cache: "no-store",
  });
  const text = await res.text().catch(() => "");
  if (!res.ok) throw new Error(`Faire PATCH /product-prices failed (${res.status}): ${text.slice(0, 300)}`);
  let json: { bulk_validation_errors?: Record<string, { error_code?: string; message?: string }> } = {};
  try {
    json = JSON.parse(text);
  } catch {
    /* no body */
  }
  const bad = json.bulk_validation_errors?.[variantId];
  if (bad) throw new Error(`Faire wouldn't take the price: ${bad.error_code ?? ""} ${bad.message ?? ""}`.trim());
}

/**
 * DELETE /products/{id}, or one variant of it. Faire marks it DELETED and takes
 * it off the site; nothing documented brings it back. A product's last variant
 * can't be deleted on its own: delete the product. Already gone counts as done.
 */
export async function deleteFaireListing(productId: string, variantId?: string): Promise<void> {
  const token = faireToken();
  if (!token) throw new Error("No Faire access token configured.");
  const path = `/products/${encodeURIComponent(productId)}${variantId ? `/variants/${encodeURIComponent(variantId)}` : ""}`;
  const res = await fetch(`${BASE}${path}`, {
    method: "DELETE",
    headers: { "X-FAIRE-ACCESS-TOKEN": token, Accept: "application/json" },
    cache: "no-store",
  });
  if (!res.ok && res.status !== 404) throw new Error(`Faire DELETE product failed (${res.status}): ${(await res.text().catch(() => "")).slice(0, 200)}`);
}

/** DELETE /products/{id}/images/{image_id}: take one image off a product. Returns the HTTP status. */
export async function deleteFaireProductImage(productId: string, imageId: string): Promise<number> {
  const token = faireToken();
  if (!token) throw new Error("No Faire access token configured.");
  const res = await fetch(`${BASE}/products/${encodeURIComponent(productId)}/images/${encodeURIComponent(imageId)}`, {
    method: "DELETE",
    headers: { "X-FAIRE-ACCESS-TOKEN": token, Accept: "application/json" },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Faire DELETE image failed (${res.status}): ${(await res.text().catch(() => "")).slice(0, 200)}`);
  return res.status;
}
