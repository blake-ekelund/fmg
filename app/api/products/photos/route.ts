import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabaseServer";
import { requireCatalogEditor, requireInternalUser } from "@/lib/email/server-auth";
import { removeFragranceImage, removeProductPhoto, syncFragranceImages } from "@/lib/images/registry";

export const runtime = "nodejs";

/** The photo types a product page can assign (media_kit_assets.asset_type). */
const PHOTO_TAGS = ["front", "benefits", "lifestyle", "ingredients", "fragrance", "other"] as const;

/**
 * Product photo details.
 *
 *  GET   ?part=… — per photo id: free-form `tags` plus title / alt text /
 *                  description, `shareWithReps` (false = kept off the rep
 *                  portal's Brand Assets), and `sharedFrom` ({ id, fragrance }) for
 *                  fragrance photos shared across every product with the scent.
 *  PATCH         — reorder `{ part, order: [ids] }` (sets sort_order), or
 *                  update one photo `{ id, assetType?, tags?, title?, altText?,
 *                  description?, shareWithReps? }`; only provided fields
 *                  change. shareWithReps is set on every product that uses
 *                  the same picture (media_kit_assets.share_with_reps,
 *                  migration 20261209000000).
 *
 *  POST          — { sync: part }: re-link this product's shared fragrance
 *                  photos (call after its fragrance changes).
 *  DELETE        — { id } take one photo off this product (a shared one is
 *                  hidden here only), or { fragranceImageId } stop sharing it
 *                  everywhere. Either way only the link goes: the file stays
 *                  in the Image Library, the one place an image is deleted.
 *
 * Type + tags live on `media_kit_assets`. Title / alt / description live in
 * the Image Library's `email_asset_meta` sidecar under the key the library
 * already uses for product photos — "media-kit:<storage_path>" — so a title
 * set here shows in the Image Library too. Nothing here moves the file or
 * changes its URL. Service role, internal staff only (the table's RLS lives
 * outside the repo).
 */

const metaKey = (storagePath: string) => `media-kit:${storagePath}`;

type MetaRow = { path: string; title: string | null; alt_text: string | null; description: string | null };

export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const part = new URL(request.url).searchParams.get("part")?.trim();
  if (!part) return NextResponse.json({ error: "Missing part" }, { status: 400 });

  const { data: assets, error } = await supabaseServer
    .from("media_kit_assets")
    .select("id, storage_path, tags, shared_from, share_with_reps")
    .eq("part", part)
    .then(async (res) =>
      // Before the share_with_reps migration: every photo reads as shared.
      res.error ? supabaseServer.from("media_kit_assets").select("id, storage_path, tags, shared_from").eq("part", part) : res,
    )
    .then(async (res) =>
      // Before the image-registry migration there's no shared_from column.
      res.error ? supabaseServer.from("media_kit_assets").select("id, storage_path, tags").eq("part", part) : res,
    );
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const rows = (assets ?? []) as {
    id: string;
    storage_path: string;
    tags: string[] | null;
    shared_from?: string | null;
    share_with_reps?: boolean | null;
  }[];
  const sharedIds = Array.from(new Set(rows.map((r) => r.shared_from).filter((x): x is string => !!x)));
  const { data: fiRows } = sharedIds.length
    ? await supabaseServer.from("fragrance_images").select("id, fragrance").in("id", sharedIds)
    : { data: [] };
  const fragranceOf = new Map(((fiRows ?? []) as { id: string; fragrance: string }[]).map((f) => [f.id, f.fragrance]));
  const { data: meta } = rows.length
    ? await supabaseServer
        .from("email_asset_meta")
        .select("path, title, alt_text, description")
        .in("path", rows.map((r) => metaKey(r.storage_path)))
    : { data: [] };
  const byKey = new Map(((meta ?? []) as MetaRow[]).map((m) => [m.path, m]));

  const photos: Record<
    string,
    {
      tags: string[];
      title: string | null;
      altText: string | null;
      description: string | null;
      shareWithReps: boolean;
      sharedFrom: { id: string; fragrance: string } | null;
    }
  > = {};
  for (const r of rows) {
    const m = byKey.get(metaKey(r.storage_path));
    photos[r.id] = {
      tags: r.tags ?? [],
      title: m?.title ?? null,
      altText: m?.alt_text ?? null,
      description: m?.description ?? null,
      shareWithReps: r.share_with_reps !== false,
      sharedFrom: r.shared_from ? { id: r.shared_from, fragrance: fragranceOf.get(r.shared_from) ?? "fragrance" } : null,
    };
  }
  return NextResponse.json({ photos });
}

