import { supabaseServer } from "@/lib/supabaseServer";
import { APPROVAL_LEAD_DAYS } from "@/lib/approvalRules";

/**
 * Post approvals — blog posts and social posts cannot go out without sign-off.
 *
 * The rule, in one place:
 *   • Scheduling a post is how it is sent for approval. A scheduled post with
 *     no `approved_at` is HELD — it shows on the dashboard's Approvals card
 *     and does not go out when its time passes.
 *   • Only an approver (owner or admin) can approve, and an approver
 *     publishing a post right now counts as approving it.
 *   • Changing a post's content after it was approved voids the approval.
 *   • A blog post scheduled by someone who can't approve must be at least
 *     APPROVAL_LEAD_DAYS out, so the approver always has that long.
 *
 * Enforcement lives where posts actually go out: the storefront view and the
 * pg_cron step for blogs (migration 20261129040000), the publish cron for
 * social (lib/social/publish.ts), and the two "publish now" API routes.
 *
 * Before that migration is applied the columns don't exist: every helper here
 * degrades (nothing listed, `ready` false) and posts go out as they used to.
 */

export type ApprovalKind = "blog" | "social";

export { APPROVAL_LEAD_DAYS };

export type PendingPost = {
  kind: ApprovalKind;
  id: string;
  brand: string;
  title: string;
  /** Caption / description snippet. */
  detail: string;
  /** When it is scheduled to go out. */
  plannedAt: string;
};

const TABLE: Record<ApprovalKind, string> = { blog: "blog_posts", social: "social_posts" };
const WHEN: Record<ApprovalKind, string> = { blog: "publish_at", social: "scheduled_at" };
type Row = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === "string" ? v : "");

export const APPROVALS_MIGRATION_HINT =
  "Approvals need a database update first — run supabase/migrations/20261129040000_post_approval_required.sql.";

export const approvalColumnMissing = (msg: string | undefined): boolean =>
  !!msg && /approved_(at|by)/i.test(msg);

/** Whether a loaded row comes from a database that has the approval columns. */
export const approvalsOn = (row: object): boolean => "approved_at" in row;

/** Owner and admin approve. */
export async function canApprove(userId: string): Promise<boolean> {
  const { data } = await supabaseServer.from("profiles").select("access").eq("id", userId).maybeSingle();
  const access = (data as { access: string | null } | null)?.access ?? "";
  return access === "owner" || access === "admin";
}

/** True when any of `keys` is being set to something different from what's saved. */
export function contentChanged(
  saved: Record<string, unknown>,
  incoming: Record<string, unknown>,
  keys: readonly string[],
): boolean {
  // An empty string and "nothing saved" are the same thing to a reader.
  const norm = (v: unknown) => JSON.stringify(v === "" || v === undefined ? null : v);
  return keys.some((k) => incoming[k] !== undefined && norm(incoming[k]) !== norm(saved[k]));
}

/** Earliest publish date a non-approver may schedule a blog post for. */
export function earliestUnapprovedPublish(now = Date.now()): number {
  return now + APPROVAL_LEAD_DAYS * 86_400_000;
}

/** Approve a scheduled post. */
export async function approvePost(kind: ApprovalKind, id: string, userId: string): Promise<void> {
  const { data, error } = await supabaseServer
    .from(TABLE[kind])
    .update({ approved_at: new Date().toISOString(), approved_by: userId })
    .eq("id", id)
    .eq("status", "scheduled")
    .select("id");
  if (error) throw new Error(approvalColumnMissing(error.message) ? APPROVALS_MIGRATION_HINT : error.message);
  if (!data?.length) throw new Error("Only a scheduled post can be approved.");
}

/** Send a scheduled post back to its writer: it becomes a draft again. */
export async function sendBackPost(kind: ApprovalKind, id: string): Promise<void> {
  const { data, error } = await supabaseServer
    .from(TABLE[kind])
    .update({ status: "draft", approved_at: null, approved_by: null, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "scheduled")
    .select("id");
  if (error) throw new Error(approvalColumnMissing(error.message) ? APPROVALS_MIGRATION_HINT : error.message);
  if (!data?.length) throw new Error("Only a scheduled post can be sent back.");
}

/**
 * Scheduled posts with no approval yet, soonest first.
 *
 * `dueWithinDays` keeps only the ones going out within that many days from
 * now (anything already past its time included). The dashboard passes 2:
 * Blake's rule is that it asks for approval only on what is about to go out,
 * not on the whole schedule.
 */
export async function listPendingPosts(
  brand: string | null,
  dueWithinDays?: number,
): Promise<{ ready: boolean; posts: PendingPost[] }> {
  const cutoff = dueWithinDays === undefined ? null : new Date(Date.now() + dueWithinDays * 86_400_000).toISOString();
  const read = (kind: ApprovalKind, cols: string) => {
    let q = supabaseServer
      .from(TABLE[kind])
      .select(cols)
      .eq("status", "scheduled")
      .is("approved_at", null)
      .not(WHEN[kind], "is", null)
      .order(WHEN[kind], { ascending: true })
      .order("id", { ascending: true })
      .limit(50);
    if (brand) q = q.eq("brand", brand);
    if (cutoff) q = q.lte(WHEN[kind], cutoff);
    return q.returns<Row[]>();
  };

  const [s, b] = await Promise.all([
    read("social", "id, brand, title, caption, scheduled_at"),
    read("blog", "id, brand, title, seo_meta, publish_at"),
  ]);
  for (const r of [s, b]) {
    if (r.error) {
      if (approvalColumnMissing(r.error.message)) return { ready: false, posts: [] };
      throw new Error(r.error.message);
    }
  }

  const posts: PendingPost[] = [
    ...(s.data ?? []).map((r) => {
      const caption = str(r.caption).replace(/\s+/g, " ").trim();
      const title = str(r.title).trim();
      return {
        kind: "social" as const,
        id: str(r.id),
        brand: str(r.brand),
        title: title || caption.slice(0, 80) || "Untitled post",
        detail: title ? caption : "",
        plannedAt: str(r.scheduled_at),
      };
    }),
    ...(b.data ?? []).map((r) => ({
      kind: "blog" as const,
      id: str(r.id),
      brand: str(r.brand),
      title: str(r.title).trim() || "Untitled post",
      detail: str(r.seo_meta).trim(),
      plannedAt: str(r.publish_at),
    })),
  ].sort((a, c) => a.plannedAt.localeCompare(c.plannedAt));

  return { ready: true, posts };
}
