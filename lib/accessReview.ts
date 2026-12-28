/**
 * The quarterly access review.
 *
 * Amazon's Data Protection Policy asks that the list of people with access is
 * reviewed at least every quarter and that anyone who no longer needs access
 * loses it. An owner opens the review (Settings → Team), sees everyone who
 * can sign in to FMG or the Rep Portal with when they last did, chooses Keep
 * or Remove for each person, and signs it off. The sign-off is saved with a
 * snapshot of the list as it was (access_reviews), which is the evidence.
 *
 * REMOVE offboards the person (lib/offboarding.ts): it takes their role away
 * (profiles.access → null) and opens their 24-hour checklist. It does not
 * delete their profile: deleting it would also delete what hangs off it (their
 * saved email templates, their mailbox connection). Without a role they are
 * no longer staff or a rep anywhere in FMG (lib/staff.ts), from their next
 * request. Their two-step sign-in is removed too. An owner can't be removed
 * here, and nobody can remove themselves.
 *
 * Until migration 20261206030000 is applied `ready` is false and nothing can
 * be signed off.
 */
import { supabaseServer } from "@/lib/supabaseServer";
import { isStaffProfile } from "@/lib/staff";
import { offboard } from "@/lib/offboarding";

export const ACCESS_REVIEW_EVERY_DAYS = 90;
/** The bell starts reminding owners this many days before it is due. */
export const ACCESS_REVIEW_REMIND_DAYS = 14;

const TABLE = "access_reviews";
const DAY = 86_400_000;

export type AccessPerson = {
  id: string;
  name: string;
  email: string | null;
  access: string;
  addedAt: string | null;
  lastSignInAt: string | null;
  twoStep: boolean;
  passwordChangedAt: string | null;
};

export type Decision = "keep" | "remove";

export type ReviewedPerson = Pick<AccessPerson, "id" | "name" | "email" | "access" | "lastSignInAt" | "twoStep"> & { decision: Decision };

export type AccessReviewRecord = {
  id: string;
  reviewedAt: string;
  reviewedByName: string;
  kept: number;
  removed: number;
  notes: string | null;
  people: ReviewedPerson[];
};

export type AccessReviewStatus = {
  /** False until the migration is applied. */
  ready: boolean;
  everyDays: number;
  lastReviewedAt: string | null;
  lastReviewedBy: string | null;
  /** Null when no review has ever been signed off (it is due now). */
  dueAt: string | null;
  /** Whole days until it is due; 0 or less = due or overdue. Null if never done. */
  daysLeft: number | null;
  due: boolean;
};

type ReviewRow = { id: string; reviewed_at: string; reviewed_by_name: string; kept: number; removed: number; notes: string | null; people: unknown };

const toRecord = (r: ReviewRow): AccessReviewRecord => ({
  id: r.id,
  reviewedAt: r.reviewed_at,
  reviewedByName: r.reviewed_by_name,
  kept: r.kept,
  removed: r.removed,
  notes: r.notes,
  people: Array.isArray(r.people) ? (r.people as ReviewedPerson[]) : [],
});

export function statusFrom(last: { reviewedAt: string; reviewedByName: string } | null, ready: boolean, now = Date.now()): AccessReviewStatus {
  if (!last) return { ready, everyDays: ACCESS_REVIEW_EVERY_DAYS, lastReviewedAt: null, lastReviewedBy: null, dueAt: null, daysLeft: null, due: true };
  const dueMs = new Date(last.reviewedAt).getTime() + ACCESS_REVIEW_EVERY_DAYS * DAY;
  const daysLeft = Math.ceil((dueMs - now) / DAY);
  return {
    ready,
    everyDays: ACCESS_REVIEW_EVERY_DAYS,
    lastReviewedAt: last.reviewedAt,
    lastReviewedBy: last.reviewedByName,
    dueAt: new Date(dueMs).toISOString(),
    daysLeft,
    due: daysLeft <= 0,
  };
}

export async function listAccessReviews(limit = 40): Promise<{ ready: boolean; reviews: AccessReviewRecord[] }> {
  const { data, error } = await supabaseServer
    .from(TABLE)
    .select("id, reviewed_at, reviewed_by_name, kept, removed, notes, people")
    .order("reviewed_at", { ascending: false })
    .limit(limit);
  if (error) return { ready: false, reviews: [] };
  return { ready: true, reviews: ((data ?? []) as ReviewRow[]).map(toRecord) };
}

export async function accessReviewStatus(): Promise<AccessReviewStatus> {
  const { ready, reviews } = await listAccessReviews(1);
  return statusFrom(reviews[0] ?? null, ready);
}

