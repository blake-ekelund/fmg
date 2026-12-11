import { supabaseServer } from "@/lib/supabaseServer";
import { LIBRARY_BUCKET, PRODUCT_BUCKET, metaKey, storeImage, type Bucket, type Stored } from "./registry";
import { imageUsage } from "./usage";

/**
 * Replace a photo with a new file and keep everything typed about it. SERVER
 * ONLY (service role).
 *
 * A stored file's path is its public URL, and browsers and mail proxies cache
 * it for a year, so a replacement is never written over the old file: it is
 * stored as a new file (same folder, same readable name, new fingerprint) and
 * the old one's details and places are handed to it.
 *
 *   replaceOnProduct   one photo on one product page: that product's photo
 *                      row points at the new file (its type, tags, order and
 *                      primary flag stay on the row). A fragrance photo shared
 *                      across products is replaced for all of them, because
 *                      it is one photo by design.
 *   replaceEverywhere  the Image Library's replace: every product and
 *                      fragrance that links to the file, and every page,
 *                      section, blog post, email template and bundle whose
 *                      saved content holds its URL, now use the new file.
 *
 * Title, alt text, description, who-can-use-it and folder are copied to the
 * new file. An old file nothing uses any more is hidden and deleted after 30
 * days (image_delete_queue), so an email already sent keeps its picture.
 */

export type Replaced = {
  url: string;
  path: string;
  /** The key the Image Library uses for the new file. */
  key: string;
  /** The new file is byte-for-byte the one already there: nothing changed. */
  same: boolean;
  products: number;
  /** Saved pages, sections, posts, emails and bundles that were updated. */
  content: number;
};

const KEPT = ["title", "alt_text", "description", "share_scope", "folder", "uploaded_by"] as const;

function nameParts(path: string): { dir: string; base: string } {
  const slash = path.lastIndexOf("/");
  const file = slash >= 0 ? path.slice(slash + 1) : path;
  return {
    dir: slash >= 0 ? path.slice(0, slash) : "library-uploads",
    // "sassy-sea-salt-front-1a2b3c4d.jpg" → "sassy-sea-salt-front"
    base: file.replace(/\.[a-z0-9]+$/i, "").replace(/-[0-9a-f]{8}$/i, ""),
  };
}

async function storeBeside(bucket: Bucket, oldPath: string, bytes: Buffer, contentType: string): Promise<Stored> {
  const { dir, base } = nameParts(oldPath);
  return storeImage({ bytes, contentType, bucket, dir, baseName: base });
}

/** Hand the old file's typed details to the new one. Only filled-in fields are copied. */
async function copyDetails(bucket: Bucket, oldPath: string, newPath: string, userId: string): Promise<void> {
  const read = (cols: string) => supabaseServer.from("email_asset_meta").select(cols).eq("path", metaKey(bucket, oldPath)).maybeSingle();
  let { data, error } = await read(KEPT.join(", "));
  // Older databases may lack folder / uploaded_by.
  if (error) ({ data, error } = await read("title, alt_text, description, share_scope"));
  if (error) throw new Error(error.message);
  const old = (data ?? {}) as unknown as Record<string, unknown>;
  const row: Record<string, unknown> = { path: metaKey(bucket, newPath), updated_by: userId, updated_at: new Date().toISOString() };
  for (const k of KEPT) if (old[k] !== null && old[k] !== undefined && old[k] !== "") row[k] = old[k];
  const { error: upErr } = await supabaseServer.from("email_asset_meta").upsert(row, { onConflict: "path" });
  if (upErr) throw new Error(upErr.message);
}

/** Hide the old file and queue it for deletion, unless something still uses it. */
async function retireIfUnused(bucket: Bucket, oldPath: string, newPath: string): Promise<void> {
  const usage = await imageUsage(bucket, oldPath);
  if (usage.inUse) return;
  const { error } = await supabaseServer
    .from("image_delete_queue")
    .upsert({ bucket, path: oldPath, reason: "replaced", replaced_by: newPath }, { onConflict: "bucket,path" });
  // No queue (pre-migration): leave the old file where it is rather than lose it.
  if (error) return;
  await supabaseServer.from("email_asset_meta").delete().eq("path", metaKey(bucket, oldPath));
}

/** Point product photo rows at the new file; a product that already has the new file just loses the old row. */
async function repoint(rows: { id: string; part: string }[], newPath: string): Promise<number> {
  if (!rows.length) return 0;
  const { data: haveNew } = await supabaseServer.from("media_kit_assets").select("id, part").eq("storage_path", newPath);
  const already = new Set(((haveNew ?? []) as { id: string; part: string }[]).map((r) => r.part));
  const now = new Date().toISOString();
  const parts = new Set<string>();
  for (const r of rows) {
    const q = already.has(r.part)
      ? supabaseServer.from("media_kit_assets").delete().eq("id", r.id)
      : supabaseServer.from("media_kit_assets").update({ storage_path: newPath, updated_at: now }).eq("id", r.id);
    const { error } = await q;
    if (error) throw new Error(error.message);
    parts.add(r.part);
  }
  return parts.size;
}

