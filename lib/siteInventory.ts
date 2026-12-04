/**
 * What each selling site is showing for stock right now, side by side:
 * the two storefronts (Sassy, NI), Faire and MarketTime. Read-only. Sage's
 * site_inventory tool and its CSV are built on this.
 *
 *   Sassy / NI   the storefront_products view (the exact rows the stores read):
 *                on_hand is Point B available, else the Fishbowl snapshot.
 *   Faire        read live from Faire: on hand, committed to open Faire orders,
 *                and available (what buyers can order). No quantity = Faire is
 *                not tracking the listing and sells it freely.
 *   MarketTime   read live: qtyAvailable. No quantity = not tracked.
 *
 * Each site loads on its own, so one being down still returns the others
 * (its name goes in `errors`).
 */

import { supabaseServer } from "@/lib/supabaseServer";
import {
  faireInventoryConfigured,
  faireSkuUniverse,
  readFaireInventory,
  readFaireInventoryByVariantIds,
} from "@/lib/faireInventory";
import { currentQty, listMarketTimeItems, markettimeInventoryConfigured } from "@/lib/markettimeInventory";

export const SITES = ["sassy", "ni", "faire", "markettime"] as const;
export type Site = (typeof SITES)[number];
export const SITE_NAMES: Record<Site, string> = { sassy: "Sassy", ni: "NI", faire: "Faire", markettime: "MarketTime" };

/** The storefronts hold this many units back from retail (the stores' own
 *  SAFETY_STOCK, in each store's src/lib/fmg/products.ts — keep in step). */
export const STOREFRONT_RESERVE = 18;

/** in = has stock · out = shows none · untracked = no quantity, sells freely. */
export type StockState = "in" | "out" | "untracked";

export type SiteCell = {
  /** The quantity the site shows (Faire: available to buyers). Null = no quantity. */
  qty: number | null;
  state: StockState;
  /** Storefronts: who can buy it there (both / wholesale only / retail only). */
  audience?: string;
  /** Storefronts, when wholesale can buy it: wholesale may sell down to the reserve. */
  wholesale?: "in" | "out";
  /** Faire only: physical count and units held for open Faire orders. */
  onHand?: number | null;
  committed?: number | null;
};

export type SiteStockRow = { sku: string; product: string } & Partial<Record<Site, SiteCell>>;

export type SiteStock = {
  rows: SiteStockRow[];
  /** Sites that could not be read, with why. */
  errors: { site: Site; error: string }[];
};

const AUDIENCE: Record<string, string> = { both: "retail and wholesale", wholesale: "wholesale only", d2c: "retail only" };

