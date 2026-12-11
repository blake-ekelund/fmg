/**
 * "Where to buy" for shoppers: the few stores nearest a zip code that recently
 * ordered a product. This is the public face of the Store Finder, and it is
 * deliberately stingy, because the full store list is worth a lot to a
 * competitor:
 *
 *   - a full five-digit zip is required; no browsing by city or state
 *   - at most MAX_STORES stores, within MAX_MILES, nearest first, no paging
 *   - only stores that ordered in the last RECENT_DAYS days
 *   - name, address, phone and whole miles only: no rep, units, dates or SKUs
 *   - accounts a person has hidden (store_locator_hidden) never appear
 *   - distributors never appear: a shopper cannot walk in and buy from one
 *   - nor does anyone who bought under MIN_UNITS units in two years: that is a
 *     person or a sample order, not a shop, and may be a home address
 *   - every search counts toward one daily total across both storefronts
 *
 * The per-visitor limit lives in the storefronts, which see the visitor.
 *
 * Server only.
 */
import { supabaseServer } from "@/lib/supabaseServer";
import { loadStoreFinder } from "@/lib/storeFinder";
import { insertTaskAs } from "@/lib/taskInsert";
import { zipPoint, type Point } from "@/lib/zipPoint";
import type { Brand } from "@/types/brand";

export const MAX_STORES = 5;
export const MAX_MILES = 50;
export const RECENT_DAYS = 180;
/** Fewer units than this in two years is not a shop (a real one orders by the case). */
export const MIN_UNITS = 12;
/** Searches a day, both storefronts and both chats together, before the lookup closes until tomorrow. */
export const DAILY_SEARCHES = 500;

export type LocatorStore = { name: string; address: string; city: string; state: string; zip: string; phone: string; miles: number };

export type LocatorResult =
  | {
      ok: true;
      stores: LocatorStore[];
      /** False when a product was asked for and nothing in the catalog matches it. */
      productFound: boolean;
      /** True when no store nearby has the exact product, and these carry the same fragrance in another form. */
      sameScent: boolean;
    }
  | { ok: false; reason: "bad_zip" | "busy" };

