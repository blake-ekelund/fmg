import type { SupabaseClient } from "@supabase/supabase-js";
import { createFishbowlCustomer, exportFishbowlCustomerRows, updateFishbowlCustomer } from "@/lib/fishbowl";
import {
  applyCustomerUpdates,
  compareCustomer,
  UPDATABLE_FIELDS,
  type CompareField,
  type CustomerDiff,
  type SignupDetails,
} from "@/lib/fishbowlCustomerDiff";
import { customerImportRows, fishbowlCustomerName } from "@/lib/fishbowlCustomer";
import { pushOrderEstimate, StockHoldError, recordStockHold } from "@/lib/fishbowlEstimatePush";
import { territoryFor } from "@/lib/fishbowlTerritory";
import { WEB_ORDER_CUSTOM_FIELDS, type InferredTerritory } from "@/lib/territoryInference";
import { orderRef, type StorefrontOrder } from "@/lib/storefrontOrder";
import { billToOf, linkAccount, loadAddresses, loadProfile, shipToOf } from "@/lib/wholesaleOnboarding";

/**
 * Julie's side of wholesale onboarding: approve a NEW account, which creates
 * its Fishbowl customer (territory inferred from where it is), links the
 * account to it, and then pushes every order the buyer placed while waiting.
 * See lib/wholesaleOnboarding.ts for the buyer's side.
 */

/** Who a storefront WHOLESALE order books under, from its account. */
export type AccountBooking = {
  customer: string;
  kind: "returning" | "new" | null;
};

/**
 * Wholesale storefront orders book under their account's own Fishbowl
 * customer. Accounts not linked yet (a new shop Julie hasn't approved) are
 * absent from the map — their orders wait.
 */
export async function bookingsForOrders(
  admin: SupabaseClient,
  orders: StorefrontOrder[],
): Promise<Map<string, AccountBooking>> {
  const ids = Array.from(
    new Set(
      orders
        .filter((o) => o.channel === "wholesale" && (o.source ?? "storefront") === "storefront")
        .map((o) => o.profile_id as string | null | undefined)
        .filter((v): v is string => !!v),
    ),
  );
  const out = new Map<string, AccountBooking>();
  if (ids.length === 0) return out;
  const { data, error } = await admin
    .from("storefront_profiles")
    .select("id, fishbowl_customer, customer_kind")
    .in("id", ids);
  if (error) return out; // columns not migrated yet → nothing linked
  for (const p of data ?? []) {
    const customer = String(p.fishbowl_customer ?? "").trim();
    if (customer) out.set(p.id as string, { customer, kind: (p.customer_kind ?? null) as AccountBooking["kind"] });
  }
  return out;
}

/** Order custom fields for an account: new web customers are house orders. */
export const orderFieldsFor = (b: AccountBooking | undefined) =>
  b?.kind === "new" ? { ...WEB_ORDER_CUSTOM_FIELDS } : undefined;

export type ApproveResult = {
  customer: string;
  number: string;
  territory: InferredTerritory;
  pushed: Array<{ ref: string; soNum: string }>;
  held: Array<{ ref: string; why: string }>;
};

/** What Julie sees before approving: the territory the account will get. */
export async function previewNewCustomer(admin: SupabaseClient, profileId: string) {
  const profile = await loadProfile(admin, profileId);
  if (!profile) throw new Error("Account not found.");
  const addresses = await loadAddresses(admin, profileId);
  const bill = billToOf(addresses);
  if (!bill) throw new Error("This account has no address yet. Ask the buyer to add one on the store's Addresses page.");
  const territory = await territoryFor({ state: bill.state, zip: bill.postal_code });
  return { name: fishbowlCustomerName(profile.business_name ?? ""), territory, billTo: bill, shipTo: shipToOf(addresses) };
}

export async function approveNewAccount(
  admin: SupabaseClient,
  profileId: string,
  by: string,
): Promise<ApproveResult> {
  const profile = await loadProfile(admin, profileId);
  if (!profile) throw new Error("Account not found.");
  if (profile.role !== "wholesale") throw new Error("Only wholesale accounts get a Fishbowl customer.");
  if (profile.fishbowl_customer) {
    throw new Error(`This account is already linked to ${profile.fishbowl_customer} in Fishbowl.`);
  }
  if (!profile.business_name?.trim()) throw new Error("The account has no business name.");

  const addresses = await loadAddresses(admin, profileId);
  const bill = billToOf(addresses);
  const ship = shipToOf(addresses);
  if (!bill) throw new Error("This account has no address yet. Ask the buyer to add one on the store's Addresses page.");

  const territory = await territoryFor({ state: bill.state, zip: bill.postal_code });
  const name = fishbowlCustomerName(profile.business_name);
  const created = await createFishbowlCustomer(
    ({ number, salesman }) =>
      customerImportRows(
        {
          businessName: profile.business_name as string,
          contactName: profile.contact_name ?? "",
          email: profile.email ?? "",
          phone: profile.phone,
          website: profile.website,
          taxId: profile.tax_id,
          businessType: profile.business_type,
          billTo: bill,
          shipTo: ship,
        },
        territory,
        { number, salesman },
      ),
    name,
    territory.agency,
  );

  const now = new Date().toISOString();
  const { error: upErr } = await admin
    .from("storefront_profiles")
    .update({
      wholesale_status: "approved",
      customer_kind: profile.customer_kind ?? "new",
      customer_kind_at: profile.customer_kind ? undefined : now,
      fishbowl_customer: created.name,
      fishbowl_customer_id: String(created.customerId),
      account_number: profile.account_number || created.number,
      fishbowl_created_at: now,
      fishbowl_created_by: by,
    })
    .eq("id", profileId);
  // Julie decided they're a new shop after all: drop any claim (best-effort —
  // the columns may not be migrated yet).
  await admin
    .from("storefront_profiles")
    .update({ claimed_fishbowl_customer: null, claimed_fishbowl_customer_id: null, claim_via: null, claimed_at: null })
    .eq("id", profileId);
  if (upErr) {
    throw new Error(
      `Created ${created.name} in Fishbowl, but couldn't save it on the account (${upErr.message}). Set the account number to ${created.number} by hand.`,
    );
  }

  // Now the orders that waited for approval.
  const { data: waiting } = await admin
    .from("orders")
    .select("*")
    .eq("profile_id", profileId)
    .eq("channel", "wholesale")
    .is("fishbowl_entered_at", null)
    .neq("status", "cancelled")
    .order("created_at", { ascending: true });
  const pushed: ApproveResult["pushed"] = [];
  const held: ApproveResult["held"] = [];
  for (const order of (waiting ?? []) as StorefrontOrder[]) {
    const ref = orderRef(order);
    try {
      const r = await pushOrderEstimate(admin, order, created.name, `${by} (approval)`, {
        orderFields: { ...WEB_ORDER_CUSTOM_FIELDS },
      });
      pushed.push({ ref, soNum: r.soNum });
    } catch (e) {
      if (e instanceof StockHoldError) {
        await recordStockHold(admin, order.id, e.check).catch(() => {});
        held.push({ ref, why: "Point B is short — it goes in by itself once stock lands." });
      } else {
        held.push({ ref, why: e instanceof Error ? e.message : String(e) });
      }
    }
  }

  return { customer: created.name, number: created.number, territory, pushed, held };
}

