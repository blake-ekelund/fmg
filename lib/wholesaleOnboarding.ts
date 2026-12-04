import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseServer } from "@/lib/supabaseServer";
import { loadCustomerIndex, matchCustomer, normalizeState, type CustomerMatch } from "@/lib/customerMatch";
import { sameStreet, streetKey, zip5 } from "@/lib/addressMatch";
import { looksShared } from "@/lib/wholesaleProofRules";

/**
 * Wholesale onboarding for the Sassy + NI stores (Blake, 2026-12-03).
 *
 * A new wholesale account gives its bill-to and ship-to at signup. FMG looks
 * for it among existing Fishbowl customers; the BUYER confirms "that's us"
 * (never a silent link — a wrong link would show one shop another's order
 * history). Then:
 *  - returning → linked to that Fishbowl customer, approved, $150 minimum,
 *    their known ship-to addresses loaded, orders push straight to Fishbowl;
 *  - new → stays pending, $300 minimum, may order; Julie approves on
 *    Storefronts → Accounts, which creates the Fishbowl customer and then
 *    pushes the orders that were waiting.
 *
 * The stores call this through /api/storefront-accounts/* with the shared
 * STOREFRONT_NOTIFY_SECRET; the profile and addresses are read here, never
 * taken from the request, so a store can't link an account to an arbitrary
 * customer.
 */

export const MINIMUM_RETURNING = 150;
export const MINIMUM_NEW = 300;

export type ProfileRow = {
  id: string;
  business_name: string | null;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  tax_id: string | null;
  business_type: string | null;
  role: string | null;
  wholesale_status: string | null;
  account_number: string | null;
  signup_store: string | null;
  fishbowl_customer: string | null;
  fishbowl_customer_id: string | null;
  customer_kind: "returning" | "new" | null;
  /** "Yes, that's us" on a match Julie must check (migration 20261203020000). */
  claimed_fishbowl_customer?: string | null;
  claimed_fishbowl_customer_id?: string | null;
  claim_via?: string | null;
  claimed_at?: string | null;
};

export type AddressRow = {
  id: string;
  profile_id: string;
  label: string | null;
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  postal_code: string;
  country: string | null;
  is_default_shipping: boolean;
  is_default_billing: boolean;
};

export type MatchCandidate = {
  customerId: string;
  name: string;
  /** City + state on file, so the buyer can tell it's their shop. */
  city: string | null;
  state: string | null;
  via: CustomerMatch["via"] | "address";
  /** The buyer's own street line the address match was made on. */
  street?: string | null;
};

export async function loadProfile(admin: SupabaseClient, id: string): Promise<ProfileRow | null> {
  const { data, error } = await admin.from("storefront_profiles").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as ProfileRow | null) ?? null;
}

export async function loadAddresses(admin: SupabaseClient, profileId: string): Promise<AddressRow[]> {
  const { data, error } = await admin
    .from("addresses")
    .select("*")
    .eq("profile_id", profileId)
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as AddressRow[];
}

export const billToOf = (a: AddressRow[]) => a.find((x) => x.is_default_billing) ?? a[0] ?? null;
export const shipToOf = (a: AddressRow[]) => a.find((x) => x.is_default_shipping) ?? billToOf(a);

/**
 * Is this Fishbowl customer a SHARED one — a single customer that many
 * different people's orders are booked under? The retail web orders live on a
 * few of these (thousands of shoppers each), and so do storefront orders
 * parked on "TEST CUSTOMER #1". No wholesale account may ever be matched,
 * claimed, proved or linked to one: linking shows the customer's whole order
 * history and copies its ship-tos — here, other people's names and home
 * addresses. (A shopper who later opens a wholesale account from home would
 * otherwise match on their own email or street.)
 *
 * Two signs, read off the customer's orders (Fishbowl customers aren't mirrored
 * as a table):
 *  1. ANY order on the WEB channel. That channel is retail and nothing else —
 *     every order under the retail customers is WEB, and no wholesale customer
 *     has one (Blake, 2026-12-04: "if WEB, do not share on the wholesale side").
 *  2. Many different people's names on the orders (looksShared) — the backstop
 *     for a shared customer that isn't WEB, like the GIFT-channel test customer.
 * Fails CLOSED: if the orders can't be read, it's shared.
 */
