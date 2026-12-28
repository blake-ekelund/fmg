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
 * Access requires a verified authenticator and a current password record.
 * The database marks out-of-band password changes for renewal without
 * dropping the history. Setup and recovery have their own narrow routes.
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

export function currentStaffPassword(row: { changed_at?: string; requires_reset?: boolean } | null): boolean {
  const at = Date.parse(row?.changed_at ?? "");
  return row?.requires_reset === false && Number.isFinite(at) && at <= Date.now() + 60_000 &&
    (passwordDaysLeft(row.changed_at) ?? 0) > 0;
}

/** Internal requests never need to retrieve the password history. */
export async function staffSessionReady(user: { id: string; aal?: string | null; verifiedFactor?: boolean }): Promise<boolean> {
  if (user.aal !== "aal2" || !user.verifiedFactor) return false;
  const { data, error } = await supabaseServer.from(TABLE).select("changed_at, requires_reset").eq("user_id", user.id).maybeSingle();
  return !error && currentStaffPassword(data);
}

type Fingerprint = { salt: string; hash: string };
type State = { changed_at: string; requires_reset: boolean; history: Fingerprint[] };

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
  const { data, error } = await supabaseServer.from(TABLE).select("changed_at, requires_reset, history").eq("user_id", userId).maybeSingle();
  if (error) return { ready: false, state: null };
  const row = data as { changed_at: string; requires_reset: boolean; history: unknown } | null;
  return { ready: true, state: row ? { changed_at: row.changed_at, requires_reset: row.requires_reset, history: Array.isArray(row.history) ? (row.history as Fingerprint[]) : [] } : null };
}

export type PasswordStatus = {
  /** False when the history store can't be checked. Renewal is blocked until it returns. */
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

export async function passwordStatus(userId: string, enforced = true): Promise<PasswordStatus> {
  const { ready, state } = await readState(userId);
  const daysLeft = passwordDaysLeft(state?.changed_at ?? null);
  const expired = daysLeft !== null && daysLeft <= 0;

  return {
    ready,
    enforced,
    changedAt: state?.changed_at ?? null,
    daysLeft,
    expired,
    mustChange: enforced && (!ready || !currentStaffPassword(state)),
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
export async function changePassword(input: { userId: string; password: string; recovering?: boolean; enforced?: boolean }): Promise<PasswordStatus> {
  const { data: profile, error: profileError } = await supabaseServer.from("profiles").select("*").eq("id", input.userId).maybeSingle();
  if (profileError || !profile) throw new PasswordRefused("Your profile could not be checked. Try again.");
  const p = (profile ?? {}) as { first_name?: string | null; last_name?: string | null; email?: string | null };
  const person: PasswordPerson = { firstName: p.first_name, lastName: p.last_name, email: p.email };

  const problems = passwordProblems(input.password, person);
  if (problems.length) throw new PasswordRefused(`That password doesn't meet the rules. ${problems.join(" ")}`);

  const { ready, state } = await readState(input.userId);
  if (!ready) throw new PasswordRefused("Password history is unavailable. Try again before changing your password.");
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

  const history = [fingerprint(input.password), ...(state?.history ?? [])].slice(0, PASSWORD_HISTORY);
  const saved = await supabaseServer.from(TABLE).upsert({ user_id: input.userId, changed_at: new Date().toISOString(), history, requires_reset: false });
  if (saved.error) throw new PasswordRefused("The password changed, but FMG could not record it. Sign in with the new password and complete setup again.");
  return passwordStatus(input.userId, input.enforced);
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
