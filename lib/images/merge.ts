import { supabaseServer } from "@/lib/supabaseServer";
import { PRODUCT_BUCKET, metaKey, type Bucket } from "./registry";
import { swapUrlsInContent } from "./replace";
import { parseLibraryKey } from "./usage";

/**
 * Merge duplicate photos into one. SERVER ONLY (service role).
 *
 * The automatic check on upload only catches files that are byte-for-byte the
 * same. Copies saved at another size or quality slip past it, so a person
 * picks the look-alikes and the one to keep:
 *
 *   - every website page, saved section, blog post, email template and bundle
 *     that shows one of the others now shows the kept photo;
 *   - every product and fragrance that had one of the others now has the kept
 *     photo in its place (same photo type, tags, order and main-photo flag; a
 *     product that already had the kept photo just loses the copy);
 *   - the kept photo takes a name, alt text or description from the others
 *     where its own is empty;
 *   - the others leave the library and are deleted after 30 days
 *     (image_delete_queue), the same grace Replace photo gives, so an email
 *     already sent keeps its picture for that long.
 *
 * Keys are the Image Library's: "<path>" for a library upload,
 * "media-kit:<path>" for a product photo. A product or fragrance can only
 * hold a product photo, so a photo that is on a product can't be folded into
 * a library upload: keep a product photo instead.
 */

export type MergeResult = {
  /** Photos folded into the kept one. */
  merged: number;
  /** Products that now show the kept photo. */
  products: number;
  /** Saved pages, sections, posts, emails and bundles that were updated. */
  content: number;
  /** Photos left alone, and why. */
  skipped: { path: string; reason: string }[];
};

type Where = { key: string; bucket: Bucket; path: string };

const OK_PATH = /\.(png|jpe?g|gif|webp)$/i;
function where(key: string): Where | null {
  const k = key.trim();
  if (k.startsWith("unsplash:")) return null;
  const { bucket, path } = parseLibraryKey(k);
  if (!path || path.includes("..") || path.startsWith("/") || path.includes(":") || !OK_PATH.test(path)) return null;
  return { key: metaKey(bucket, path), bucket, path };
}

async function fileExists(w: Where): Promise<boolean> {
  const slash = w.path.lastIndexOf("/");
  const dir = slash >= 0 ? w.path.slice(0, slash) : "";
  const name = slash >= 0 ? w.path.slice(slash + 1) : w.path;
  const { data, error } = await supabaseServer.storage.from(w.bucket).list(dir, { search: name, limit: 100 });
  if (error) throw new Error(error.message);
  return (data ?? []).some((f) => f.name === name);
}

/** The ways the old file's URL can be written in saved content, each paired with the kept file's. */
function urlPairs(old: Where, keep: Where): [string, string][] {
  const enc = (p: string) => p.split("/").map(encodeURIComponent).join("/");
  return Array.from(
    new Map([
      [`${old.bucket}/${old.path}`, `${keep.bucket}/${keep.path}`],
      [`${old.bucket}/${enc(old.path)}`, `${keep.bucket}/${enc(keep.path)}`],
      [`${old.bucket}/${encodeURI(old.path)}`, `${keep.bucket}/${encodeURI(keep.path)}`],
    ]),
  );
}

async function isLinked(path: string): Promise<boolean> {
  const [{ count: links }, { count: fis }] = await Promise.all([
    supabaseServer.from("media_kit_assets").select("id", { count: "exact", head: true }).eq("storage_path", path),
    supabaseServer.from("fragrance_images").select("id", { count: "exact", head: true }).eq("storage_path", path),
  ]);
  return (links ?? 0) + (fis ?? 0) > 0;
}

/** Hand a product photo's fragrances and products to the kept file. Returns the products touched. */
async function moveLinks(oldPath: string, keepPath: string): Promise<string[]> {
  // Fragrances first, so a sync running meanwhile doesn't re-add the old file.
  const { data: fis, error: fiErr } = await supabaseServer.from("fragrance_images").select("id, brand, fragrance").eq("storage_path", oldPath);
  if (fiErr) throw new Error(fiErr.message);
  for (const f of (fis ?? []) as { id: string; brand: string; fragrance: string }[]) {
    const { data: has } = await supabaseServer.from("fragrance_images").select("id").eq("brand", f.brand).eq("fragrance", f.fragrance).eq("storage_path", keepPath).limit(1);
    // The fragrance already has the kept photo: the copy goes (and, with it, the rows it shared to products).
    const q = has?.length
      ? supabaseServer.from("fragrance_images").delete().eq("id", f.id)
      : supabaseServer.from("fragrance_images").update({ storage_path: keepPath }).eq("id", f.id);
    const { error } = await q;
    if (error) throw new Error(error.message);
  }

  type Row = { id: string; part: string; is_primary: boolean | null };
  const [{ data: olds, error }, { data: news }] = await Promise.all([
    supabaseServer.from("media_kit_assets").select("id, part, is_primary").eq("storage_path", oldPath),
    supabaseServer.from("media_kit_assets").select("id, part, is_primary").eq("storage_path", keepPath),
  ]);
  if (error) throw new Error(error.message);
  const kept = new Map(((news ?? []) as Row[]).map((r) => [r.part, r]));
  const now = new Date().toISOString();
  const parts = new Set<string>();
  for (const r of (olds ?? []) as Row[]) {
    const have = kept.get(r.part);
    if (have) {
      // The product already shows the kept photo: drop the copy, and keep "main photo" if the copy had it.
      const { error: delErr } = await supabaseServer.from("media_kit_assets").delete().eq("id", r.id);
      if (delErr) throw new Error(delErr.message);
      if (r.is_primary && !have.is_primary) {
        await supabaseServer.from("media_kit_assets").update({ is_primary: true, updated_at: now }).eq("id", have.id);
        have.is_primary = true;
      }
    } else {
      const { error: upErr } = await supabaseServer.from("media_kit_assets").update({ storage_path: keepPath, updated_at: now }).eq("id", r.id);
      if (upErr) throw new Error(upErr.message);
      kept.set(r.part, r);
    }
    parts.add(r.part);
  }
  return Array.from(parts);
}

