import { supabase } from "@/lib/supabaseClient";
import { CANCELLED, NO_PROMPT_FOLDERS, askUploadDetails, usedInFor, type PhotoAnswers } from "@/lib/images/uploadPrompt";

/**
 * Browser side of the one upload path (/api/images/upload): every editor,
 * the Image Library and the product page send images through it, so each file
 * is fingerprinted (an identical file is reused, never stored twice),
 * optimized for web, given a readable name, and described by Sage.
 */

export type UploadOk = {
  url: string;
  path: string;
  bucket: string;
  deduped: boolean;
  sharedWith?: { fragrance: string; products: number };
  photoId?: string;
};

async function authHeader(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export type UploadTarget =
  | { kind: "folder"; folder: string }
  | { kind: "product"; part: string; assetType: string; share?: boolean }
  | { kind: "fragrance"; brand: string; fragrance: string; assetType?: string };

/** How the details prompt describes an upload's destination. */
function askFor(target: UploadTarget): { folder: string | null; place?: string; usedIn: string } | null {
  if (target.kind === "product") return { folder: null, place: "This product's photos", usedIn: "On this product's page on our storefronts." };
  if (target.kind === "fragrance") {
    return { folder: null, place: `${target.fragrance} fragrance photos`, usedIn: `On every ${target.fragrance} product page on our storefronts.` };
  }
  if (NO_PROMPT_FOLDERS.some((f) => target.folder === f || target.folder.startsWith(`${f}/`))) return null;
  if (target.folder.startsWith("~")) return { folder: null, place: "This product folder", usedIn: usedInFor(target.folder) };
  return { folder: target.folder, usedIn: usedInFor(target.folder) };
}

/**
 * Answers already collected for a batch of files (one prompt for many photos),
 * keyed by file name without its extension, since an editor may resize a file
 * (a new blob, sometimes a new extension) before it reaches uploadImage.
 */
let batch: Map<string, (PhotoAnswers | false)[]> | null = null;
const baseOf = (name: string) => name.replace(/\.[a-z0-9]+$/i, "").toLowerCase();

/**
 * Before uploading several photos: ask for all their details in one prompt.
 * Returns false when the person cancels (upload nothing). Call endUploadBatch
 * when the uploads are done.
 */
export async function askForUploadBatch(files: File[], target: UploadTarget): Promise<boolean> {
  batch = null;
  const ask = askFor(target);
  if (!ask || files.length === 0) return true;
  const answers = await askUploadDetails({ ...ask, files: files.map((f) => ({ blob: f, name: f.name })) });
  if (answers === null) return false;
  batch = new Map();
  files.forEach((f, i) => {
    const key = baseOf(f.name);
    batch!.set(key, [...(batch!.get(key) ?? []), answers ? answers[i] : false]);
  });
  return true;
}

export function endUploadBatch() {
  batch = null;
}

/**
 * Upload one image. Unless `details` is given (or false, for "don't ask"),
 * the person is first asked for the photo's name, folder, who can use it,
 * description and alt text; cancelling there cancels the upload.
 */
export async function uploadImage(
  file: Blob,
  target: UploadTarget,
  fileName?: string,
  details?: PhotoAnswers | false,
): Promise<UploadOk | { error: string }> {
  if (!file.type.startsWith("image/")) return { error: "That file isn't an image." };
  const name = fileName ?? (file as File).name ?? "image";
  if (details === undefined) {
    const queued = batch?.get(baseOf(name));
    if (queued?.length) details = queued.shift();
    else {
      const ask = askFor(target);
      const answers = ask ? await askUploadDetails({ ...ask, files: [{ blob: file, name }] }) : undefined;
      if (answers === null) return { error: CANCELLED };
      details = answers?.[0] ?? false;
    }
  }
  if (details && details.folder && target.kind === "folder" && !target.folder.startsWith("~")) target = { kind: "folder", folder: details.folder };
  const body = new FormData();
  body.append("file", file, name);
  body.append("target", JSON.stringify(target));
  if (details) {
    body.append("details", JSON.stringify({ title: details.title, altText: details.altText, description: details.description, shareScope: details.shareScope }));
  }
  try {
    const res = await fetch("/api/images/upload", { method: "POST", headers: await authHeader(), body });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return { error: json.error ?? "Upload failed." };
    return json as UploadOk;
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Upload failed." };
  }
}

/** Upload into an Image Library folder (or a product / collection folder). */
export function uploadToFolder(file: Blob, folder: string, fileName?: string) {
  return uploadImage(file, { kind: "folder", folder }, fileName);
}

export type ReplaceOk = { url: string; path: string; key: string; same: boolean; products: number; content: number };

/**
 * Swap a photo for a new file, keeping its title, alt text, description, tags
 * and place: one photo on a product page (`photoId`) or an Image Library
 * image everywhere it is used (`key`).
 */
export async function replaceImage(file: Blob, target: { photoId: string } | { key: string }): Promise<ReplaceOk | { error: string }> {
  if (!file.type.startsWith("image/")) return { error: "That file isn't an image." };
  const body = new FormData();
  body.append("file", file, (file as File).name ?? "image");
  body.append("target", JSON.stringify(target));
  try {
    const res = await fetch("/api/images/replace", { method: "POST", headers: await authHeader(), body });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return { error: json.error ?? "The photo couldn't be replaced. Please try again." };
    return json as ReplaceOk;
  } catch (e) {
    return { error: e instanceof Error ? e.message : "The photo couldn't be replaced. Please try again." };
  }
}
