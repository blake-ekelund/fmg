import { supabaseServer } from "@/lib/supabaseServer";

/**
 * Post approvals — blog posts and social posts a writer has sent for sign-off.
 *
 * There is no "in review" status. A post waiting for approval is a DRAFT with
 * `review_requested_at` set (migration 20261129010000), so nothing else in the
 * blog or social code has to know approvals exist. Approving = scheduling the
 * post through its normal endpoint, then clearing the stamp here.
 *
 * Until the migration is applied every read returns nothing and `ready` is
 * false, and a request to send for approval says so plainly.
 */

export type ApprovalKind = "blog" | "social";

export type PendingPost = {
  kind: ApprovalKind;
  id: string;
  brand: string;
  title: string;
  /** Caption / description snippet. */
  detail: string;
  /** When it is planned to go out; null = no date picked yet. */
  plannedAt: string | null;
  requestedAt: string;
  /** First name of whoever sent it, when known. */
  requestedBy: string | null;
};

const TABLE: Record<ApprovalKind, string> = { blog: "blog_posts", social: "social_posts" };
type Row = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === "string" ? v : "");

export const APPROVALS_MIGRATION_HINT =
  "Approvals need a database update first — run supabase/migrations/20261129010000_post_review_requests.sql.";

export const reviewColumnMissing = (msg: string | undefined): boolean =>
  !!msg && /review_requested_(at|by)/i.test(msg);

/** Flag a draft for approval. Only drafts can be sent. */
export async function requestReview(kind: ApprovalKind, id: string, userId: string): Promise<void> {
  const { data, error } = await supabaseServer
    .from(TABLE[kind])
    .update({ review_requested_at: new Date().toISOString(), review_requested_by: userId })
    .eq("id", id)
    .eq("status", "draft")
    .select("id");
  if (error) throw new Error(reviewColumnMissing(error.message) ? APPROVALS_MIGRATION_HINT : error.message);
  if (!data?.length) throw new Error("Only a draft can be sent for approval.");
}

/** Clear the flag: approved (already scheduled by the caller), sent back, or withdrawn. */
export async function clearReview(kind: ApprovalKind, id: string): Promise<void> {
  const { error } = await supabaseServer
    .from(TABLE[kind])
    .update({ review_requested_at: null, review_requested_by: null })
    .eq("id", id);
  if (error) throw new Error(reviewColumnMissing(error.message) ? APPROVALS_MIGRATION_HINT : error.message);
}

/** Drafts waiting for approval, oldest request first. */
export async function listPendingPosts(brand: string | null): Promise<{ ready: boolean; posts: PendingPost[] }> {
  const social = async () => {
    let q = supabaseServer
      .from("social_posts")
      .select("id, brand, title, caption, scheduled_at, review_requested_at, review_requested_by")
      .eq("status", "draft")
      .not("review_requested_at", "is", null)
      .order("review_requested_at", { ascending: true })
      .limit(25);
    if (brand) q = q.eq("brand", brand);
    return q;
  };
  const blog = async () => {
    let q = supabaseServer
      .from("blog_posts")
      .select("id, brand, title, seo_meta, publish_at, review_requested_at, review_requested_by")
      .eq("status", "draft")
      .not("review_requested_at", "is", null)
      .order("review_requested_at", { ascending: true })
      .limit(25);
    if (brand) q = q.eq("brand", brand);
    return q;
  };

  const [s, b] = await Promise.all([social(), blog()]);
  for (const r of [s, b]) {
    if (r.error) {
      if (reviewColumnMissing(r.error.message)) return { ready: false, posts: [] };
      throw new Error(r.error.message);
    }
  }
  const socialRows = (s.data ?? []) as Row[];
  const blogRows = (b.data ?? []) as Row[];

  const userIds = Array.from(
    new Set([...socialRows, ...blogRows].map((r) => str(r.review_requested_by)).filter(Boolean)),
  );
  const names = new Map<string, string>();
  if (userIds.length) {
    const { data: people } = await supabaseServer.from("profiles").select("id, first_name").in("id", userIds);
    for (const p of (people ?? []) as { id: string; first_name: string | null }[]) {
      if (p.first_name?.trim()) names.set(p.id, p.first_name.trim());
    }
  }

  const posts: PendingPost[] = [
    ...socialRows.map((r) => {
      const caption = str(r.caption).replace(/\s+/g, " ").trim();
      return {
        kind: "social" as const,
        id: str(r.id),
        brand: str(r.brand),
        title: str(r.title).trim() || caption.slice(0, 80) || "Untitled post",
        detail: str(r.title).trim() ? caption : "",
        plannedAt: str(r.scheduled_at) || null,
        requestedAt: str(r.review_requested_at),
        requestedBy: names.get(str(r.review_requested_by)) ?? null,
      };
    }),
    ...blogRows.map((r) => ({
      kind: "blog" as const,
      id: str(r.id),
      brand: str(r.brand),
      title: str(r.title).trim() || "Untitled post",
      detail: str(r.seo_meta).trim(),
      plannedAt: str(r.publish_at) || null,
      requestedAt: str(r.review_requested_at),
      requestedBy: names.get(str(r.review_requested_by)) ?? null,
    })),
  ].sort((a, b2) => a.requestedAt.localeCompare(b2.requestedAt));

  return { ready: true, posts };
}
