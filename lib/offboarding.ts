/**
 * Offboarding: taking someone's access away within 24 hours of them leaving.
 *
 * Amazon's Data Protection Policy asks that access is removed within 24 hours
 * of a person leaving or no longer needing it. Removing someone from the Team
 * list (or choosing Remove in an access review) calls offboard() here, which
 *
 *   1. removes their FMG access at once: their role is taken away
 *      (profiles.access → null, so they are no longer staff or a rep anywhere,
 *      lib/staff.ts), their two-step sign-in is removed and their connected
 *      Outlook mailbox is disconnected. The profile is NOT deleted: deleting
 *      it would also delete their saved email templates.
 *   2. opens a record (staff_offboardings) with a checklist of the other
 *      systems FMG uses, where their access has to be closed by hand. Each
 *      item is marked Done or Didn't have it. The 24 hours run from when the
 *      person left (or when FMG was told).
 *
 * The record, with its times, is the evidence that it was done in time.
 *
 * Until migration 20261206040000 is applied, step 1 still happens and no
 * record is kept.
 *
 * GIVING ACCESS BACK (restoreAccess): a removed person's profile is still
 * there without a role, so an owner or admin can put a role back on it from
 * their offboarding record. The record keeps who did it and when, and stops
 * counting as open. They sign in with the password they had; two-step sign-in
 * and their Outlook mailbox have to be set up again by them. The restore
 * columns come from migration 20261206050000; without it the role is still
 * given back and the fact is written into the record's notes instead.
 */
import { supabaseServer } from "@/lib/supabaseServer";
import { STAFF_ROLES, isStaffProfile } from "@/lib/staff";
import { resetTwoStep } from "@/lib/staffSecurity";

export const OFFBOARD_HOURS = 24;
const HOUR = 3_600_000;
const TABLE = "staff_offboardings";

/** The other systems to close. Edit this list as FMG's systems change; open records keep the list they started with. */
export const OFFBOARD_SYSTEMS: { key: string; label: string }[] = [
  { key: "microsoft365", label: "Microsoft 365: email, Outlook and Teams" },
  { key: "fishbowl", label: "Fishbowl" },
  { key: "quickbooks", label: "QuickBooks" },
  { key: "amazon", label: "Amazon Seller Central" },
  { key: "faire", label: "Faire" },
  { key: "markettime", label: "MarketTime" },
  { key: "pointb", label: "Point B warehouse system" },
  { key: "stripe", label: "Stripe" },
  { key: "other-accounts", label: "Other external store or messaging accounts" },
  { key: "social", label: "Facebook, Instagram and Canva" },
  { key: "developer", label: "GitHub, Vercel and Supabase" },
  { key: "shared", label: "Shared logins they knew: passwords changed" },
  { key: "devices", label: "Company laptop, phone and keys returned" },
];

export type ItemState = "done" | "na" | null;
export type OffboardItem = { key: string; label: string; state: ItemState; at: string | null; by: string | null };

export type Offboarding = {
  id: string;
  userId: string | null;
  name: string;
  email: string | null;
  role: string | null;
  leftAt: string;
  startedAt: string;
  startedByName: string;
  source: string;
  fmgRemovedAt: string | null;
  checklist: OffboardItem[];
  completedAt: string | null;
  notes: string | null;
  /** Set when their access was given back (restoreAccess). */
  restoredAt: string | null;
  restoredByName: string | null;
  restoredRole: string | null;
  /** left_at + 24 hours. */
  dueAt: string;
  /** Items still to mark. */
  remaining: number;
  /** Open and past the 24 hours, or closed after them. */
  late: boolean;
};

type Row = {
  id: string; user_id: string | null; name: string; email: string | null; role: string | null; left_at: string; started_at: string;
  started_by_name: string; source: string; fmg_removed_at: string | null; checklist: unknown; completed_at: string | null; notes: string | null;
  restored_at?: string | null; restored_by_name?: string | null; restored_role?: string | null;
};
// "*" so the list still loads before the restore columns exist (migration 20261206050000).
const COLS = "*";

export function toOffboarding(r: Row, now = Date.now()): Offboarding {
  const checklist = Array.isArray(r.checklist) ? (r.checklist as OffboardItem[]) : [];
  const dueMs = new Date(r.left_at).getTime() + OFFBOARD_HOURS * HOUR;
  const finished = r.completed_at ? new Date(r.completed_at).getTime() : now;
  return {
    id: r.id, userId: r.user_id, name: r.name, email: r.email, role: r.role, leftAt: r.left_at, startedAt: r.started_at,
    startedByName: r.started_by_name, source: r.source, fmgRemovedAt: r.fmg_removed_at, checklist, completedAt: r.completed_at, notes: r.notes,
    restoredAt: r.restored_at ?? null, restoredByName: r.restored_by_name ?? null, restoredRole: r.restored_role ?? null,
    dueAt: new Date(dueMs).toISOString(),
    remaining: checklist.filter((i) => !i.state).length,
    late: finished > dueMs,
  };
}

