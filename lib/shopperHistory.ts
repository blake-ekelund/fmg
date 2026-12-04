import { createHmac, randomInt, timingSafeEqual } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseServer } from "@/lib/supabaseServer";
import { RETAIL_CHANNEL, loadProfile } from "@/lib/wholesaleOnboarding";
import { allEmails } from "@/lib/wholesaleProofRules";

/**
 * A retail shopper's earlier orders (Blake, 2026-12-04).
 *
 * The retail web orders from before the stores had accounts sit in Fishbowl
 * under a couple of shared customers, thousands of shoppers each. A signed-in
 * shopper may see the ones that are THEIRS, and the only thing that makes an
 * order theirs is its email:
 *
 *  - the account's email must first be CONFIRMED with a 6-digit code — store
 *    accounts are created without an inbox check, so until then anyone could
 *    have typed that address;
 *  - then they see the WEB-channel orders placed with exactly that address,
 *    and nothing else. Never a match on a street address (anyone can type one,
 *    and a household shares it), never another channel, never a wholesale
 *    customer's orders.
 *
 * What's confirmed is the address itself (verified_email): change the
 * account's email and the history closes until the new one is confirmed.
 */

export const CODE_MINUTES = 15;
/** Wrong guesses allowed against one code before it's thrown away. */
export const MAX_ATTEMPTS = 5;
/** Codes that may be sent per hour. */
export const MAX_CODES_PER_HOUR = 3;

type ShopperProfile = {
  id: string;
  verified_email?: string | null;
  email_code_hash?: string | null;
  email_code_expires_at?: string | null;
  email_code_sent_at?: string | null;
  email_codes_sent?: number | null;
  email_code_attempts?: number | null;
};

/** The address the account signs in with — from auth, not the profile row
 *  (which the shopper's own session could have edited). */
async function accountEmail(admin: SupabaseClient, profileId: string): Promise<string | null> {
  const { data, error } = await admin.auth.admin.getUserById(profileId);
  const e = error ? null : data?.user?.email?.trim().toLowerCase();
  return e || null;
}

function hashCode(profileId: string, email: string, code: string): string {
  const key = process.env.STOREFRONT_NOTIFY_SECRET ?? "";
  return createHmac("sha256", key).update(`shopper:${profileId}:${email}:${code}`).digest("hex");
}

const sameHash = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

async function load(admin: SupabaseClient, profileId: string): Promise<{ profile: ShopperProfile; email: string }> {
  const profile = (await loadProfile(admin, profileId)) as unknown as ShopperProfile | null;
  if (!profile) throw new Error("Account not found.");
  if (!("verified_email" in profile)) throw new Error("Email confirmation isn't switched on yet.");
  const email = await accountEmail(admin, profileId);
  if (!email) throw new Error("This account has no email to confirm.");
  return { profile, email };
}

/**
 * Make a code for the account's own email and hand it to the STORE to send.
 * Only its keyed hash is kept; a new code replaces the last and resets the
 * wrong-guess count.
 */
export async function issueEmailCode(
  admin: SupabaseClient,
  profileId: string,
): Promise<{ to: string; code: string; minutes: number }> {
  const { profile, email } = await load(admin, profileId);
  const lastSent = Date.parse(String(profile.email_code_sent_at ?? ""));
  const inWindow = Number.isFinite(lastSent) && Date.now() - lastSent < 60 * 60_000;
  const sent = inWindow ? (profile.email_codes_sent ?? 0) : 0;
  if (sent >= MAX_CODES_PER_HOUR) {
    throw new Error("We've sent a few codes already. Use the latest one, or try again in an hour.");
  }
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const now = new Date();
  const { error } = await admin
    .from("storefront_profiles")
    .update({
      email_code_hash: hashCode(profileId, email, code),
      email_code_expires_at: new Date(now.getTime() + CODE_MINUTES * 60_000).toISOString(),
      // The hour runs from the first code of the batch.
      email_code_sent_at: inWindow ? profile.email_code_sent_at : now.toISOString(),
      email_codes_sent: sent + 1,
      email_code_attempts: 0,
    })
    .eq("id", profileId);
  if (error) throw new Error("We couldn't send a code just now. Please try again later.");
  return { to: email, code, minutes: CODE_MINUTES };
}