/** Everyone who can sign in to FMG (staff) or the Rep Portal (reps), with what an owner needs to judge each. */
export async function accessRoster(): Promise<AccessPerson[]> {
  const { data, error } = await supabaseServer
    .from("profiles")
    .select("*")
    .not("access", "is", null)
    .order("first_name", { ascending: true })
    .order("id", { ascending: true })
    .limit(5000);
  if (error) throw new Error(`Couldn't read the team list: ${error.message}`);
  type P = { id: string; first_name: string | null; last_name?: string | null; email: string | null; access: string | null; created_at?: string | null };
  const team = ((data ?? []) as P[]).filter((p) => p.access === "rep" || isStaffProfile(p));

  const ids = team.map((p) => p.id);
  const pw = new Map<string, string>();
  if (ids.length) {
    const state = await supabaseServer.from("staff_password_state").select("user_id, changed_at, requires_reset").in("user_id", ids);
    for (const r of (state.data ?? []) as { user_id: string; changed_at: string; requires_reset: boolean }[]) if (r.requires_reset === false) pw.set(r.user_id, r.changed_at);
  }

  // One read per person: shoppers share the sign-in system, so listing every user would be thousands.
  const accounts = await Promise.all(
    team.map(async (p) => {
      const { data: found } = await supabaseServer.auth.admin.getUserById(p.id);
      const u = found?.user;
      return {
        lastSignInAt: u?.last_sign_in_at ?? null,
        twoStep: (u?.factors ?? []).some((f) => f.status === "verified" && f.factor_type === "totp"),
      };
    }),
  );

  return team.map((p, i) => ({
    id: p.id,
    name: [p.first_name, p.last_name].filter(Boolean).join(" ").trim() || p.email || "No name",
    email: p.email,
    access: p.access!,
    addedAt: p.created_at ?? null,
    lastSignInAt: accounts[i].lastSignInAt,
    twoStep: accounts[i].twoStep,
    passwordChangedAt: pw.get(p.id) ?? null,
  }));
}

/** Thrown for anything the owner can fix; the message is shown as is. */
export class ReviewRefused extends Error {}

export async function signOffAccessReview(input: {
  reviewer: { id: string; name: string };
  decisions: Record<string, Decision>;
  notes?: string | null;
}): Promise<{ record: AccessReviewRecord; removed: string[]; problems: string[] }> {
  const { ready } = await listAccessReviews(1);
  if (!ready) throw new ReviewRefused("The review can't be saved yet: the database update for it (migration 20261206030000) hasn't been applied. Apply it, then sign off again.");

  // Decide against the list as it is NOW, not as the screen loaded it.
  const roster = await accessRoster();
  const undecided = roster.filter((p) => input.decisions[p.id] !== "keep" && input.decisions[p.id] !== "remove");
  if (undecided.length) {
    throw new ReviewRefused(`Choose Keep or Remove for everyone before signing off. Still to decide: ${undecided.map((p) => p.name).join(", ")}. If someone was added while you were reviewing, reload the list.`);
  }
  for (const p of roster) {
    if (input.decisions[p.id] !== "remove") continue;
    if (p.id === input.reviewer.id) throw new ReviewRefused("You can't remove your own access in a review. Mark yourself Keep.");
    if (p.access === "owner") throw new ReviewRefused(`${p.name} is an owner and can't be removed in a review. Change their role on the Team list first, then review again.`);
  }

  const people: ReviewedPerson[] = roster.map((p) => ({
    id: p.id,
    name: p.name,
    email: p.email,
    access: p.access,
    lastSignInAt: p.lastSignInAt,
    twoStep: p.twoStep,
    decision: input.decisions[p.id],
  }));
  const toRemove = people.filter((p) => p.decision === "remove");

  // Take access away first, so the record never says "removed" for someone who still has it.
  const removed: string[] = [];
  const problems: string[] = [];
  for (const p of toRemove) {
    try {
      // The same removal as the Team list: access goes now and their 24-hour checklist opens (lib/offboarding.ts).
      const done = await offboard({ userId: p.id, by: { ...input.reviewer, access: "owner" }, source: "review", notes: "Removed in an access review." });
      removed.push(p.name);
      problems.push(...done.problems.map((x) => `${p.name}: ${x}`));
    } catch (e) {
      problems.push(`${p.name}'s access was NOT removed (${e instanceof Error ? e.message : "unknown reason"}). Remove them from the Team list by hand.`);
      p.decision = "keep";
    }
  }

  const notes = [input.notes?.trim() || null, problems.length ? `Not completed: ${problems.join(" ")}` : null].filter(Boolean).join("\n") || null;
  const { data, error } = await supabaseServer
    .from(TABLE)
    .insert({
      reviewed_by: input.reviewer.id,
      reviewed_by_name: input.reviewer.name,
      people,
      kept: people.filter((p) => p.decision === "keep").length,
      removed: removed.length,
      notes,
    })
    .select("id, reviewed_at, reviewed_by_name, kept, removed, notes, people")
    .single();
  if (error || !data) {
    throw new Error(`The review wasn't saved: ${error?.message ?? "no answer from the database"}.${removed.length ? ` Access was already removed for ${removed.join(", ")}.` : ""} Sign off again to record it.`);
  }
  return { record: toRecord(data as ReviewRow), removed, problems };
}