/** The sign-up details we compare with Fishbowl. */
async function signupDetails(admin: SupabaseClient, profileId: string): Promise<SignupDetails> {
  const profile = await loadProfile(admin, profileId);
  if (!profile) throw new Error("Account not found.");
  const bill = billToOf(await loadAddresses(admin, profileId));
  return {
    businessName: profile.business_name,
    contactName: profile.contact_name,
    email: profile.email,
    phone: profile.phone,
    billTo: bill,
  };
}

/**
 * How the account's sign-up differs from a Fishbowl customer — what Julie
 * sees before linking the two (a buyer's claim, or a customer she picked).
 */
export async function compareWithFishbowl(
  admin: SupabaseClient,
  profileId: string,
  customerName: string,
): Promise<CustomerDiff[]> {
  const signup = await signupDetails(admin, profileId);
  const table = await exportFishbowlCustomerRows(customerName);
  if (table.rows.length === 0) throw new Error(`Fishbowl has no customer named "${customerName}".`);
  return compareCustomer(table, signup);
}

export type LinkResult = {
  customer: string;
  linked: true;
  addressesAdded: number;
  pushed: Array<{ ref: string; soNum: string }>;
  held: Array<{ ref: string; why: string }>;
  /** Fields Fishbowl now has from the sign-up. */
  updated: CompareField[];
  /** Set when the Fishbowl update didn't go through — the link still did. */
  updateError?: string;
};

/**
 * Julie confirms the account IS this Fishbowl customer: link it (approved,
 * returning, ship-tos copied), push the orders it placed while waiting, then
 * bring the Fishbowl record up to date with the sign-up fields she picked.
 * The update is last and can't undo the link: if Fishbowl refuses it, she's
 * told what to change by hand.
 */
export async function linkWithUpdates(
  admin: SupabaseClient,
  profileId: string,
  link: { id: string | null; name: string },
  fields: CompareField[],
  by: string,
): Promise<LinkResult> {
  const profile = await loadProfile(admin, profileId);
  if (!profile) throw new Error("Account not found.");
  const signup = await signupDetails(admin, profileId);
  const addressesAdded = await linkAccount(admin, profileId, { customerId: link.id, name: link.name });

  const { data: waiting } = await admin
    .from("orders")
    .select("*")
    .eq("profile_id", profileId)
    .eq("channel", "wholesale")
    .is("fishbowl_entered_at", null)
    .neq("status", "cancelled")
    .order("created_at", { ascending: true });
  const pushed: LinkResult["pushed"] = [];
  const held: LinkResult["held"] = [];
  for (const order of (waiting ?? []) as StorefrontOrder[]) {
    const ref = orderRef(order);
    try {
      const r = await pushOrderEstimate(admin, order, link.name, `${by} (approval)`);
      pushed.push({ ref, soNum: r.soNum });
    } catch (e) {
      if (e instanceof StockHoldError) {
        await recordStockHold(admin, order.id, e.check).catch(() => {});
        held.push({ ref, why: "Point B is short — it goes in by itself once stock lands." });
      } else {
        held.push({ ref, why: e instanceof Error ? e.message : String(e) });
      }
    }
  }

  const want = fields.filter((f) => UPDATABLE_FIELDS.includes(f));
  let updated: CompareField[] = [];
  let updateError: string | undefined;
  if (want.length > 0) {
    try {
      const r = await updateFishbowlCustomer(link.name, (t) => applyCustomerUpdates(t, signup, want));
      // Confirm by comparing again: a field that still differs didn't take.
      const still = new Set(compareCustomer({ header: r.header, rows: r.after }, signup).map((d) => d.field));
      updated = want.filter((f) => !still.has(f));
      const missed = want.filter((f) => still.has(f));
      if (missed.length) {
        updateError = `Fishbowl didn't take the ${missed.join(", ")} change. Update ${link.name} in Fishbowl by hand.`;
      }
    } catch (e) {
      updateError = `${e instanceof Error ? e.message : String(e)} — the account is linked; update ${link.name} in Fishbowl by hand.`;
    }
  }
  return { customer: link.name, linked: true, addressesAdded, pushed, held, updated, updateError };
}
