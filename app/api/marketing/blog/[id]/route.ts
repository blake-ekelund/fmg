import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabaseServer";
import { requireInternalUser } from "@/lib/email/server-auth";
import { blogPreviewUrl } from "@/lib/blogPreview";
import {
  isBlogBrand,
  isBlogStatus,
  normalizeTags,
  slugify,
  type BlogPostRow,
  type BlogStatus,
} from "@/lib/blogPosts";
import { isBlogAudience, isBlogPurpose } from "@/lib/blog/meta";
import { normalizeBlogBlocks } from "@/lib/blog/normalize";
import { renderBlogBlocks } from "@/lib/blog/render";
import { heroCreditFor } from "@/lib/blog/heroCredit";
import { builderColumnMissing, BUILDER_MIGRATION_HINT } from "@/lib/blog/serverCompat";
import {
  APPROVAL_LEAD_DAYS,
  approvalsOn,
  canApprove,
  contentChanged,
  earliestUnapprovedPublish,
} from "@/lib/approvals";

export const runtime = "nodejs";

/**
 * One blog post.
 *
 *   GET    — the full row, body included.
 *   PATCH  — save fields and/or change status. Status is where the rules live:
 *              scheduled  needs a publish_at; if that time is already past the
 *                         post is simply published instead of queued
 *              published  "publish now": stamps published_at (once) and, when
 *                         no date was set, publish_at too, so the storefront
 *                         shows a sensible post date
 *              draft / archived / ai_draft / human_review / ready
 *                         no side effects; published_at is kept as history
 *   DELETE — soft delete (status='deleted'). The row stays, so the AI
 *            generator's "already written" list keeps seeing the title.
 *
 * Builder posts: when a post has `blocks`, they are the source and `body` is
 * compiled from them here, in the post brand format — a sent body is
 * ignored. Changing the brand re-renders the body in the new brand format.
 * Sending `blocks: null` detaches the post back to plain HTML.
 *
 * Approval (lib/approvals.ts): a post can't go live without sign-off. Publish
 * now needs an approved post or an approver (whose publish counts as the
 * approval); editing an approved post's content voids the approval; and a
 * writer who can't approve has to schedule at least APPROVAL_LEAD_DAYS out.
 *
 * The one thing that can fail on a save is the slug: two LIVE posts on a brand
 * can't share one. That comes back as 409 with a plain message, not a 500.
 */

type PatchBody = {
  title?: unknown;
  slug?: unknown;
  body?: unknown;
  seo_meta?: unknown;
  tags?: unknown;
  hero_image_url?: unknown;
  brand?: unknown;
  status?: unknown;
  publish_at?: unknown;
  blocks?: unknown;
  audience?: unknown;
  purpose?: unknown;
  description?: unknown;
};

const UUID = /^[0-9a-f-]{36}$/i;

/** Statuses the editor may set. `generating` and `deleted` are not choices. */
const SETTABLE: readonly BlogStatus[] = [
  "ai_draft",
  "human_review",
  "ready",
  "draft",
  "scheduled",
  "published",
  "archived",
];

