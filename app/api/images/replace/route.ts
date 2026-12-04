import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabaseServer";
import { requireInternalUser } from "@/lib/email/server-auth";
import { canEditCatalog, CATALOG_READ_ONLY_MESSAGE } from "@/lib/catalogAccess";
import { LIBRARY_BUCKET } from "@/lib/images/registry";
import { parseLibraryKey } from "@/lib/images/usage";
import { replaceEverywhere, replaceOnProduct } from "@/lib/images/replace";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * POST /api/images/replace — swap a photo for a new file and keep its title,
 * alt text, description, tags and place (multipart form).
 *
 *   file    the new image
 *   target  JSON, one of:
 *     { photoId }  one photo on a product page (media_kit_assets.id)
 *     { key }      an Image Library image ("<path>" or "media-kit:<path>"):
 *                  replaced everywhere it is used
 *
 * See lib/images/replace.ts for what moves. Product and fragrance photos
 * change the catalog, so view-only roles can only replace library images
 * they uploaded themselves.
 */

const MAX_BYTES = 40 * 1024 * 1024;

export async function POST(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof Blob) || !file.type.startsWith("image/")) {
    return NextResponse.json({ error: "That file isn't an image." }, { status: 400 });
  }
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "Images must be under 40 MB." }, { status: 400 });
  let target: { photoId?: unknown; key?: unknown };
  try {
    target = JSON.parse(String(form?.get("target") ?? "")) as typeof target;
  } catch {
    return NextResponse.json({ error: "Missing the photo to replace." }, { status: 400 });
  }
  const bytes = Buffer.from(await file.arrayBuffer());

  try {
    if (typeof target.photoId === "string" && target.photoId) {
      if (!canEditCatalog(user.access)) return NextResponse.json({ error: CATALOG_READ_ONLY_MESSAGE }, { status: 403 });
      return NextResponse.json(await replaceOnProduct({ photoId: target.photoId, bytes, contentType: file.type, userId: user.id }));
    }

    const key = typeof target.key === "string" ? target.key.trim() : "";
    if (!key || key.includes("..") || key.startsWith("/") || key.startsWith("unsplash:") || !/\.(png|jpe?g|gif|webp)$/i.test(key)) {
      return NextResponse.json({ error: "That image can't be replaced." }, { status: 400 });
    }
    const where = parseLibraryKey(key);
    if (!canEditCatalog(user.access)) {
      // View-only roles: library images they added themselves, nothing else.
      const { data } = await supabaseServer.from("email_asset_meta").select("uploaded_by").eq("path", key).maybeSingle();
      const own = where.bucket === LIBRARY_BUCKET && (data as { uploaded_by?: string | null } | null)?.uploaded_by === user.id;
      if (!own) return NextResponse.json({ error: "You can replace images you added yourself. Ask Blake or Brooke for the others." }, { status: 403 });
    }
    return NextResponse.json(await replaceEverywhere({ bucket: where.bucket, path: where.path, bytes, contentType: file.type, userId: user.id }));
  } catch (e) {
    const msg = e instanceof Error ? e.message : "The photo couldn't be replaced. Please try again.";
    console.error("[images/replace]", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
