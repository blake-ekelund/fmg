import { supabaseServer } from "@/lib/supabaseServer";
import { LIBRARY_BUCKET } from "./registry";
import { swapUrlsInContent, urlPairs } from "./replace";

/**
 * Merge duplicate Image Library photos into one. SERVER ONLY (service role).
 *
 * The automatic check on upload only catches files that are byte-for-byte the
 * same. Copies saved at another size or quality slip past it, so a person
 * picks the look-alikes and the one to keep:
 *
 *   - every website page, saved section, blog post, email template and bundle
 *     that shows one of the others now shows the kept photo;
 *   - the kept photo takes a name, alt text or description from the others
 *     where its own is empty;
 *   - the others leave the library and are deleted after 30 days
 *     (image_delete_queue), the same grace Replace photo gives, so an email
 *     already sent keeps its picture for that long.
 *
 * Library uploads only (the email-assets bucket). Product photos are linked
 * to products by row and are already stored once per file.
 */

export type MergeResult = {
  /** Photos folded into the kept one. */
  merged: number;
  /** Saved pages, sections, posts, emails and bundles that were updated. */
  content: number;
  /** Photos left alone, and why. */
  skipped: { path: string; reason: string }[];
};

const OK_PATH = /\.(png|jpe?g|gif|webp)$/i;
const valid = (p: string) => !!p && !p.includes("..") && !p.startsWith("/") && !p.includes(":") && OK_PATH.test(p);

async function fileExists(path: string): Promise<boolean> {
  const slash = path.lastIndexOf("/");
  const dir = slash >= 0 ? path.slice(0, slash) : "";
  const name = slash >= 0 ? path.slice(slash + 1) : path;
  const { data, error } = await supabaseServer.storage.from(LIBRARY_BUCKET).list(dir, { search: name, limit: 100 });
  if (error) throw new Error(error.message);
  return (data ?? []).some((f) => f.name === name);
}

type Meta = { path: string; title: string | null; alt_text: string | null; description: string | null };

export async function mergeLibraryImages(opts: { keep: string; drop: string[]; userId: string }): Promise<MergeResult> {
  const keep = opts.keep.trim();
  if (!valid(keep)) throw new Error("Pick a library photo to keep.");
  const drop = Array.from(new Set(opts.drop.map((p) => p.trim()))).filter((p) => p !== keep);
  if (!drop.length) throw new Error("Pick at least two photos to merge.");
  // Everything is about to point at this file: be sure it is there.
  if (!(await fileExists(keep))) throw new Error("The photo to keep is no longer in the library. Refresh the page and try again.");

  const skipped: MergeResult["skipped"] = [];
  const going = drop.filter((p) => {
    if (valid(p)) return true;
    skipped.push({ path: p, reason: "Not a library photo." });
    return false;
  });
  if (!going.length) return { merged: 0, content: 0, skipped };

  // 1. Saved content: one pass, every old URL to the kept one.
  const content = await swapUrlsInContent(going.flatMap((p) => urlPairs(LIBRARY_BUCKET, p, keep)));

  // 2. The kept photo takes what the others had typed, where its own is empty.
  const meta = new Map<string, Meta>();
  const all = [keep, ...going];
  // In chunks: a long list of paths overflows the request URL.
  for (let i = 0; i < all.length; i += 25) {
    const { data } = await supabaseServer.from("email_asset_meta").select("path, title, alt_text, description").in("path", all.slice(i, i + 25));
    for (const m of (data ?? []) as Meta[]) meta.set(m.path, m);
  }
  const mine = meta.get(keep);
  const fill: Record<string, unknown> = {};
  for (const k of ["title", "alt_text", "description"] as const) {
    if (mine?.[k]) continue;
    const from = going.map((p) => meta.get(p)?.[k]).find((v) => !!v);
    if (from) fill[k] = from;
  }
  if (Object.keys(fill).length) {
    const { error } = await supabaseServer
      .from("email_asset_meta")
      .upsert({ path: keep, ...fill, updated_by: opts.userId, updated_at: new Date().toISOString() }, { onConflict: "path" });
    if (error) console.error("[images/merge] details not copied:", error.message);
  }

  // 3. The others leave the library now and are deleted after the 30 days.
  let merged = 0;
  for (const p of going) {
    const { error } = await supabaseServer
      .from("image_delete_queue")
      .upsert({ bucket: LIBRARY_BUCKET, path: p, reason: "merged", replaced_by: keep }, { onConflict: "bucket,path" });
    if (error) {
      skipped.push({ path: p, reason: "Its uses were moved to the kept photo, but it couldn't be removed from the library." });
      continue;
    }
    await supabaseServer.from("email_asset_meta").delete().eq("path", p);
    merged++;
  }
  return { merged, content, skipped };
}