export const RETAIL_CHANNEL = "WEB";

export async function isSharedCustomer(customerId: string | null | undefined): Promise<boolean> {
  const id = String(customerId ?? "").trim();
  if (!id) return false;
  const { data, error } = await supabaseServer
    .from("sales_orders_raw")
    .select("email, billtoname")
    .eq("customerid", id)
    .order("id", { ascending: false })
    .limit(400);
  if (error) return true;
  const web = await supabaseServer
    .from("sales_orders_raw")
    .select("id", { count: "exact", head: true })
    .eq("customerid", id)
    .eq("channel", RETAIL_CHANNEL);
  if (web.error || (web.count ?? 0) > 0) return true;
  return looksShared((data ?? []) as Array<{ email: string | null; billtoname: string | null }>);
}

/** The one Fishbowl customer this account most likely is, or null. */
export async function findMatch(admin: SupabaseClient, profileId: string): Promise<MatchCandidate | null> {
  const profile = await loadProfile(admin, profileId);
  if (!profile) return null;
  const addresses = await loadAddresses(admin, profileId);
  const ship = shipToOf(addresses);
  const bill = billToOf(addresses);
  const index = await loadCustomerIndex();

  type Hit = { customerId: string; name: string; via: MatchCandidate["via"]; street?: string } | null;
  const tries: Array<() => Hit | Promise<Hit>> = [
    // 1. The buyer's email is already on a Fishbowl customer.
    () =>
      profile.email
        ? matchCustomer(index, { business_name: null, email: profile.email, ship_city: null, ship_state: null })
        : null,
    // 2. A Fishbowl customer is already at their street address — the shop may
    //    sign up under a new name or a new buyer's email, but it's the same door.
    () => matchByAddress([ship, bill]),
    // 3. Same business name (city/state settles a name shared by several).
    () =>
      matchCustomer(index, {
        business_name: profile.business_name,
        email: null,
        ship_city: ship?.city ?? null,
        ship_state: ship?.state ?? null,
      }),
    () =>
      bill && bill !== ship
        ? matchCustomer(index, {
            business_name: profile.business_name,
            email: null,
            ship_city: bill.city,
            ship_state: bill.state,
          })
        : null,
  ];
  let match: Hit = null;
  for (const attempt of tries) {
    const hit = await attempt();
    // Never a shared customer (see isSharedCustomer) — keep looking.
    if (hit && !(await isSharedCustomer(hit.customerId))) {
      match = hit;
      break;
    }
  }
  if (!match) return null;

  const { data } = await supabaseServer
    .from("customer_contact_summary")
    .select("billto_city, billto_state, shipto_city, shipto_state")
    .eq("customerid", match.customerId)
    .maybeSingle();
  return {
    customerId: match.customerId,
    name: match.name,
    city: (data?.shipto_city || data?.billto_city || null) as string | null,
    state: normalizeState(data?.shipto_state || data?.billto_state) || null,
    via: match.via,
    street: match.street ?? null,
  };
}

/**
 * The Fishbowl customer at one of these addresses: same house number, same
 * ZIP, same street (lib/addressMatch.ts). Looks at each customer's bill-to and
 * ship-to on file and at every ship-to their orders went to. When several
 * customers share the door (a shop that changed hands), the one that ordered
 * most recently wins — the buyer still confirms before anything links.
 */
