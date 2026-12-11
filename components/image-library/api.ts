import { supabase } from "@/lib/supabaseClient";
import type { ImageUsage, LibraryFolder, LibraryImage, MetaPatch } from "./types";

async function authHeader(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** Tell Unsplash one of its photos was taken for use (their API guidelines). */
export async function trackUnsplashUse(downloadLocation: string): Promise<void> {
  await fetch("/api/images/unsplash", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(await authHeader()) },
    body: JSON.stringify({ downloadLocation }),
  }).catch(() => undefined);
}

type Listing = { images: LibraryImage[]; folders: LibraryFolder[] };

/** The last listing fetched in this tab, so coming back to the library (or
 *  opening a picker) shows at once while a fresh copy loads behind it. */
let lastListing: Listing | null = null;
export const lastImageListing = (): Listing | null => lastListing;

export async function listImages(): Promise<Listing> {
  const res = await fetch("/api/email/images", { headers: await authHeader() });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "Couldn't load images.");
  lastListing = {
    images: (json.images ?? []) as LibraryImage[],
    folders: (json.folders ?? []) as LibraryFolder[],
  };
  return lastListing;
}

/** Create a folder (inside `parent` when given). Returns the id it was saved as. */
export async function createFolder(name: string, parent: string | null = null): Promise<string> {
  const res = await fetch("/api/email/images", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(await authHeader()) },
    body: JSON.stringify({ name, parent }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "Couldn't create folder.");
  return json.folder as string;
}

/**
 * File many images under a folder. Only a label changes — the images keep
 * their URLs, so emails already using them are unaffected.
 */
export async function refileImages(paths: string[], folder: string): Promise<void> {
  const res = await fetch("/api/email/images", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...(await authHeader()) },
    body: JSON.stringify({ paths, folder }),
  });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error(json.error ?? "Couldn't move images.");
  }
}

/** Delete an empty folder (the API refuses if it still holds images). */
export async function deleteFolder(folder: string): Promise<void> {
  const res = await fetch("/api/email/images", {
    method: "DELETE",
    headers: { "Content-Type": "application/json", ...(await authHeader()) },
    body: JSON.stringify({ folder }),
  });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error(json.error ?? "Couldn't delete folder.");
  }
}

export async function updateImageMeta(path: string, patch: MetaPatch): Promise<void> {
  const res = await fetch("/api/email/images", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...(await authHeader()) },
    body: JSON.stringify({ path, ...patch }),
  });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error(json.error ?? "Couldn't save changes.");
  }
}

/** Where an image is used: products, fragrances, website pages, blog posts, emails. */
export async function getImageUsage(path: string): Promise<ImageUsage> {
  const res = await fetch(`/api/email/images/usage?path=${encodeURIComponent(path)}`, { headers: await authHeader() });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "Couldn't check where this image is used.");
  return json.usage as ImageUsage;
}

/**
 * Delete an image for good. The API refuses one that's in use unless
 * `force` is set — pass it only after showing the person where it's used.
 */
export async function deleteImage(path: string, force = false): Promise<void> {
  const res = await fetch("/api/email/images", {
    method: "DELETE",
    headers: { "Content-Type": "application/json", ...(await authHeader()) },
    body: JSON.stringify({ path, force }),
  });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error(json.error ?? "Couldn't delete image.");
  }
}

/** Delete several library images at once. Returns how many were removed. */
/** Fold duplicate library photos into `keep`: everything using the others uses it afterwards. */
export async function mergeImages(keep: string, drop: string[]): Promise<{ merged: number; products: number; content: number; skipped: { path: string; reason: string }[] }> {
  const res = await fetch("/api/images/merge", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(await authHeader()) },
    body: JSON.stringify({ keep, drop }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "The photos couldn't be merged. Please try again.");
  return json;
}

export async function deleteImages(paths: string[]): Promise<number> {
  const res = await fetch("/api/email/images", {
    method: "DELETE",
    headers: { "Content-Type": "application/json", ...(await authHeader()) },
    body: JSON.stringify({ paths }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "Couldn't delete images.");
  return typeof json.deleted === "number" ? json.deleted : paths.length;
}