/** Thrown for anything the person can fix; the message is shown as is. */
export class OffboardRefused extends Error {}

/** Take FMG access away. Returns what couldn't be done (empty = all done). The role is the part that matters; if that fails it throws. */
async function removeFmgAccess(userId: string): Promise<string[]> {
  const { error } = await supabaseServer.from("profiles").update({ access: null }).eq("id", userId);
  if (error) throw new Error(`Their access was NOT removed: ${error.message}. Try again, and if it keeps failing ask the developer.`);

  const problems: string[] = [];
  await resetTwoStep(userId).catch((e) => problems.push(`Their two-step sign-in wasn't removed (${e instanceof Error ? e.message : "unknown reason"}).`));
  const mail = await supabaseServer
    .from("user_email_accounts")
    .update({ status: "disconnected", refresh_token_encrypted: "", subscription_id: null, subscription_expires_at: null, subscription_client_state: null, disconnected_at: new Date().toISOString() })
    .eq("user_id", userId);
  if (mail.error) problems.push(`Their connected Outlook mailbox wasn't disconnected (${mail.error.message}).`);
  return problems;
}

export type OffboardResult = { record: Offboarding | null; problems: string[] };

/**
 * Remove someone from the team and open their offboarding record.
 * `leftAt`: when they left or FMG was told; defaults to now.
 */
export async function offboard(input: {
  userId: string;
  by: { id: string; name: string; access: string };
  leftAt?: string | null;
  source?: "team" | "review";
  notes?: string | null;
}): Promise<OffboardResult> {
  const { data } = await supabaseServer.from("profiles").select("*").eq("id", input.userId).maybeSingle();
  const p = data as { id: string; first_name: string | null; last_name?: string | null; email: string | null; access: string | null } | null;
  if (!p || !(p.access === "rep" || isStaffProfile(p))) throw new OffboardRefused("That person isn't on the team (they may have been removed already). Reload the list.");
  if (p.id === input.by.id) throw new OffboardRefused("You can't remove your own access. Ask another owner.");
  if (p.access === "owner") throw new OffboardRefused("An owner can't be removed. Change their role first, then remove them.");

  const now = Date.now();
  let leftMs = input.leftAt ? new Date(input.leftAt).getTime() : now;
  if (!Number.isFinite(leftMs)) throw new OffboardRefused("That date and time couldn't be read. Choose when they left again.");
  if (leftMs > now + 5 * 60_000) throw new OffboardRefused("The time they left can't be in the future. To remove someone on a later day, do it on that day.");
  if (leftMs < now - 366 * 24 * HOUR) throw new OffboardRefused("The time they left is more than a year ago. Check the date.");
  leftMs = Math.min(leftMs, now);

  const problems = await removeFmgAccess(p.id);
  const removedAt = new Date().toISOString();

  const { data: saved, error } = await supabaseServer
    .from(TABLE)
    .insert({
      user_id: p.id,
      name: [p.first_name, p.last_name].filter(Boolean).join(" ").trim() || p.email || "No name",
      email: p.email,
      role: p.access,
      left_at: new Date(leftMs).toISOString(),
      started_by: input.by.id,
      started_by_name: input.by.name,
      source: input.source ?? "team",
      fmg_removed_at: removedAt,
      checklist: OFFBOARD_SYSTEMS.map((s) => ({ ...s, state: null, at: null, by: null })),
      notes: [input.notes?.trim() || null, ...problems].filter(Boolean).join("\n") || null,
    })
    .select(COLS)
    .single();
  if (error || !saved) {
    // Access is gone either way; only the record is missing (migration not applied, most likely).
    console.error("[security] offboarding record not saved", p.id, error?.message);
    problems.push("Their FMG access was removed, but the offboarding record and checklist weren't saved. If the database update (migration 20261206040000) hasn't been applied, apply it; close their other accounts by hand meanwhile.");
    return { record: null, problems };
  }
  return { record: toOffboarding(saved as Row), problems };
}

export async function listOffboardings(): Promise<{ ready: boolean; open: Offboarding[]; closed: Offboarding[] }> {
  const { data, error } = await supabaseServer.from(TABLE).select(COLS).order("started_at", { ascending: false }).limit(200);
  if (error) return { ready: false, open: [], closed: [] };
  const all = ((data ?? []) as Row[]).map((r) => toOffboarding(r));
  // Someone whose access was given back has nothing left to close.
  const isOpen = (o: Offboarding) => !o.completedAt && !o.restoredAt;
  return { ready: true, open: all.filter(isOpen), closed: all.filter((o) => !isOpen(o)) };
}