export type EmailCheck =
  | { ok: true; email: string }
  | { ok: false; reason: "wrong" | "expired"; attemptsLeft: number };

/** Check the code. Right → that address is confirmed for this account. */
export async function checkEmailCode(admin: SupabaseClient, profileId: string, typed: string): Promise<EmailCheck> {
  const { profile, email } = await load(admin, profileId);
  const attempts = profile.email_code_attempts ?? 0;
  const live =
    !!profile.email_code_hash &&
    attempts < MAX_ATTEMPTS &&
    Date.parse(String(profile.email_code_expires_at ?? "")) > Date.now();
  if (!live) return { ok: false, reason: "expired", attemptsLeft: 0 };

  const code = String(typed ?? "").replace(/\D/g, "");
  // Hashed with the address it was sent to: a code for an old email is no
  // good once the account's email has changed.
  if (code.length !== 6 || !sameHash(hashCode(profileId, email, code), profile.email_code_hash!)) {
    const used = attempts + 1;
    await admin.from("storefront_profiles").update({ email_code_attempts: used }).eq("id", profileId);
    const left = Math.max(0, MAX_ATTEMPTS - used);
    return { ok: false, reason: left === 0 ? "expired" : "wrong", attemptsLeft: left };
  }

  const { error } = await admin
    .from("storefront_profiles")
    .update({
      verified_email: email,
      email_verified_at: new Date().toISOString(),
      email_code_hash: null,
      email_code_expires_at: null,
      email_code_attempts: 0,
    })
    .eq("id", profileId);
  if (error) throw new Error("We couldn't save that just now. Please try again.");
  return { ok: true, email };
}

export type ShopperOrder = {
  soNum: string;
  /** The reference the shopper was given (a web order number), when there is one. */
  po: string | null;
  date: string | null;
  status: string;
  total: number;
  /** Who it shipped to + city/state — their own order, often a gift. */
  shipTo: string | null;
  items: Array<{ part: string; description: string; quantity: number; total: number }>;
};

/**
 * The shopper's earlier web orders: WEB channel, placed with the address this
 * account has confirmed. Empty — and `verified: false` — unless the confirmed
 * address is the one the account uses today.
 */
export async function shopperHistory(
  admin: SupabaseClient,
  profileId: string,
  limit = 60,
): Promise<{ verified: boolean; orders: ShopperOrder[] }> {
  const { profile, email } = await load(admin, profileId);
  if ((profile.verified_email ?? "").trim().toLowerCase() !== email) return { verified: false, orders: [] };

  // ilike narrows it (its wildcards escaped); the exact check below decides.
  const like = email.replace(/[\\%_]/g, (c) => `\\${c}`);
  const { data: sos, error } = await supabaseServer
    .from("sales_orders_raw")
    .select("*")
    .eq("channel", RETAIL_CHANNEL)
    .ilike("email", `%${like}%`)
    .order("id", { ascending: false })
    .limit(limit * 2);
  if (error) throw new Error(error.message);
  const orders = ((sos ?? []) as Array<Record<string, unknown>>)
    .filter((o) => allEmails(o.email as string | null).includes(email))
    .filter((o) => !/void|cancel|expired/i.test(String(o.status ?? "")))
    .slice(0, limit);
  if (orders.length === 0) return { verified: true, orders: [] };

  const { data: lines } = await supabaseServer
    .from("so_items_raw")
    .select("soid, productnum, description, qtyordered, totalprice, typename")
    .in("soid", orders.map((o) => o.id as number));
  const bySo = new Map<number, ShopperOrder["items"]>();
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
  return {
    verified: true,
    orders: orders.map((o) => ({
      soNum: String(o.num ?? ""),
      po: (o.customerpo as string | null) || null,
      date: ((o.dateissued ?? o.datecreated ?? o.datecompleted) as string | null) ?? null,
      status: String(o.status ?? ""),
      total: Number(o.totalprice ?? 0),
      shipTo: [o.shiptoname, o.shiptocity, o.shiptostate].filter(Boolean).join(", ") || null,
      items: bySo.get(o.id as number) ?? [],
    })),
  };
}
