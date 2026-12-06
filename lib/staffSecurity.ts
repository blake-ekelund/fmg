/**
 * Password changes and the sign-in rules for staff and reps, server side.
 *
 * Every password change in FMG goes through changePassword() here, so the
 * rules in lib/passwordPolicy.ts are checked where they can't be skipped, and
 * the two that need memory are kept: the last 10 passwords (as salted scrypt
 * fingerprints) and when it was last changed (365-day expiry, 1-day minimum).
 * The password itself is set with the service role and lives only in Supabase
 * Auth.
 *
 * ENFORCEMENT is a switch, env STAFF_SECURITY_ENFORCE=1. Off (the default):
 * the rules apply to anyone who changes a password, two-step sign-in is asked
 * of anyone who has set it up, and nobody is forced. On: every staff member
 * must have two-step sign-in and a password set under these rules that hasn't
 * expired, and internal API routes refuse a session without the second step
 * (lib/email/server-auth.ts).
 *
 * Known limit: Supabase Auth itself will still accept a password change sent
 * straight to it by a signed-in user, because shoppers share the project and
 * must keep their own looser rule. FMG's own screens never do that.
 */
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { supabaseServer } from "@/lib/supabaseServer";
import { clearSignInLock } from "@/lib/signInLock";
import {
  PASSWORD_HISTORY,
  PASSWORD_MAX_AGE_DAYS,
  passwordDaysLeft,
  passwordProblems,
  passwordTooNew,
  type PasswordPerson,
} from "@/lib/passwordPolicy";

const TABLE = "staff_password_state";

export const securityEnforced = (): boolean => process.env.STAFF_SECURITY_ENFORCE === "1";

type Fingerprint = { salt: string; hash: string };
type State = { changed_at: string; history: Fingerprint[] };

const fingerprint = (password: string, salt = randomBytes(16).toString("hex")): Fingerprint => ({
  salt,
  hash: scryptSync(password, salt, 32).toString("hex"),
});

const matches = (password: string, f: Fingerprint): boolean => {
  try {
    const a = Buffer.from(fingerprint(password, f.salt).hash, "hex");
    const b = Buffer.from(f.hash, "hex");
    return a.length === b.length && timingSafeEqual(a, b);
  } catch {
    return false;
  }
};

/** `ready` false = the table isn't there yet (migration 20261206000000 not applied). */
async function readState(userId: string): Promise<{ ready: boolean; state: State | null }> {
  const { data, error } = await supabaseServer.from(TABLE).select("changed_at, history").eq("user_id", userId).maybeSingle();
  if (error) return { ready: false, state: null };
  const row = data as { changed_at: string; history: unknown } | null;
  return { ready: true, state: row ? { changed_at: row.changed_at, history: Array.isArray(row.history) ? (row.history as Fingerprint[]) : [] } : null };
}

export type PasswordStatus = {
  /** False until the migration is applied: changes still work, without history or expiry. */
  ready: boolean;
  enforced: boolean;
  /** When the password was last set through FMG; null = never (it predates these rules). */
  changedAt: string | null;
  daysLeft: number | null;
  expired: boolean;
  /** Enforcement is on and this person has to choose a new password before going further. */
  mustChange: boolean;
  maxAgeDays: number;
};

export async function passwordStatus(userId: string): Promise<PasswordStatus> {
  const { ready, state } = await readState(userId);
  const daysLeft = passwordDaysLeft(state?.changed_at ?? null);
  const expired = daysLeft !== null && daysLeft <= 0;
  const enforced = securityEnforced();
  return {
    ready,
    enforced,
    changedAt: state?.changed_at ?? null,
    daysLeft,
    expired,
    // Never set under these rules, or run out. Not asked for while the table is missing.
    mustChange: enforced && ready && (!state || expired),
    maxAgeDays: PASSWORD_MAX_AGE_DAYS,
  };
}

/** Thrown for anything the person can fix; the message is shown to them as is. */
export class PasswordRefused extends Error {}

/**
 * Set a new password for this user. `recovering`: they came in through a
 * password-reset email, so the one-day wait doesn't apply (they may have
 * forgotten a password set this morning).
 */
export async function changePassword(input: { userId: string; password: string; recovering?: boolean }): Promise<PasswordStatus> {
  const { data: profile } = await supabaseServer.from("profiles").select("*").eq("id", input.userId).maybeSingle();
  const p = (profile ?? {}) as { first_name?: string | null; last_name?: string | null; email?: string | null };
  const person: PasswordPerson = { firstName: p.first_name, lastName: p.last_name, email: p.email };

  const problems = passwordProblems(input.password, person);
  if (problems.length) throw new PasswordRefused(`That password doesn't meet the rules. ${problems.join(" ")}`);

  const { ready, state } = await readState(input.userId);
  if (state && !input.recovering && passwordTooNew(state.changed_at)) {
    throw new PasswordRefused("You changed your password less than a day ago. It can be changed again tomorrow. If you've forgotten it, sign out and use Forgot? on the sign-in page.");
  }
  if (state?.history.some((f) => matches(input.password, f))) {
    throw new PasswordRefused(`That is one of your last ${PASSWORD_HISTORY} passwords. Choose one you haven't used here before.`);
  }

  const { error } = await supabaseServer.auth.admin.updateUserById(input.userId, { password: input.password });
  if (error) {
    // Supabase's own check (a leaked or too-weak password) reads fine as it is.
    throw new PasswordRefused(/same|different from the old/i.test(error.message) ? "That is your current password. Choose a new one." : `The password wasn't saved: ${error.message}`);
  }

  // A new password (this is how "Forgot?" ends) lifts a sign-in lock.
  await clearSignInLock(p.email).catch(() => {});

  if (ready) {
    const history = [fingerprint(input.password), ...(state?.history ?? [])].slice(0, PASSWORD_HISTORY);
    const saved = await supabaseServer.from(TABLE).upsert({ user_id: input.userId, changed_at: new Date().toISOString(), history });
    if (saved.error) console.error("[security] password changed but its date and history weren't saved", input.userId, saved.error.message);
  }
  return passwordStatus(input.userId);
}

/** Take two-step sign-in off an account, so its owner can set it up again (a lost or replaced phone). */
export async function resetTwoStep(userId: string): Promise<number> {
  const { data, error } = await supabaseServer.auth.admin.mfa.listFactors({ userId });
  if (error) throw new Error(`Couldn't read that account's two-step sign-in: ${error.message}`);
  const factors = data?.factors ?? [];
  for (const f of factors) {
    const gone = await supabaseServer.auth.admin.mfa.deleteFactor({ userId, id: f.id });
    if (gone.error) throw new Error(`Couldn't remove it: ${gone.error.message}`);
  }
  return factors.length;
}