function parseDate(v: unknown): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  if (typeof v !== "string") return undefined;
  const t = Date.parse(v);
  return Number.isNaN(t) ? undefined : new Date(t).toISOString();
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const { id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const { data, error } = await supabaseServer
    .from("blog_posts")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data || data.status === "deleted") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const post = data as unknown as BlogPostRow;
  return NextResponse.json({ post, previewUrl: blogPreviewUrl(post.brand, post.id) });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const { id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  let input: PatchBody;
  try {
    input = (await request.json()) as PatchBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { data: current, error: loadError } = await supabaseServer
    .from("blog_posts")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (loadError) return NextResponse.json({ error: loadError.message }, { status: 500 });
  if (!current || current.status === "deleted") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const existing = current as unknown as BlogPostRow;

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };

  if (input.title !== undefined) {
    if (typeof input.title !== "string" || !input.title.trim()) {
      return NextResponse.json({ error: "A title is required" }, { status: 400 });
    }
    patch.title = input.title.trim();
  }
  if (input.body !== undefined) {
    if (typeof input.body !== "string") {
      return NextResponse.json({ error: "Body must be HTML text" }, { status: 400 });
    }
    patch.body = input.body;
  }
  if (input.seo_meta !== undefined) {
    patch.seo_meta =
      typeof input.seo_meta === "string" && input.seo_meta.trim() ? input.seo_meta.trim() : null;
  }
  if (input.tags !== undefined) patch.tags = normalizeTags(input.tags);
  if (input.hero_image_url !== undefined) {
    patch.hero_image_url =
      typeof input.hero_image_url === "string" ? input.hero_image_url.trim() : "";
  }
  if (input.brand !== undefined) {
    if (!isBlogBrand(input.brand)) {
      return NextResponse.json({ error: "Brand must be Sassy or NI" }, { status: 400 });
    }
    patch.brand = input.brand;
  }

  // Slug: whatever was sent, normalized; empty falls back to the title.
  if (input.slug !== undefined || input.title !== undefined) {
    const raw = typeof input.slug === "string" ? input.slug : (existing.slug ?? "");
    const titleForSlug = (patch.title as string | undefined) ?? existing.title;
    const slug = slugify(raw) || slugify(titleForSlug);
    if (!slug) return NextResponse.json({ error: "Could not derive a URL slug" }, { status: 400 });
    patch.slug = slug;
  }

  // Builder source → body. Runs after brand and hero so a brand switch
  // re-renders, and a hero change updates the "Cover photo by…" credit.
  const brand = (patch.brand as BlogPostRow["brand"] | undefined) ?? existing.brand;
  const sourceBlocks =
    input.blocks !== undefined
      ? input.blocks
      : patch.brand !== undefined || patch.hero_image_url !== undefined
        ? existing.blocks
        : undefined;
  if (input.blocks === null) {
    patch.blocks = null;
  } else if (Array.isArray(sourceBlocks)) {
    const blocks = normalizeBlogBlocks(sourceBlocks, brand);
    const hero = (patch.hero_image_url as string | undefined) ?? existing.hero_image_url;
    patch.blocks = blocks;
    patch.body = renderBlogBlocks(blocks, brand, { heroCredit: await heroCreditFor(hero) });
  }
  if (input.audience !== undefined) patch.audience = isBlogAudience(input.audience) ? input.audience : null;
  if (input.purpose !== undefined) patch.purpose = isBlogPurpose(input.purpose) ? input.purpose : null;
  if (input.description !== undefined) {
    patch.description =
      typeof input.description === "string" && input.description.trim() ? input.description.trim() : null;
  }

  const publishAt = parseDate(input.publish_at);
  if (input.publish_at !== undefined && publishAt === undefined) {
    return NextResponse.json({ error: "Publish date is not a valid date" }, { status: 400 });
  }
  if (publishAt !== undefined) patch.publish_at = publishAt;

  if (input.status !== undefined) {
    if (!isBlogStatus(input.status) || !SETTABLE.includes(input.status)) {
      return NextResponse.json({ error: "That status can't be set here" }, { status: 400 });
    }
    let status: BlogStatus = input.status;
    const effectivePublishAt =
      publishAt !== undefined ? publishAt : existing.publish_at;
    const nowIso = new Date().toISOString();

    if (status === "scheduled") {
      if (!effectivePublishAt) {
        return NextResponse.json(
          { error: "Pick a publish date before scheduling" },
          { status: 400 },
        );
      }
      // A date already behind us means "publish now", not "queue forever".
      if (effectivePublishAt <= nowIso) {
        status = "published";
        patch.published_at = existing.published_at ?? effectivePublishAt;
      }
    }
    if (status === "published") {
      if (!effectivePublishAt) patch.publish_at = nowIso;
      if (!patch.published_at) patch.published_at = existing.published_at ?? nowIso;
    }
    patch.status = status;
  }

  // Approval. Skipped entirely on a database without the approval columns.
  if (approvalsOn(existing)) {
    const nextStatus = (patch.status as BlogStatus | undefined) ?? existing.status;
    const wasLive = existing.status === "published";
    const edited = contentChanged(
      existing as unknown as Record<string, unknown>,
      patch,
      ["title", "body", "hero_image_url", "brand"],
    );
    // A live post stays live through edits; anything not yet out loses its
    // sign-off the moment what was signed off changes.
    let approved = !!existing.approved_at && (wasLive || !edited);
    const goingLive = nextStatus === "published" && !wasLive;
    const needsCheck = goingLive || (input.status === "scheduled" && !approved);
    const approver = needsCheck ? await canApprove(user.id) : false;

    if (goingLive && !approved) {
      if (!approver) {
        return NextResponse.json(
          {
            error:
              "This post needs approval before it can go out. Schedule it for a date and it will be sent for approval.",
          },
          { status: 403 },
        );
      }
      approved = true;
      patch.approved_at = new Date().toISOString();
      patch.approved_by = user.id;
    }
    if (!approved && existing.approved_at) {
      patch.approved_at = null;
      patch.approved_by = null;
    }
    if (input.status === "scheduled" && nextStatus === "scheduled" && !approved && !approver) {
      const at = (patch.publish_at as string | null | undefined) ?? existing.publish_at;
      if (at && Date.parse(at) < earliestUnapprovedPublish()) {
        return NextResponse.json(
          {
            error: `Pick a publish date at least ${APPROVAL_LEAD_DAYS} days out, so there is time to approve it.`,
          },
          { status: 400 },
        );
      }
    }
  }

  let { data, error } = await supabaseServer
    .from("blog_posts")
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();
  let hint: string | undefined;
  if (error && builderColumnMissing(error)) {
    // Pre-migration: keep the compiled body, drop the builder columns.
    const { blocks: _b, audience: _a, purpose: _p, description: _d, ...rest } = patch;
    void _b; void _a; void _p; void _d;
    ({ data, error } = await supabaseServer.from("blog_posts").update(rest).eq("id", id).select("*").single());
    hint = BUILDER_MIGRATION_HINT;
  }

  if (error) {
    if (error.code === "23505") {
      return NextResponse.json(
        { error: "Another live post on this brand already uses that URL slug" },
        { status: 409 },
      );
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  const saved = data as unknown as BlogPostRow;
  // Pre-migration the row has no blocks column; hand the edited blocks back
  // so the builder session carries on instead of flipping to HTML mode.
  if (hint && Array.isArray(patch.blocks)) saved.blocks = patch.blocks as BlogPostRow["blocks"];
  return NextResponse.json({ post: saved, previewUrl: blogPreviewUrl(saved.brand, saved.id), hint });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const { id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const { error } = await supabaseServer
    .from("blog_posts")
    .update({ status: "deleted", updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