async function matchByAddress(
  addrs: Array<AddressRow | null>,
): Promise<{ customerId: string; name: string; via: "address"; street: string } | null> {
  for (const a of addrs) {
    const key = streetKey(a?.line1);
    const zip = zip5(a?.postal_code);
    if (!a || !key || zip.length !== 5) continue;
    const num = key.number.replace(/[^0-9A-Z]/gi, "");

    const hits = new Map<string, { name: string; last: string }>();
    const { data: summary } = await supabaseServer
      .from("customer_contact_summary")
      .select("customerid, customer_name, billto_address, billto_zip, shipto_address, shipto_zip, last_order_date")
      .or(`billto_address.ilike.${num} %,shipto_address.ilike.${num} %`)
      .limit(200);
    for (const r of (summary ?? []) as Array<Record<string, string | null>>) {
      const atBill = zip5(r.billto_zip) === zip && sameStreet(r.billto_address, a.line1);
      const atShip = zip5(r.shipto_zip) === zip && sameStreet(r.shipto_address, a.line1);
      if ((atBill || atShip) && r.customerid && r.customer_name) {
        hits.set(String(r.customerid), { name: String(r.customer_name), last: String(r.last_order_date ?? "") });
      }
    }
    if (hits.size === 0) {
      // A ship-to only their orders know about (a second location).
      const { data: orders } = await supabaseServer
        .from("sales_orders_current")
        .select("customerid, shiptoaddress, shiptozip, datecompleted")
        .ilike("shiptoaddress", `${num} %`)
        .limit(500);
      const ids = new Map<string, string>();
      for (const r of (orders ?? []) as Array<Record<string, string | null>>) {
        if (zip5(r.shiptozip) === zip && sameStreet(r.shiptoaddress, a.line1) && r.customerid) {
          const id = String(r.customerid);
          const when = String(r.datecompleted ?? "");
          if (!ids.has(id) || when > (ids.get(id) ?? "")) ids.set(id, when);
        }
      }
      if (ids.size > 0) {
        const { data: names } = await supabaseServer
          .from("customer_contact_summary")
          .select("customerid, customer_name")
          .in("customerid", Array.from(ids.keys()));
        for (const r of (names ?? []) as Array<Record<string, string | null>>) {
          if (r.customerid && r.customer_name) {
            hits.set(String(r.customerid), { name: String(r.customer_name), last: ids.get(String(r.customerid)) ?? "" });
          }
        }
      }
    }
    if (hits.size > 0) {
      const [id, best] = Array.from(hits.entries()).sort((x, y) => y[1].last.localeCompare(x[1].last))[0];
      return { customerId: id, name: best.name, via: "address", street: a.line1 };
    }
  }
  return null;
}

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Ship-to addresses Fishbowl already has for a customer (from its orders),
 * newest first, deduped by street + ZIP.
 */
export async function fishbowlShipTos(customerId: string): Promise<
  Array<{ name: string | null; line1: string; city: string; state: string; postal_code: string; country: string | null }>