type Meta = { path: string; title: string | null; alt_text: string | null; description: string | null };

export async function mergeImages(opts: { keep: string; drop: string[]; userId: string }): Promise<MergeResult> {
  const keep = where(opts.keep);
  if (!keep) throw new Error("Pick a photo to keep.");
  const dropKeys = Array.from(new Set(opts.drop.map((p) => p.trim()))).filter((p) => p && p !== keep.key && p !== opts.keep.trim());
  if (!dropKeys.length) throw new Error("Pick at least two photos to merge.");
  // Everything is about to point at this file: be sure it is there.
  if (!(await fileExists(keep))) throw new Error("The photo to keep is no longer in the library. Refresh the page and try again.");

  const skipped: MergeResult["skipped"] = [];
  const going: Where[] = [];
  const parts = new Set<string>();
  for (const key of dropKeys) {
    const w = where(key);
    if (!w) {
      skipped.push({ path: key, reason: "This kind of photo can't be merged." });
      continue;
    }
    if (w.bucket === PRODUCT_BUCKET) {
      if (keep.bucket === PRODUCT_BUCKET) {
        // 1. Products and fragrances.
        for (const p of await moveLinks(w.path, keep.path)) parts.add(p);
      } else if (await isLinked(w.path)) {
        skipped.push({ path: key, reason: "It is on a product, so the photo to keep must be a product photo too." });
        continue;
      }
    }
    going.push(w);
  }
  if (!going.length) return { merged: 0, products: 0, content: 0, skipped };

  // 2. Saved content: one pass, every old URL to the kept one.
  const content = await swapUrlsInContent(going.flatMap((w) => urlPairs(w, keep)));

  // 3. The kept photo takes what the others had typed, where its own is empty.
  const meta = new Map<string, Meta>();
  const all = [keep.key, ...going.map((w) => w.key)];
  // In chunks: a long list of paths overflows the request URL.
  for (let i = 0; i < all.length; i += 25) {
    const { data } = await supabaseServer.from("email_asset_meta").select("path, title, alt_text, description").in("path", all.slice(i, i + 25));
    for (const m of (data ?? []) as Meta[]) meta.set(m.path, m);
  }
  const mine = meta.get(keep.key);
  const fill: Record<string, unknown> = {};
  for (const k of ["title", "alt_text", "description"] as const) {
    if (mine?.[k]) continue;
    const from = going.map((w) => meta.get(w.key)?.[k]).find((v) => !!v);
    if (from) fill[k] = from;
  }
  if (Object.keys(fill).length) {
    const { error } = await supabaseServer
      .from("email_asset_meta")
      .upsert({ path: keep.key, ...fill, updated_by: opts.userId, updated_at: new Date().toISOString() }, { onConflict: "path" });
    if (error) console.error("[images/merge] details not copied:", error.message);
  }

  // 4. The others leave the library now and are deleted after the 30 days.
  let merged = 0;
  for (const w of going) {
    const { error } = await supabaseServer
      .from("image_delete_queue")
      .upsert({ bucket: w.bucket, path: w.path, reason: "merged", replaced_by: keep.key }, { onConflict: "bucket,path" });
    if (error) {
      skipped.push({ path: w.key, reason: "Its uses were moved to the kept photo, but it couldn't be removed from the library." });
      continue;
    }
    await supabaseServer.from("email_asset_meta").delete().eq("path", w.key);
    merged++;
  }
  // The kept photo must never sit in the delete queue (it may have been merged away once and uploaded again).
  await supabaseServer.from("image_delete_queue").delete().eq("bucket", keep.bucket).eq("path", keep.path);
  return { merged, products: parts.size, content, skipped };
}