/** Mark one checklist item Done, Didn't have it, or not yet (null). The record closes when none are left. */
export async function setOffboardItem(input: { id: string; key: string; state: ItemState; by: string }): Promise<Offboarding> {
  const { data, error } = await supabaseServer.from(TABLE).select(COLS).eq("id", input.id).maybeSingle();
  if (error || !data) throw new OffboardRefused("That offboarding couldn't be found. Reload the page.");
  const row = data as Row;
  const checklist = Array.isArray(row.checklist) ? (row.checklist as OffboardItem[]) : [];
  const item = checklist.find((i) => i.key === input.key);
  if (!item) throw new OffboardRefused("That item isn't on this checklist. Reload the page.");
  item.state = input.state;
  item.at = input.state ? new Date().toISOString() : null;
  item.by = input.state ? input.by : null;

  const allDone = checklist.every((i) => i.state);
  const completed_at = allDone ? (row.completed_at ?? new Date().toISOString()) : null;
  const upd = await supabaseServer.from(TABLE).update({ checklist, completed_at }).eq("id", input.id).select(COLS).single();
  if (upd.error || !upd.data) throw new Error(`That wasn't saved: ${upd.error?.message ?? "no answer from the database"}. Try again.`);
  return toOffboarding(upd.data as Row);
}

/** The roles a removed person can be given back: any staff role but owner, or rep for someone who was a rep. */
export function restorableRoles(previous: string | null): string[] {
  return previous === "rep" ? ["rep"] : STAFF_ROLES.filter((r) => r !== "owner");
}

/** Give a removed person a role again, from their offboarding record. */
export async function restoreAccess(input: { id: string; role?: string | null; by: { id: string; name: string } }): Promise<Offboarding> {
  const { data, error } = await supabaseServer.from(TABLE).select(COLS).eq("id", input.id).maybeSingle();
  if (error || !data) throw new OffboardRefused("That offboarding couldn't be found. Reload the page.");
  const row = data as Row;
  if (row.restored_at) throw new OffboardRefused(`${row.name}'s access was already given back. Reload the page.`);
  if (!row.user_id) throw new OffboardRefused("This record isn't linked to an account, so access can't be given back from here. They need a new account: ask the developer to add them.");

  const role = input.role || row.role || "";
  if (!restorableRoles(row.role).includes(role)) throw new OffboardRefused("Choose a role from the list.");

  const { data: prof } = await supabaseServer.from("profiles").select("*").eq("id", row.user_id).maybeSingle();
  const p = prof as { id: string; first_name: string | null; access: string | null } | null;
  if (!p) throw new OffboardRefused(`${row.name}'s account no longer exists, so there is nothing to give access back to. They need a new account: ask the developer to add them.`);
  if (p.access) throw new OffboardRefused(`${row.name} already has access again. Reload the page.`);
  // Staff are recognised by a role AND a name (lib/staff.ts): without a name the role would do nothing.
  if (role !== "rep" && !p.first_name?.trim()) throw new OffboardRefused(`${row.name}'s account has no first name, so a role wouldn't take effect. Ask the developer to fix the account.`);

  const set = await supabaseServer.from("profiles").update({ access: role }).eq("id", p.id);
  if (set.error) throw new Error(`Their access was NOT given back: ${set.error.message}. Try again.`);

  const at = new Date().toISOString();
  let saved = await supabaseServer.from(TABLE).update({ restored_at: at, restored_by_name: input.by.name, restored_role: role }).eq("id", row.id).select(COLS).single();
  if (saved.error) {
    // The restore columns aren't there yet: keep the fact in the notes so the record is still true.
    const note = `Access given back as ${role} on ${at} by ${input.by.name}.`;
    saved = await supabaseServer.from(TABLE).update({ notes: [row.notes, note].filter(Boolean).join("\n"), completed_at: row.completed_at ?? at }).eq("id", row.id).select(COLS).single();
  }
  if (saved.error || !saved.data) {
    console.error("[security] access given back but the record wasn't updated", row.id, saved.error?.message);
    return toOffboarding({ ...row, restored_at: at, restored_by_name: input.by.name, restored_role: role });
  }
  const out = toOffboarding(saved.data as Row);
  // Before the migration the columns don't come back; say it was restored anyway so the screen is right.
  return out.restoredAt ? out : { ...out, restoredAt: at, restoredByName: input.by.name, restoredRole: role };
}