export async function loadSiteStock(): Promise<SiteStock> {
  const rows = new Map<string, SiteStockRow>();
  const errors: SiteStock["errors"] = [];
  const row = (sku: string): SiteStockRow => {
    const key = sku.trim().toUpperCase();
    let r = rows.get(key);
    if (!r) rows.set(key, (r = { sku: sku.trim(), product: "" }));
    return r;
  };

  const storefronts = async () => {
    const { data, error } = await supabaseServer
      .from("storefront_products")
      .select("part, display_name, fragrance, size, brand, storefront_channel, in_stock, on_hand")
      .order("part", { ascending: true })
      .limit(5000);
    if (error) throw new Error(error.message);
    for (const p of (data ?? []) as {
      part: string;
      display_name: string | null;
      fragrance: string | null;
      size: string | null;
      brand: string | null;
      storefront_channel: string | null;
      in_stock: boolean | null;
      on_hand: number | null;
    }[]) {
      const site: Site | null = p.brand === "Sassy" ? "sassy" : p.brand === "NI" ? "ni" : null;
      if (!site || !p.part) continue;
      const r = row(p.part);
      // "Hand + Face Wash" alone doesn't say which one: add size and scent.
      if (p.display_name) {
        const has = (v: string | null) => !!v && p.display_name!.toLowerCase().includes(v.toLowerCase());
        r.product = [p.display_name, p.size && !has(p.size) ? p.size : "", p.fragrance && !has(p.fragrance) ? "- " + p.fragrance : ""]
          .filter(Boolean)
          .join(" ");
      }
      const qty = p.on_hand == null ? null : Math.trunc(Number(p.on_hand));
      // The stores' rule (guide entry "Out of stock on each site"): the manual
      // switch must be on, and retail holds the last 18 back while wholesale
      // may sell down to 18. No count at all = the switch alone decides.
      const on = p.in_stock !== false;
      const retail = on && (qty === null || qty > STOREFRONT_RESERVE);
      const wholesale = on && (qty === null || qty >= STOREFRONT_RESERVE);
      const wholesaleOnly = p.storefront_channel === "wholesale";
      r[site] = {
        qty,
        state: (wholesaleOnly ? wholesale : retail) ? "in" : "out",
        audience: AUDIENCE[p.storefront_channel ?? ""] ?? p.storefront_channel ?? undefined,
        ...(p.storefront_channel === "both" ? { wholesale: wholesale ? ("in" as const) : ("out" as const) } : {}),
      };
    }
  };

  const faire = async () => {
    if (!faireInventoryConfigured()) throw new Error("Faire isn't connected.");
    const universe = await faireSkuUniverse();
    const bySku = await readFaireInventory(universe.skus);
    for (const sku of universe.skus) {
      const inv = bySku.get(sku);
      const qty = inv?.available ?? inv?.onHand ?? null;
      row(sku).faire = {
        qty,
        state: qty === null ? "untracked" : qty > 0 ? "in" : "out",
        onHand: inv?.onHand ?? null,
        committed: inv?.committed ?? null,
      };
    }
    // SKUs on more than one listing: the count lives on the base listing.
    const resolved = universe.duplicates.filter((d) => d.targetVariantId);
    const byVariant = await readFaireInventoryByVariantIds(resolved.map((d) => d.targetVariantId as string));
    for (const d of universe.duplicates) {
      const inv = d.targetVariantId ? byVariant.get(d.targetVariantId) : undefined;
      const qty = inv?.available ?? inv?.onHand ?? null;
      row(d.sku).faire = {
        qty,
        state: qty === null ? "untracked" : qty > 0 ? "in" : "out",
        onHand: inv?.onHand ?? null,
        committed: inv?.committed ?? null,
      };
    }
  };

  const markettime = async () => {
    if (!markettimeInventoryConfigured()) throw new Error("MarketTime isn't connected.");
    for (const item of await listMarketTimeItems()) {
      const r = row(item.itemNumber);
      if (!r.product && typeof item.name === "string") r.product = item.name;
      const qty = currentQty(item);
      r.markettime = { qty, state: qty === null ? "untracked" : qty > 0 ? "in" : "out" };
    }
  };

  const jobs: [Site[], () => Promise<void>][] = [
    [["sassy", "ni"], storefronts],
    [["faire"], faire],
    [["markettime"], markettime],
  ];
  await Promise.all(
    jobs.map(async ([sites, job]) => {
      try {
        await job();
      } catch (e) {
        for (const site of sites) errors.push({ site, error: e instanceof Error ? e.message : String(e) });
      }
    }),
  );

  // Names for SKUs that only Faire knows about.
  const nameless = [...rows.values()].filter((r) => !r.product).map((r) => r.sku);
  if (nameless.length) {
    const { data } = await supabaseServer.from("inventory_products").select("part, display_name").in("part", nameless);
    for (const p of (data ?? []) as { part: string; display_name: string | null }[]) {
      const r = rows.get(p.part.trim().toUpperCase());
      if (r && p.display_name) r.product = p.display_name;
    }
  }

  return { rows: [...rows.values()].sort((a, b) => a.sku.localeCompare(b.sku, "en", { numeric: true })), errors };
}

/** One site's tally. */
export function siteCounts(rows: SiteStockRow[], site: Site) {
  const cells = rows.map((r) => r[site]).filter((c): c is SiteCell => !!c);
  return {
    listed: cells.length,
    in_stock: cells.filter((c) => c.state === "in").length,
    out_of_stock: cells.filter((c) => c.state === "out").length,
    not_tracked: cells.filter((c) => c.state === "untracked").length,
  };
}

/** A cell as it reads in the CSV: the number, "Not tracked", or blank when the site doesn't list the SKU. */
export function cellText(c: SiteCell | undefined): string | number {
  if (!c) return "";
  return c.qty === null ? (c.state === "untracked" ? "Not tracked" : "No count") : c.qty;
}

/** The CSV: one row per SKU, one column per site asked for. */
export function siteStockTable(rows: SiteStockRow[], sites: readonly Site[]): { columns: string[]; rows: (string | number | null)[][] } {
  const columns = ["SKU", "Product"];
  for (const s of sites) {
    if (s === "faire") columns.push("Faire on hand", "Faire available");
    else columns.push(`${SITE_NAMES[s]} on hand`);
  }
  return {
    columns,
    rows: rows.map((r) => {
      const out: (string | number | null)[] = [r.sku, r.product];
      for (const s of sites) {
        const c = r[s];
        if (s === "faire") out.push(c ? (c.onHand ?? (c.state === "untracked" ? "Not tracked" : "")) : "", cellText(c));
        else out.push(cellText(c));
      }
      return out;
    }),
  };
}
