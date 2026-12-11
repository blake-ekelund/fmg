/**
 * The Store Finder's data: every wholesale ship-to location that received a
 * completed order in the last two years, with where it is and what it bought,
 * so the page can answer "which stores near this zip carry this SKU" as the
 * question is typed.
 *
 * What was bought comes from the Sales pages' own cube (lib/salesCube.ts, same
 * twelve-month windows, so the two share a cache and agree on what counts as a
 * product sale). The addresses are one extra read of the orders.
 *
 * No money in here: the page is also open to customer care.
 *
 * Server only. Reads through the service role; the route checks the caller.
 */
import { D2C_IDS, loadSalesCube, readAll, tidy, type CubeProduct } from "@/lib/salesCube";
import { STATE_NAME } from "@/lib/usStates";
import { zipPoint } from "@/lib/zipPoint";

export type FinderStore = {
  /** Fishbowl customer id, for the link to the customer page. */
  id: string | null;
  /** The ship-to name: the shop itself. */
  name: string;
  /** The account that was billed, when it is not the same name (a chain's head office). */
  account: string | null;
  address: string;
  city: string;
  state: string;
  zip: string;
  /** The middle of the zip (latitude, longitude), for miles from a searched zip; null when the zip is not a known US one. */
  at: [number, number] | null;
  phone: string;
  rep: string;
  agency: string;
  /** The account's sales channel on its latest order ("Gift", "Distributor", "Not set"). */
  type: string;
  /** Three numbers per product bought: product index, units, last order day as yyyymmdd. */
  bought: number[];
};

export type StoreFinderData = {
  loadedAt: string;
  /** First day covered. */
  from: string;
  products: CubeProduct[];
  stores: FinderStore[];
  /** Fishbowl customer ids hidden from the storefronts' Where to buy lookup. Added by the route, fresh on every load. */
  hidden?: string[];
};

type AddressRow = {
  id: number;
  customerid: string | null;
  shiptoname: string | null;
  shiptoaddress: string | null;
  shiptocity: string | null;
  shiptostate: string | null;
  shiptozip: string | null;
  billtocity: string | null;
  billtostate: string | null;
  billtozip: string | null;
  phone: string | null;
};

const text = (v: unknown) => String(v ?? "").trim().replace(/\s+/g, " ");

/** Full state name, whether the order had "MN" or "MINNESOTA". */
function stateName(v: unknown): string {
  const s = text(v);
  if (!s) return "";
  return STATE_NAME[s.toUpperCase()] ?? tidy(s, "");
}

/** Five digits for a US zip (ZIP+4 cut down); anything else as typed. */
function zipCode(v: unknown): string {
  const s = text(v);
  return /^\d{5}/.test(s) ? s.slice(0, 5) : s.toUpperCase();
}

/** A phone number as typed; placeholders ("NA", "000-000-0000") become blank. */
function phoneNumber(v: unknown): string {
  const s = text(v);
  return /[1-9]/.test(s) ? s : "";
}

const firstOfMonth = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;

async function build(): Promise<StoreFinderData> {
  // The same windows Sales Analysis opens on: twelve months to the end of this month, and the twelve before.
  const now = new Date();
  const until = firstOfMonth(new Date(now.getFullYear(), now.getMonth() + 1, 1));
  const mid = firstOfMonth(new Date(now.getFullYear() - 1, now.getMonth() + 1, 1));
  const from = firstOfMonth(new Date(now.getFullYear() - 2, now.getMonth() + 1, 1));

  const [older, newer, addresses] = await Promise.all([
    loadSalesCube(from, mid),
    loadSalesCube(mid, until),
    readAll<AddressRow>(
      "sales_orders_current",
      "id, customerid, shiptoname, shiptoaddress, shiptocity, shiptostate, shiptozip, billtocity, billtostate, billtozip, phone",
      "id",
      (q) => q.gte("datecompleted", from).lt("datecompleted", until).not("customerid", "in", `(${[...D2C_IDS].join(",")})`),
    ),
  ]);
  const addressOf = new Map(addresses.map((a) => [a.id, a]));

  const data: StoreFinderData = { loadedAt: new Date().toISOString(), from, products: [], stores: [] };
  const productAt = new Map<string, number>();
  const storeAt = new Map<string, { store: FinderStore; bought: Map<number, [units: number, last: number]> }>();

  // Oldest window first, and each cube is oldest first, so the latest order's details win.
  for (const cube of [older, newer]) {
    const productIndex = cube.products.map((p) => {
      let i = productAt.get(p.num);
      if (i === undefined) {
        i = data.products.length;
        data.products.push(p);
        productAt.set(p.num, i);
      } else {
        data.products[i] = p;
      }
      return i;
    });

    const storeOfOrder = cube.orders.map((o) => {
      if (o[9]) return null; // D2C: a shopper, not a store
      // A WEB order is an online shopper whatever account it was keyed under: never a store.
      if (/^(web|storefront)$/i.test(cube.types[o[8]])) return null;
      const a = addressOf.get(o[0]);
      if (!a) return null;
      const account = cube.customers[o[3]][1];
      // Marketplace shoppers keyed in under one account are not stores either, nor are our own samples.
      if (/^(amazon|fragrance marketing group)\b/i.test(account)) return null;
      const name = text(a.shiptoname) || account;
      const zip = zipCode(a.shiptozip || a.billtozip);
      const key = `${a.customerid ?? account.toLowerCase()}|${zip}|${name.toLowerCase()}`;
      let entry = storeAt.get(key);
      if (!entry) {
        entry = {
          store: { id: a.customerid, name, account: null, address: "", city: "", state: "", zip, at: zipPoint(zip), phone: "", rep: "", agency: "", type: "", bought: [] },
          bought: new Map(),
        };
        storeAt.set(key, entry);
      }
      const s = entry.store;
      s.name = name;
      s.account = account.toLowerCase() === name.toLowerCase() ? null : account;
      s.address = text(a.shiptoaddress) || s.address;
      s.city = tidy(a.shiptocity || a.billtocity, "") || s.city;
      s.state = stateName(a.shiptostate || a.billtostate) || s.state;
      s.phone = phoneNumber(a.phone) || s.phone;
      s.rep = cube.reps[o[6]];
      s.agency = cube.agencies[o[5]];
      s.type = cube.types[o[8]];
      return entry;
    });

    const L = cube.lines;
    for (let i = 0; i < L.length; i += 5) {
      const entry = storeOfOrder[L[i]];
      if (!entry) continue;
      const day = Number(cube.orders[L[i]][2].replace(/-/g, ""));
      const pi = productIndex[L[i + 1]];
      const b = entry.bought.get(pi);
      if (b) {
        b[0] += L[i + 2];
        if (day > b[1]) b[1] = day;
      } else {
        entry.bought.set(pi, [L[i + 2], day]);
      }
    }
  }

  for (const { store, bought } of storeAt.values()) {
    for (const [pi, [units, last]] of bought) if (units > 0) store.bought.push(pi, units, last);
    if (store.bought.length) data.stores.push(store);
  }
  return data;
}

/* Sales land three times a day, so a few minutes of memory is safe. */
const CACHE_MS = 10 * 60_000;
let cached: { at: number; data: Promise<StoreFinderData> } | null = null;

export function loadStoreFinder(): Promise<StoreFinderData> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.data;
  const data = build();
  cached = { at: Date.now(), data };
  data.catch(() => {
    if (cached?.data === data) cached = null;
  });
  return data;
}
