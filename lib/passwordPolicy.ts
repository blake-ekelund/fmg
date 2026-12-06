/**
 * The password rules for FMG staff and rep logins, from Amazon's Data
 * Protection Policy for SP-API developers (section 1.4.1):
 *   - at least 12 characters;
 *   - an upper-case letter, a lower-case letter, a number and a special character;
 *   - no part of the person's name;
 *   - not one of their last 10 passwords;
 *   - kept at least 1 day before it can be changed again;
 *   - expires after 365 days.
 *
 * No server-only imports: the forms use it to check as you type, and
 * lib/staffSecurity.ts uses it again before anything is saved (the history
 * and the dates are checked there, where they are stored).
 *
 * Store shoppers share the sign-in system but never come through here.
 */
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_AGE_DAYS = 365;
export const PASSWORD_MIN_AGE_HOURS = 24;
export const PASSWORD_HISTORY = 10;

export type PasswordPerson = { firstName?: string | null; lastName?: string | null; email?: string | null };

export type PasswordRule = { key: "length" | "upper" | "lower" | "number" | "special" | "name"; label: string; ok: boolean };

/** The words that count as "part of your name": name parts and the email's own name, 3 letters or longer. */
export function nameParts(person: PasswordPerson): string[] {
  const local = (person.email ?? "").split("@")[0] ?? "";
  const words = [person.firstName ?? "", person.lastName ?? "", ...local.split(/[^A-Za-z]+/)]
    .flatMap((w) => w.trim().split(/\s+/))
    .map((w) => w.toLowerCase().replace(/[^a-z]/g, ""))
    .filter((w) => w.length >= 3);
  return [...new Set(words)];
}

/** Every rule that can be checked from the password alone, each marked met or not. */
export function passwordRules(password: string, person: PasswordPerson = {}): PasswordRule[] {
  const lower = password.toLowerCase();
  return [
    { key: "length", label: `At least ${PASSWORD_MIN_LENGTH} characters`, ok: password.length >= PASSWORD_MIN_LENGTH },
    { key: "upper", label: "An upper-case letter", ok: /[A-Z]/.test(password) },
    { key: "lower", label: "A lower-case letter", ok: /[a-z]/.test(password) },
    { key: "number", label: "A number", ok: /[0-9]/.test(password) },
    { key: "special", label: "A special character (such as ! ? # $ -)", ok: /[^A-Za-z0-9\s]/.test(password) },
    { key: "name", label: "No part of your name", ok: password.length > 0 && !nameParts(person).some((w) => lower.includes(w)) },
  ];
}

/** Why this password can't be used, in words for the person; empty when it can. */
export function passwordProblems(password: string, person: PasswordPerson = {}): string[] {
  const words: Record<PasswordRule["key"], string> = {
    length: `Use at least ${PASSWORD_MIN_LENGTH} characters.`,
    upper: "Add an upper-case letter.",
    lower: "Add a lower-case letter.",
    number: "Add a number.",
    special: "Add a special character, such as ! ? # $ or -.",
    name: "Leave your name out of it.",
  };
  return passwordRules(password, person)
    .filter((r) => !r.ok)
    .map((r) => words[r.key]);
}

const DAY = 24 * 60 * 60 * 1000;

/** Whole days until the password expires (0 or less = expired). Null = we don't know when it was set. */
export function passwordDaysLeft(changedAt: string | null | undefined, now: Date = new Date()): number | null {
  const at = changedAt ? Date.parse(changedAt) : NaN;
  if (!Number.isFinite(at)) return null;
  return Math.ceil((at + PASSWORD_MAX_AGE_DAYS * DAY - now.getTime()) / DAY);
}

/** Was the password changed too recently to change again? */
export function passwordTooNew(changedAt: string | null | undefined, now: Date = new Date()): boolean {
  const at = changedAt ? Date.parse(changedAt) : NaN;
  return Number.isFinite(at) && now.getTime() - at < PASSWORD_MIN_AGE_HOURS * 60 * 60 * 1000;
}