> {
  const { data } = await supabaseServer
    .from("sales_orders_current")
    .select("shiptoname, shiptoaddress, shiptocity, shiptostate, shiptozip, shiptocountry, datecompleted")
    .eq("customerid", customerId)
    .order("datecompleted", { ascending: false, nullsFirst: false })
    .limit(200);
  const seen = new Set<string>();
  const out: Array<{ name: string | null; line1: string; city: string; state: string; postal_code: string; country: string | null }> = [];
  for (const r of (data ?? []) as Array<Record<string, string | null>>) {
    const line1 = (r.shiptoaddress ?? "").trim();
    const city = (r.shiptocity ?? "").trim();
    const zip = (r.shiptozip ?? "").trim();
    if (!line1 || !city || !zip) continue;
    const key = `${norm(line1)}|${zip.slice(0, 5)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      name: r.shiptoname?.trim() || null,
      line1,
      city,
      // Fishbowl stores "Nevada"; the store address book uses "NV".
      state: normalizeState(r.shiptostate),
      postal_code: zip,
      country: r.shiptocountry ?? null,
    });
  }
  return out;
}

/**
 * Did the buyer prove they own the sign-up email — by clicking a confirmation
 * link? The shared Supabase project auto-confirms sign-ups (checked
 * 2026-12-03: email_confirmed_at lands milliseconds after created_at), so a
 * confirmation stamped at sign-up proves nothing. Only one stamped later — a
 * real click, if email confirmation is ever switched on — counts.
 */
export async function emailVerified(admin: SupabaseClient, profileId: string): Promise<boolean> {
  const { data, error } = await admin.auth.admin.getUserById(profileId);
  const u = data?.user;
  if (error || !u?.email_confirmed_at) return false;
  return Date.parse(u.email_confirmed_at) - Date.parse(u.created_at) > 60_000;
}

/**
 * The buyer answered. "new" marks the account new. "match" re-runs the match
 * (the store only passes the answer, never a customer id), then:
 *  - a VERIFIED sign-up email that's on the Fishbowl customer → linked now:
 *    approved, $150, past orders and ship-tos;
 *  - anything weaker (street address, business name, unverified email) → a
 *    claim. Anyone who knows a shop's address or name could say "that's us",
 *    and linking shows that shop's whole order history, so Julie confirms it
 *    on Storefronts → Accounts first. Until then it's a new, pending shop.
 */
export async function confirmAccount(
  admin: SupabaseClient,
  profileId: string,
  answer: "match" | "new",
): Promise<{
  kind: "returning" | "new";
  customer?: string;
  addressesAdded: number;
  minimum: number;
  claimPending?: boolean;
}> {
  const profile = await loadProfile(admin, profileId);
  if (!profile) throw new Error("Account not found.");
  if (profile.role !== "wholesale") throw new Error("Not a wholesale account.");
  const now = new Date().toISOString();

  if (answer === "new") {
    const { error } = await admin
      .from("storefront_profiles")
      .update({ customer_kind: "new", customer_kind_at: now })
      .eq("id", profileId);
    if (error) throw new Error(error.message);
    return { kind: "new", addressesAdded: 0, minimum: MINIMUM_NEW };
  }

  const match = await findMatch(admin, profileId);
  if (!match) throw new Error("We couldn't find your account on file anymore. Choose \"We're new\" and we'll set you up.");

  if (match.via === "email" && (await emailVerified(admin, profileId))) {
    const addressesAdded = await linkAccount(admin, profileId, { customerId: match.customerId, name: match.name });
    return { kind: "returning", customer: match.name, addressesAdded, minimum: MINIMUM_RETURNING };
  }

  const { error } = await admin
    .from("storefront_profiles")
    .update({
      customer_kind: "new",
      customer_kind_at: now,
      claimed_fishbowl_customer: match.name,
      claimed_fishbowl_customer_id: match.customerId,
      claim_via: match.via,
      claimed_at: now,
    })
    .eq("id", profileId);
  if (error) {
    throw new Error(
      /claimed_|schema cache|column/i.test(error.message)
        ? "We couldn't save that just now. Please try again later, or contact us."
        : error.message,
    );
  }
  return { kind: "new", customer: match.name, addressesAdded: 0, minimum: MINIMUM_NEW, claimPending: true };
}

/**
 * Link an account to its Fishbowl customer: returning, approved, any claim
 * cleared, and the ship-tos Fishbowl knows copied into its address book.
 * Returns how many addresses were added. Used for a verified-email match and
 * by Julie confirming a claim (lib/wholesaleApproval.ts).
 */
export async function linkAccount(
  admin: SupabaseClient,
  profileId: string,
  customer: { customerId: string | null; name: string },
): Promise<number> {
  // The last line of defence, whoever is linking (a proof, or staff on
  // Storefronts → Accounts): never to a customer that holds other people's orders.
  if (await isSharedCustomer(customer.customerId)) {
    throw new Error(
      `${customer.name} is a shared Fishbowl customer (many different buyers' orders are booked under it), so an account can't be linked to it.`,
    );
  }
  const now = new Date().toISOString();
  const { error } = await admin
    .from("storefront_profiles")
    .update({
      customer_kind: "returning",
      customer_kind_at: now,
      fishbowl_customer: customer.name,
      fishbowl_customer_id: customer.customerId,
      // Already a Fishbowl customer on terms — nothing more to approve.
      wholesale_status: "approved",
    })
    .eq("id", profileId);
  if (error) throw new Error(error.message);
  // Separate, best-effort: the claim columns may not be migrated yet.
  await admin
    .from("storefront_profiles")
    .update({ claimed_fishbowl_customer: null, claimed_fishbowl_customer_id: null, claim_via: null, claimed_at: null })
    .eq("id", profileId);

  if (!customer.customerId) return 0;
  // Load the ship-tos Fishbowl knows, skipping ones the account already has.
  const existing = await loadAddresses(admin, profileId);
  const have = new Set(existing.map((a) => `${norm(a.line1)}|${a.postal_code.slice(0, 5)}`));
  const shop = (await loadProfile(admin, profileId))?.business_name ?? null;
  const add = (await fishbowlShipTos(customer.customerId))
    .filter((a) => !have.has(`${norm(a.line1)}|${a.postal_code.slice(0, 5)}`))
    .slice(0, 20)
    .map((a) => ({
      profile_id: profileId,
      label: shopFacingName(a.name, { customer: customer.name, shop }) ?? "Ship to",
      line1: a.line1,
      line2: null,
      city: a.city,
      state: a.state,
      postal_code: a.postal_code,
      country: a.country && /united states|^us$|^usa$/i.test(a.country) ? "US" : (a.country ?? "US"),
      is_default_shipping: false,
      is_default_billing: false,
    }));
  if (add.length > 0) await admin.from("addresses").insert(add);
  return add.length;
}

/**
 * The shop sees its OWN name, never Fishbowl's. Blake (2026-12-03): the name
 * on the storefront never changes the Fishbowl customer, and a returning shop
 * linked to "BLUSH HANGER THE" that signed up as "Blake's Store" must see
 * "Blake's Store" on everything it's shown. So a Fishbowl ship-to name that is
 * just the customer name is swapped for the shop's; a real location name
 * ("BLUSH HANGER - MESA") is kept.
 */
export function shopFacingName(
  fishbowlName: string | null | undefined,
  link: { customer: string | null | undefined; shop: string | null | undefined },
): string | null {
  const n = (fishbowlName ?? "").trim();
  const key = (s: string) => s.toUpperCase().replace(/^THE\s+|\s+THE$/g, "").replace(/[^A-Z0-9]/g, "");
  if (link.shop?.trim() && (!n || (link.customer && key(n) === key(link.customer)))) return link.shop.trim();
  return n || null;
}

export type HistoryOrder = {
  soNum: string;
  po: string | null;
  date: string | null;
  status: string;
  total: number;
  shipTo: string | null;
  items: Array<{ part: string; description: string; quantity: number; total: number }>;
};

/** A linked account's Fishbowl orders (synced copy, refreshed 3×/day). */
export async function orderHistory(
  customerId: string,
  names: { customer: string | null; shop: string | null } = { customer: null, shop: null },
  limit = 50,
): Promise<HistoryOrder[]> {
  const { data: sos } = await supabaseServer
    .from("sales_orders_raw")
    .select("*")
    .eq("customerid", customerId)
    // Belt and braces: a retail (WEB) order is never shown to a wholesale
    // account, whatever customer it sits under.
    .or(`channel.is.null,channel.neq.${RETAIL_CHANNEL}`)
    .order("id", { ascending: false })
    .limit(limit);
  const orders = (sos ?? []) as Array<Record<string, unknown>>;
  if (orders.length === 0) return [];
  const { data: lines } = await supabaseServer
    .from("so_items_raw")
    .select("soid, productnum, description, qtyordered, totalprice, typename")
    .in("soid", orders.map((o) => o.id as number));
  const bySo = new Map<number, HistoryOrder["items"]>();
  for (const l of (lines ?? []) as Array<Record<string, unknown>>) {
    if (l.typename !== "Sale" || !l.productnum) continue;
    const arr = bySo.get(l.soid as number) ?? [];
    arr.push({
      part: String(l.productnum),
      description: String(l.description ?? "").replace(/\s*UPC\s*\d{11,14}\s*$/i, ""),
      quantity: Number(l.qtyordered ?? 0),
      total: Number(l.totalprice ?? 0),
    });
    bySo.set(l.soid as number, arr);
  }
  return orders.map((o) => ({
    soNum: String(o.num ?? ""),
    po: (o.customerpo as string | null) || null,
    date: ((o.dateissued ?? o.datecreated ?? o.datecompleted) as string | null) ?? null,
    status: String(o.status ?? ""),
    total: Number(o.totalprice ?? 0),
    shipTo:
      [shopFacingName(o.shiptoname as string | null, names), o.shiptocity, o.shiptostate].filter(Boolean).join(", ") ||
      null,
    items: bySo.get(o.id as number) ?? [],
  }));
}
