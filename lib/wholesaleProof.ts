import { createHmac, randomInt, timingSafeEqual } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseServer } from "@/lib/supabaseServer";
import {
  findMatch,
  isSharedCustomer,
  linkAccount,
  loadProfile,
  MINIMUM_RETURNING,
  type ProfileRow,
} from "@/lib/wholesaleOnboarding";
import { firstEmail, maskEmail, matchesAnOrder, normalizeOrderRef } from "@/lib/wholesaleProofRules";

/**
 * Proving "yes, that's us" (Blake, 2026-12-03).
 *
 * A match on a street address or a shop name is something anyone could know,
 * so saying "that's us" was only ever a claim Julie had to confirm. These are
 * the two things a stranger does NOT have, either of which links the account
 * on the spot:
 *
 *  1. EMAIL CODE — a 6-digit code sent to the email already on file for that
 *     Fishbowl customer (shown to the buyer masked). It proves they read the
 *     inbox we already send that shop's invoices to.
 *  2. ORDER NUMBER — the number of any past order / invoice of that customer
 *     (or a real PO number they gave us). It's printed on paperwork only the
 *     shop has.
 *
 * Wrong answers are counted across both; at MAX_ATTEMPTS the account is locked
 * out of proving and goes to Julie as a claim, exactly as before. Nothing about
 * the customer (orders, addresses, the full email) is shown until it's proved.
 */

export const CODE_MINUTES = 15;
export const MAX_ATTEMPTS = 5;
export const MAX_CODES = 3;

type ProofProfile = ProfileRow & {
  proof_code_hash?: string | null;
  proof_code_expires_at?: string | null;
  proof_customer_id?: string | null;
  proof_codes_sent?: number | null;
  proof_attempts?: number | null;
};

function hashCode(profileId: string, customerId: string, code: string): string {
  const key = process.env.STOREFRONT_NOTIFY_SECRET ?? "";
  return createHmac("sha256", key).update(`${profileId}:${customerId}:${code}`).digest("hex");
}

const sameHash = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

// ── Against the data ───────────────────────────────────────────────────────

type Target = { customerId: string; name: string };

/** Who this account says it is: the customer it already claimed, else the
 *  current match. Null once it's linked, or when there's nobody to be. */
async function targetOf(admin: SupabaseClient, profile: ProofProfile): Promise<Target | null> {
  if (profile.role !== "wholesale" || profile.customer_kind === "returning") return null;
  if (profile.claimed_fishbowl_customer_id && profile.claimed_fishbowl_customer) {
    // A claim made before shared customers were ruled out can't be proved.
    if (await isSharedCustomer(profile.claimed_fishbowl_customer_id)) return null;
    return { customerId: profile.claimed_fishbowl_customer_id, name: profile.claimed_fishbowl_customer };
  }
  if (profile.customer_kind) return null; // answered "we're new"
  const m = await findMatch(admin, profile.id);
  return m ? { customerId: m.customerId, name: m.name } : null;
}

async function emailOnFile(customerId: string): Promise<string | null> {
  const { data } = await supabaseServer
    .from("customer_contact_summary")
    .select("email")
    .eq("customerid", customerId)
    .maybeSingle();
  return firstEmail(data?.email as string | null);
}

async function ordersOf(customerId: string): Promise<Array<{ num: string | null; customerpo: string | null }>> {
  const { data } = await supabaseServer
    .from("sales_orders_raw")
    .select("num, customerpo")
    .eq("customerid", customerId)
    .limit(2000);
  return (data ?? []) as Array<{ num: string | null; customerpo: string | null }>;
}

export type ProofOptions = {
  /** The customer they'd be proving they are (null = nothing to prove). */
  customer: string | null;
  /** The email on file, masked — null when there's none to send a code to. */
  maskedEmail: string | null;
  /** The customer has past orders, so an order number can prove it. */
  byOrderNumber: boolean;
  /** Out of tries: it goes to Julie as a claim. */
  locked: boolean;
  attemptsLeft: number;
  /** More codes can still be sent. */
  canSendCode: boolean;
};

const left = (p: ProofProfile) => Math.max(0, MAX_ATTEMPTS - (p.proof_attempts ?? 0));

/** What this account can prove itself with. */
export async function proofOptions(admin: SupabaseClient, profileId: string): Promise<ProofOptions> {
  const profile = (await loadProfile(admin, profileId)) as ProofProfile | null;
  if (!profile) throw new Error("Account not found.");
  const none: ProofOptions = {
    customer: null,
    maskedEmail: null,
    byOrderNumber: false,
    locked: false,
    attemptsLeft: left(profile),
    canSendCode: false,
  };
  // The proof columns ship in migration 20261204020000; without them there's
  // nothing to count tries with, so proving is off and claims go to Julie.
  if (!("proof_attempts" in profile)) return none;
  const target = await targetOf(admin, profile);
  if (!target) return none;
  const [email, orders] = await Promise.all([emailOnFile(target.customerId), ordersOf(target.customerId)]);
  return {
    customer: target.name,
    maskedEmail: email ? maskEmail(email) : null,
    byOrderNumber: orders.some((o) => normalizeOrderRef(o.num).length >= 3),
    locked: left(profile) === 0,
    attemptsLeft: left(profile),
    canSendCode: !!email && (profile.proof_codes_sent ?? 0) < MAX_CODES,
  };
}

