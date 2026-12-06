/**
 * Sign-in lock: ten wrong passwords in a row lock a staff or rep account's
 * sign-in for 30 minutes (Amazon's Data Protection Policy asks for a lock
 * after 10 failed attempts).
 *
 * The FMG sign-in page signs in through /api/auth/sign-in, which calls
 * signInGuarded() here: it refuses while the lock is on (even with the right
 * password), counts a wrong password, and clears the count on a correct one.
 * A password reset clears it too (clearSignInLock from changePassword), so
 * "Forgot?" is the way back in without waiting.
 *
 * Only emails that belong to staff or reps are counted; shoppers sign in on
 * the stores, not here.
 *
 * Known limits:
 *  - Supabase Auth itself still answers a password sent straight to it,
 *    because shoppers share the project. Those tries are held back by
 *    Supabase's own rate limit, not by this count.
 *  - Until migration 20261206010000 is applied nothing is counted and sign-in
 *    works as before.
 */
import { createClient } from "@supabase/supabase-js";
import { supabaseServer } from "@/lib/supabaseServer";
import { isStaffProfile } from "@/lib/staff";

export const SIGN_IN_MAX_FAILURES = 10;
export const SIGN_IN_LOCK_MINUTES = 30;
/** From this many tries left, the sign-in page says how many remain. */
const WARN_WHEN_LEFT = 3;

const TABLE = "staff_sign_in_attempts";

export type SignInResult =
  | { ok: true; accessToken: string; refreshToken: string }
  | { ok: false; status: number; error: string };

const minutesLeft = (until: string): number => Math.max(1, Math.ceil((new Date(until).getTime() - Date.now()) / 60_000));

export function lockedMessage(until: string): string {
  const m = minutesLeft(until);
  return `Too many wrong passwords. Sign-in for this account is locked for ${m} more minute${m === 1 ? "" : "s"}. To get in sooner, use Forgot? to set a new password.`;
}

export function wrongPasswordMessage(failed: number): string {
  const left = SIGN_IN_MAX_FAILURES - failed;
  if (left > WARN_WHEN_LEFT) return "Wrong email or password. Check both and try again.";
  return `Wrong email or password. ${left} more wrong ${left === 1 ? "try" : "tries"} and sign-in is locked for ${SIGN_IN_LOCK_MINUTES} minutes. If you've forgotten it, use Forgot?.`;
}

/** Is this email a staff member's or a rep's? Shopper and unknown emails aren't counted. */
async function isTeamEmail(email: string): Promise<boolean> {
  const { data } = await supabaseServer.from("profiles").select("access, first_name").ilike("email", email.replace(/[%_\\]/g, "\\$&")).limit(5);
  const rows = (data ?? []) as { access: string | null; first_name: string | null }[];
  return rows.some((r) => r.access === "rep" || isStaffProfile(r));
}

/** The lock's end if it is on now; null if not locked (or the table isn't there yet). */
async function lockedUntil(email: string): Promise<string | null> {
  const { data, error } = await supabaseServer.from(TABLE).select("locked_until").eq("email", email).maybeSingle();
  if (error || !data) return null;
  const until = (data as { locked_until: string | null }).locked_until;
  return until && new Date(until).getTime() > Date.now() ? until : null;
}

export async function clearSignInLock(email: string | null | undefined): Promise<void> {
  if (!email) return;
  await supabaseServer.from(TABLE).delete().eq("email", email.trim().toLowerCase());
}

export async function signInGuarded(rawEmail: string, password: string): Promise<SignInResult> {
  const email = rawEmail.trim().toLowerCase();

  const until = await lockedUntil(email);
  if (until) return { ok: false, status: 423, error: lockedMessage(until) };

  // A throwaway client with the public key: it only checks the password and hands back the session.
  const auth = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }).auth;
  const { data, error } = await auth.signInWithPassword({ email, password });

  if (data?.session) {
    await clearSignInLock(email);
    return { ok: true, accessToken: data.session.access_token, refreshToken: data.session.refresh_token };
  }

  // Only a wrong password counts. Anything else (Supabase busy, email not confirmed) is passed on as it is.
  const wrongPassword = error?.code === "invalid_credentials" || /invalid login credentials/i.test(error?.message ?? "");
  if (!wrongPassword) {
    return { ok: false, status: error?.status && error.status >= 400 ? error.status : 500, error: `Sign-in didn't go through: ${error?.message ?? "no answer from the sign-in service"}. Try again in a minute.` };
  }

  if (!(await isTeamEmail(email))) return { ok: false, status: 401, error: wrongPasswordMessage(0) };

  const counted = await supabaseServer.rpc("staff_sign_in_failed", { p_email: email, p_max: SIGN_IN_MAX_FAILURES, p_lock_minutes: SIGN_IN_LOCK_MINUTES });
  const row = (Array.isArray(counted.data) ? counted.data[0] : counted.data) as { failed: number; locked_until: string | null } | null;
  if (counted.error || !row) {
    // Migration not applied yet: sign-in still works, without the count.
    if (counted.error) console.error("[security] a wrong password wasn't counted", counted.error.message);
    return { ok: false, status: 401, error: wrongPasswordMessage(0) };
  }
  if (row.locked_until && new Date(row.locked_until).getTime() > Date.now()) {
    console.warn("[security] sign-in locked after", row.failed, "wrong passwords:", email);
    return { ok: false, status: 423, error: lockedMessage(row.locked_until) };
  }
  return { ok: false, status: 401, error: wrongPasswordMessage(row.failed) };
}