export async function POST(request: Request) {
  const { profile: user, denied } = await requireCatalogEditor(request);
  if (denied) return denied;
  const body = (await request.json().catch(() => null)) as { sync?: string } | null;
  const part = body?.sync?.trim();
  if (!part) return NextResponse.json({ error: "Missing part" }, { status: 400 });
  try {
    return NextResponse.json(await syncFragranceImages({ part }));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Sync failed" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const { profile: user, denied } = await requireCatalogEditor(request);
  if (denied) return denied;
  const body = (await request.json().catch(() => null)) as { id?: string; fragranceImageId?: string } | null;
  try {
    if (body?.fragranceImageId) {
      await removeFragranceImage(body.fragranceImageId);
      return NextResponse.json({ ok: true });
    }
    if (!body?.id) return NextResponse.json({ error: "Missing photo id" }, { status: 400 });
    return NextResponse.json({ ok: true, ...(await removeProductPhoto(body.id)) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Delete failed" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const { profile: user, denied } = await requireCatalogEditor(request);
  if (denied) return denied;

  const body = (await request.json().catch(() => null)) as {
    id?: string;
    part?: string;
    order?: unknown;
    assetType?: string;
    tags?: unknown;
    title?: string;
    altText?: string;
    description?: string;
    shareWithReps?: unknown;
  } | null;

  // Reorder: `{ part, order: [photo ids, first → last] }` sets sort_order 0…n.
  if (body?.order !== undefined) {
    const part = body.part?.trim();
    if (!part || !Array.isArray(body.order) || body.order.some((x) => typeof x !== "string")) {
      return NextResponse.json({ error: "Invalid order" }, { status: 400 });
    }
    const order = body.order as string[];
    const { data: owned, error: ownErr } = await supabaseServer
      .from("media_kit_assets")
      .select("id")
      .eq("part", part);
    if (ownErr) return NextResponse.json({ error: ownErr.message }, { status: 500 });
    const ids = new Set(((owned ?? []) as { id: string }[]).map((r) => r.id));
    if (order.length !== ids.size || order.some((x) => !ids.has(x)) || new Set(order).size !== order.length) {
      return NextResponse.json({ error: "Order must list each of this product's photos once" }, { status: 400 });
    }
    const now = new Date().toISOString();
    const results = await Promise.all(
      order.map((photoId, i) =>
        supabaseServer.from("media_kit_assets").update({ sort_order: i, updated_at: now }).eq("id", photoId),
      ),
    );
    const failed = results.find((r) => r.error);
    if (failed?.error) return NextResponse.json({ error: failed.error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  const id = body?.id?.trim();
  if (!id) return NextResponse.json({ error: "Missing photo id" }, { status: 400 });

  const assetType = body?.assetType?.trim();
  if (assetType !== undefined && !(PHOTO_TAGS as readonly string[]).includes(assetType)) {
    return NextResponse.json({ error: "Invalid photo type" }, { status: 400 });
  }
  let tags: string[] | undefined;
  if (body?.tags !== undefined) {
    if (!Array.isArray(body.tags)) return NextResponse.json({ error: "Invalid tags" }, { status: 400 });
    tags = Array.from(
      new Set(body.tags.map((t) => String(t).trim().toLowerCase().slice(0, 40)).filter(Boolean)),
    ).slice(0, 25);
  }

  const now = new Date().toISOString();
  const assetPatch: Record<string, unknown> = {};
  if (assetType !== undefined) assetPatch.asset_type = assetType;
  if (tags !== undefined) assetPatch.tags = tags;

  // Always read the row (we need its storage path for the details key).
  const { data: asset, error: readErr } = await supabaseServer
    .from("media_kit_assets")
    .select("id, storage_path")
    .eq("id", id)
    .maybeSingle();
  if (readErr) return NextResponse.json({ error: readErr.message }, { status: 500 });
  if (!asset) return NextResponse.json({ error: "Photo not found" }, { status: 404 });

  if (Object.keys(assetPatch).length) {
    const { error } = await supabaseServer
      .from("media_kit_assets")
      .update({ ...assetPatch, updated_at: now })
      .eq("id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Reps on/off: per picture, so every product using this file follows.
  if (body?.shareWithReps !== undefined) {
    if (typeof body.shareWithReps !== "boolean") {
      return NextResponse.json({ error: "Invalid shareWithReps" }, { status: 400 });
    }
    const { error } = await supabaseServer
      .from("media_kit_assets")
      .update({ share_with_reps: body.shareWithReps, updated_at: now })
      .eq("storage_path", (asset as { storage_path: string }).storage_path);
    if (error) {
      const missing = /share_with_reps|schema cache/i.test(error.message);
      return NextResponse.json(
        {
          error: missing
            ? "The reps on/off switch isn't set up in the database yet, so this wasn't saved. Ask Blake to apply migration 20261209000000."
            : error.message,
        },
        { status: missing ? 503 : 500 },
      );
    }
  }

  // Only overwrite the details that were provided; empty strings clear a field.
  const norm = (v: string | undefined) => (v == null ? undefined : v.trim() === "" ? null : v.trim());
  const meta: Record<string, unknown> = {};
  if (body?.title !== undefined) meta.title = norm(body.title);
  if (body?.altText !== undefined) meta.alt_text = norm(body.altText);
  if (body?.description !== undefined) meta.description = norm(body.description);
  if (Object.keys(meta).length) {
    const { error } = await supabaseServer
      .from("email_asset_meta")
      .upsert(
        { path: metaKey((asset as { storage_path: string }).storage_path), ...meta, updated_by: user.id, updated_at: now },
        { onConflict: "path" },
      );
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