/**
 * Make a code for the email on file and hand it to the STORE to send (the
 * store owns the customer-facing mailer and its branding). Only the keyed
 * hash is kept. The address is returned to the store's server only — it is
 * never shown to the buyer unmasked.
 */
export async function issueProofCode(
  admin: SupabaseClient,
  profileId: string,
): Promise<{ to: string; maskedEmail: string; code: string; minutes: number; customer: string }> {
  const profile = (await loadProfile(admin, profileId)) as ProofProfile | null;
  if (!profile) throw new Error("Account not found.");
  if (left(profile) === 0) throw new Error("Too many tries. We'll confirm your account by hand instead.");
  if ((profile.proof_codes_sent ?? 0) >= MAX_CODES) {
    throw new Error("We've already sent the most codes we can. Use the latest one, or an order number.");
  }
  const target = await targetOf(admin, profile);
  if (!target) throw new Error("There's no account on file to verify against.");
  const to = await emailOnFile(target.customerId);
  if (!to) throw new Error("There's no email on file for that account. Use an order number instead.");

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const { error } = await admin
    .from("storefront_profiles")
    .update({
      proof_code_hash: hashCode(profileId, target.customerId, code),
      proof_code_expires_at: new Date(Date.now() + CODE_MINUTES * 60_000).toISOString(),
      proof_customer_id: target.customerId,
      proof_codes_sent: (profile.proof_codes_sent ?? 0) + 1,
    })
    .eq("id", profileId);
  if (error) throw new Error("We couldn't start verification just now. Please try again later.");
  return { to, maskedEmail: maskEmail(to) ?? "the email on file", code, minutes: CODE_MINUTES, customer: target.name };
}

export type ProofResult =
  | { ok: true; kind: "returning"; customer: string; addressesAdded: number; minimum: number }
  | { ok: false; reason: "wrong" | "expired" | "locked" | "unavailable"; attemptsLeft: number };

/**
 * Check the buyer's proof — a code, or an order number. Right: the account is
 * linked now (returning, approved, ship-tos loaded — linkAccount). Wrong: one
 * try used; out of tries → "locked", and the store files it as a claim.
 */
export async function checkProof(
  admin: SupabaseClient,
  profileId: string,
  proof: { code?: string | null; orderNumber?: string | null },
): Promise<ProofResult> {
  const profile = (await loadProfile(admin, profileId)) as ProofProfile | null;
  if (!profile) throw new Error("Account not found.");
  if (!("proof_attempts" in profile)) return { ok: false, reason: "unavailable", attemptsLeft: 0 };
  if (left(profile) === 0) return { ok: false, reason: "locked", attemptsLeft: 0 };
  const target = await targetOf(admin, profile);
  if (!target) return { ok: false, reason: "unavailable", attemptsLeft: left(profile) };

  let proved: "email_code" | "order_number" | null = null;
  let expired = false;
  const code = String(proof.code ?? "").replace(/\D/g, "");
  if (code) {
    const fresh =
      !!profile.proof_code_hash &&
      profile.proof_customer_id === target.customerId &&
      Date.parse(String(profile.proof_code_expires_at ?? "")) > Date.now();
    if (!fresh) expired = true;
    else if (code.length === 6 && sameHash(hashCode(profileId, target.customerId, code), profile.proof_code_hash!)) {
      proved = "email_code";
    }
  } else if (proof.orderNumber && matchesAnOrder(proof.orderNumber, await ordersOf(target.customerId))) {
    proved = "order_number";
  }

  if (!proved) {
    // An expired / never-sent code isn't a guess — don't spend a try on it.
    if (expired) return { ok: false, reason: "expired", attemptsLeft: left(profile) };
    const attempts = (profile.proof_attempts ?? 0) + 1;
    await admin.from("storefront_profiles").update({ proof_attempts: attempts }).eq("id", profileId);
    const remaining = Math.max(0, MAX_ATTEMPTS - attempts);
    return { ok: false, reason: remaining === 0 ? "locked" : "wrong", attemptsLeft: remaining };
  }

  const addressesAdded = await linkAccount(admin, profileId, target);
  await admin
    .from("storefront_profiles")
    .update({ proof_code_hash: null, proof_code_expires_at: null, proof_customer_id: null, proved_via: proved })
    .eq("id", profileId);
  return { ok: true, kind: "returning", customer: target.name, addressesAdded, minimum: MINIMUM_RETURNING };
}