function milesBetween(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b[0] - a[0]) * rad) / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(((b[1] - a[1]) * rad) / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

const tableMissing = (message: string) => /schema cache|does not exist/i.test(message);

/** Fishbowl customer ids that must not be shown to shoppers. Empty until the table exists. */
export async function hiddenAccounts(): Promise<Set<string>> {
  const { data, error } = await supabaseServer.from("store_locator_hidden").select("customer_id").limit(5000);
  if (error) {
    if (!tableMissing(error.message)) console.error("[store-locator] hidden list", error.message);
    return new Set();
  }
  return new Set((data ?? []).map((r) => String((r as { customer_id: string }).customer_id)));
}

/** Hide an account from shoppers, or show it again. */
export async function setAccountHidden(customerId: string, hidden: boolean, by: string | null): Promise<string | null> {
  const q = hidden
    ? supabaseServer.from("store_locator_hidden").upsert({ customer_id: customerId, hidden_by: by }, { onConflict: "customer_id" })
    : supabaseServer.from("store_locator_hidden").delete().eq("customer_id", customerId);
  const { error } = await q;
  if (!error) return null;
  return tableMissing(error.message)
    ? "Hiding stores isn't switched on yet: the store_locator_hidden migration has to be pushed first."
    : "That couldn't be saved. Try again in a minute.";
}

/**
 * Count this search against today's total. False once the day is used up.
 * The first search over the line puts a task on the owner's list, once a day.
 * If the counter itself fails the search is allowed: the storefronts' own
 * per-visitor limit still stands.
 */
async function underDailyTotal(): Promise<boolean> {
  const day = new Date().toISOString().slice(0, 10);
  try {
    const { data, error } = await supabaseServer.rpc("rate_limit_hit", { p_key: `store-locator:day:${day}`, p_limit: DAILY_SEARCHES, p_window_secs: 172800 }).single();
    if (error || !data) return true;
    if ((data as { allowed: boolean }).allowed) return true;
    const first = await supabaseServer.rpc("rate_limit_hit", { p_key: `store-locator:alert:${day}`, p_limit: 1, p_window_secs: 172800 }).single();
    if ((first.data as { allowed: boolean } | null)?.allowed) {
      const { data: owners } = await supabaseServer.from("profiles").select("first_name").eq("access", "owner").not("first_name", "is", null).order("first_name").limit(1);
      await insertTaskAs(null, {
        name: "Where to buy hit its daily search limit",
        description: `The Where to buy store lookup on the storefronts passed ${DAILY_SEARCHES} searches on ${day} and is closed to shoppers until tomorrow (UTC). That many searches in a day usually means someone is copying the store list. Check Vercel traffic for the storefronts' /where-to-buy pages; if it was real shoppers, raise DAILY_SEARCHES in lib/storeLocator.ts.`,
        owner: ((owners ?? []) as { first_name: string | null }[])[0]?.first_name?.trim() || null,
        priority: "High",
        status: "todo",
        due_date: day,
        completed: false,
        notes: null,
      });
    }
    return false;
  } catch (e) {
    console.error("[store-locator] daily total", e);
    return true;
  }
}

/**
 * A ship-to address as a shopper should see it. Orders carry receiving notes
 * in the address ("ATTN: Megan Frieler 4391 South Lake Ave", "1601 West Cty
 * Rd C ATTN: HBC"): the buyer's name and department are not ours to publish.
 */
export function publicAddress(address: string): string {
  return address
    .replace(/\b(attn|attention|c\/o)\b\s*[:.\-]?\s*[^\d]*/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

export async function locateStores(input: { brand: Brand; zip: string; product?: string | null }): Promise<LocatorResult> {
  const zip = String(input.zip ?? "").trim().slice(0, 5);
  const origin = zipPoint(zip);
  if (!origin) return { ok: false, reason: "bad_zip" };
  if (!(await underDailyTotal())) return { ok: false, reason: "busy" };

  const [data, hidden] = await Promise.all([loadStoreFinder(), hiddenAccounts()]);
  const ofBrand = (i: number) => data.products[i].brand === input.brand;

  // The product asked for: an exact part number, else every word of the text in the SKU, name or fragrance.
  const asked = String(input.product ?? "").trim().slice(0, 80);
  let wanted: Set<number> | null = null;
  let fragrance: string | null = null;
  if (asked) {
    wanted = new Set();
    const exact = data.products.findIndex((p, i) => ofBrand(i) && p.num.toLowerCase() === asked.toLowerCase());
    if (exact >= 0) {
      wanted.add(exact);
      fragrance = data.products[exact].fragrance?.trim().toLowerCase() || null;
    } else {
      const q = words(asked);
      data.products.forEach((p, i) => {
        if (!ofBrand(i)) return;
        const hay = `${p.num} ${p.name} ${p.fragrance ?? ""}`.toLowerCase();
        if (q.length && q.every((w) => hay.includes(w))) wanted!.add(i);
      });
    }
    if (!wanted.size) return { ok: true, stores: [], productFound: false, sameScent: false };
  }

  const d = new Date();
  d.setDate(d.getDate() - RECENT_DAYS);
  const since = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();

  const nearest = (want: (productIndex: number) => boolean): LocatorStore[] => {
    const found: LocatorStore[] = [];
    const seen = new Set<string>();
    for (const s of data.stores) {
      if (!s.at || (s.id && hidden.has(s.id)) || /distributor/i.test(s.type)) continue;
      const miles = milesBetween(origin, s.at);
      if (miles > MAX_MILES) continue;
      let has = false;
      let units = 0;
      for (let i = 0; i < s.bought.length; i += 3) {
        units += s.bought[i + 1];
        has ||= s.bought[i + 2] >= since && want(s.bought[i]);
      }
      if (!has || units < MIN_UNITS) continue;
      // One row per building: the same shop is often keyed twice with its name or address written differently.
      const address = publicAddress(s.address);
      const key = `${address.match(/\d+/)?.[0] ?? `${s.name}|${address}`.toLowerCase()}|${s.zip}`;
      if (seen.has(key)) continue;
      seen.add(key);
      found.push({ name: s.name, address, city: s.city, state: s.state, zip: s.zip, phone: s.phone, miles: Math.max(1, Math.round(miles)) });
    }
    return found.sort((a, z) => a.miles - z.miles || a.name.localeCompare(z.name)).slice(0, MAX_STORES);
  };

  let stores = nearest((i) => (wanted ? wanted.has(i) : ofBrand(i)));
  let sameScent = false;
  if (!stores.length && fragrance) {
    stores = nearest((i) => ofBrand(i) && data.products[i].fragrance?.trim().toLowerCase() === fragrance);
    sameScent = stores.length > 0;
  }
  return { ok: true, stores, productFound: true, sameScent };
}