export async function replaceOnProduct(opts: { photoId: string; bytes: Buffer; contentType: string; userId: string }): Promise<Replaced> {
  const { data: row, error } = await supabaseServer
    .from("media_kit_assets")
    .select("id, part, storage_path, shared_from")
    .eq("id", opts.photoId)
    .maybeSingle()
    .then(async (res) =>
      // Before the image-registry migration there's no shared_from column.
      res.error ? supabaseServer.from("media_kit_assets").select("id, part, storage_path").eq("id", opts.photoId).maybeSingle() : res,
    );
  if (error) throw new Error(error.message);
  if (!row) throw new Error("That photo is no longer on this product. Refresh the page.");
  const r = row as { id: string; part: string; storage_path: string; shared_from?: string | null };
  const oldPath = r.storage_path;

  const stored = await storeBeside(PRODUCT_BUCKET, oldPath, opts.bytes, opts.contentType);
  const done = (same: boolean, products: number): Replaced => ({
    url: stored.url,
    path: stored.path,
    key: metaKey(PRODUCT_BUCKET, stored.path),
    same,
    products,
    content: 0,
  });
  if (stored.path === oldPath) return done(true, 0);

  let products = 1;
  if (r.shared_from) {
    // One photo for the whole scent: move the fragrance and all its shared rows.
    const { data: shared } = await supabaseServer.from("media_kit_assets").select("id, part").eq("shared_from", r.shared_from);
    await copyDetails(PRODUCT_BUCKET, oldPath, stored.path, opts.userId);
    const { error: fiErr } = await supabaseServer.from("fragrance_images").update({ storage_path: stored.path }).eq("id", r.shared_from);
    if (fiErr) throw new Error(fiErr.message);
    products = await repoint((shared ?? []) as { id: string; part: string }[], stored.path);
  } else {
    const { data: dup } = await supabaseServer.from("media_kit_assets").select("id").eq("part", r.part).eq("storage_path", stored.path).limit(1);
    if (dup?.length) throw new Error("This product already has that exact photo. Take the old one off instead.");
    await copyDetails(PRODUCT_BUCKET, oldPath, stored.path, opts.userId);
    await repoint([{ id: r.id, part: r.part }], stored.path);
  }
  await retireIfUnused(PRODUCT_BUCKET, oldPath, stored.path);
  return done(false, products);
}

/* Saved content that can hold an image URL (the same places lib/images/usage.ts reads). */
const CONTENT_TABLES = ["site_pages", "site_widgets", "blog_posts", "email_templates", "storefront_bundles"];

/** The ways one file's URL can be written in saved content, each paired with the new file's. */
export function urlPairs(bucket: Bucket, oldPath: string, newPath: string): [string, string][] {
  const enc = (p: string) => p.split("/").map(encodeURIComponent).join("/");
  return Array.from(
    new Map([
      [`${bucket}/${oldPath}`, `${bucket}/${newPath}`],
      [`${bucket}/${enc(oldPath)}`, `${bucket}/${enc(newPath)}`],
      [`${bucket}/${encodeURI(oldPath)}`, `${bucket}/${encodeURI(newPath)}`],
    ]),
  );
}

/** Swap the old file's URL for the new one in saved content. Returns how many rows changed. */
async function swapInContent(bucket: Bucket, oldPath: string, newPath: string): Promise<number> {
  return swapUrlsInContent(urlPairs(bucket, oldPath, newPath));
}

/** One pass over saved content, swapping every old URL for its new one. Returns how many rows changed. */
export async function swapUrlsInContent(pairs: [string, string][]): Promise<number> {
  if (!pairs.length) return 0;
  let changed = 0;
  for (const table of CONTENT_TABLES) {
    for (let from = 0; from < 5000; from += 500) {
      const { data, error } = await supabaseServer.from(table).select("*").order("id").range(from, from + 499);
      if (error || !data) break; // a missing table isn't fatal
      for (const rec of data as Record<string, unknown>[]) {
        const patch: Record<string, unknown> = {};
        for (const [col, value] of Object.entries(rec)) {
          if (col === "id" || value == null || (typeof value !== "string" && typeof value !== "object")) continue;
          const text = typeof value === "string" ? value : JSON.stringify(value);
          if (!pairs.some(([a]) => text.includes(a))) continue;
          let next = text;
          for (const [a, b] of pairs) next = next.split(a).join(b);
          patch[col] = typeof value === "string" ? next : JSON.parse(next);
        }
        if (Object.keys(patch).length) {
          const { error: upErr } = await supabaseServer.from(table).update(patch).eq("id", rec.id as string);
          if (upErr) throw new Error(`${table}: ${upErr.message}`);
          changed++;
        }
      }
      if (data.length < 500) break;
    }
  }
  return changed;
}

export async function replaceEverywhere(opts: { bucket: Bucket; path: string; bytes: Buffer; contentType: string; userId: string }): Promise<Replaced> {
  const { bucket, path: oldPath } = opts;
  const stored = await storeBeside(bucket, oldPath, opts.bytes, opts.contentType);
  const key = metaKey(bucket, stored.path);
  if (stored.path === oldPath) return { url: stored.url, path: stored.path, key, same: true, products: 0, content: 0 };

  await copyDetails(bucket, oldPath, stored.path, opts.userId);

  let products = 0;
  if (bucket === PRODUCT_BUCKET) {
    const { data: links, error } = await supabaseServer.from("media_kit_assets").select("id, part").eq("storage_path", oldPath);
    if (error) throw new Error(error.message);
    // Fragrances first, so a sync running meanwhile doesn't re-add the old file.
    await supabaseServer.from("fragrance_images").update({ storage_path: stored.path }).eq("storage_path", oldPath);
    products = await repoint((links ?? []) as { id: string; part: string }[], stored.path);
  }
  const content = await swapInContent(bucket, oldPath, stored.path);
  await retireIfUnused(bucket, oldPath, stored.path);
  return { url: stored.url, path: stored.path, key, same: false, products, content };
}

/** Library files waiting out their 30 days after being replaced: not shown in the Image Library. */
export async function retiredLibraryPaths(): Promise<Set<string>> {
  const { data, error } = await supabaseServer.from("image_delete_queue").select("path").eq("bucket", LIBRARY_BUCKET).limit(5000);
  if (error) return new Set();
  return new Set(((data ?? []) as { path: string }[]).map((r) => r.path));
}
