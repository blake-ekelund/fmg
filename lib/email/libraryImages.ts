import { supabaseServer } from "@/lib/supabaseServer";
import type { LibraryImage } from "./generatePrompt";

/**
 * Curated brand images (Image Library metadata) an AI generator may place.
 * Shared by the email and blog generators. Returns [] when the sidecar table
 * isn't migrated yet — generation still works without images.
 */
export async function fetchLibraryImages(limit = 30): Promise<LibraryImage[]> {
  try {
    const { data, error } = await supabaseServer
      .from("email_asset_meta")
      .select("path, title, alt_text, description")
      .order("updated_at", { ascending: false })
      .limit(limit);
    if (error || !data) return [];
    return data.map((r) => {
      const row = r as { path: string; title: string | null; alt_text: string | null; description: string | null };
      // Product photos annotated on the product page are keyed
      // "media-kit:<storage_path>" and live in the (public) media-kit bucket.
      const { data: pub } = row.path.startsWith("media-kit:")
        ? supabaseServer.storage.from("media-kit").getPublicUrl(row.path.slice("media-kit:".length))
        : supabaseServer.storage.from("email-assets").getPublicUrl(row.path);
      return { url: pub.publicUrl, title: row.title, alt: row.alt_text, description: row.description };
    });
  } catch {
    return [];
  }
}

type MetaRow = { path: string; title: string | null; alt_text: string | null; description: string | null };

/** Public URL for an Image Library path ("media-kit:<path>" lives in the media-kit bucket). */
function publicUrlFor(path: string): string {
  const { data } = path.startsWith("media-kit:")
    ? supabaseServer.storage.from("media-kit").getPublicUrl(path.slice("media-kit:".length))
    : supabaseServer.storage.from("email-assets").getPublicUrl(path);
  return data.publicUrl;
}

/**
 * Find Image Library photos by what they show (title, description, alt text
 * or where they're filed). Every word must match somewhere. With no query,
 * the most recently updated. Used by Sage when someone names the photos an
 * email should use.
 */
export async function searchLibraryImages(query: string, limit = 12): Promise<LibraryImage[]> {
  // Words go into a PostgREST .or() string, so keep only characters that
  // can't break out of it.
  const words = query
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1)
    .slice(0, 6);
  try {
    let q = supabaseServer.from("email_asset_meta").select("path, title, alt_text, description");
    for (const w of words) {
      const like = `%${w}%`;
      q = q.or(["title", "alt_text", "description", "path"].map((c) => `${c}.ilike.${like}`).join(","));
    }
    const { data, error } = await q.order("updated_at", { ascending: false }).limit(limit);
    if (error || !data) return [];
    return (data as MetaRow[]).map((r) => ({ url: publicUrlFor(r.path), title: r.title, alt: r.alt_text, description: r.description }));
  } catch {
    return [];
  }
}

/**
 * Turn image URLs someone asked for into Image Library entries. Only URLs in
 * our own public buckets are accepted (anything else is dropped), and each
 * picks up its title / description when the library has them.
 */
export async function libraryImagesByUrl(urls: string[]): Promise<LibraryImage[]> {
  const buckets = (["email-assets", "media-kit"] as const).map((bucket) => ({
    bucket,
    prefix: supabaseServer.storage.from(bucket).getPublicUrl("").data.publicUrl.replace(/\/+$/, "") + "/",
  }));
  const wanted = [...new Set(urls.map((u) => u.trim()))]
    .map((url) => {
      const b = buckets.find((x) => url.startsWith(x.prefix));
      if (!b) return null;
      const rest = decodeURIComponent(url.slice(b.prefix.length).split("?")[0]);
      return rest ? { url, path: b.bucket === "media-kit" ? `media-kit:${rest}` : rest } : null;
    })
    .filter((x): x is { url: string; path: string } => x !== null)
    .slice(0, 8);
  if (!wanted.length) return [];

  const meta = new Map<string, MetaRow>();
  try {
    const { data } = await supabaseServer
      .from("email_asset_meta")
      .select("path, title, alt_text, description")
      .in("path", wanted.map((w) => w.path));
    for (const r of (data ?? []) as MetaRow[]) meta.set(r.path, r);
  } catch {
    // no metadata: the image is still usable, just undescribed
  }
  return wanted.map((w) => {
    const m = meta.get(w.path);
    return { url: w.url, title: m?.title ?? null, alt: m?.alt_text ?? null, description: m?.description ?? null };
  });
}
