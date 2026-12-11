/**
 * The "photo details" prompt every upload goes through: name, folder, who can
 * use it, where it's used, description and alt text, one photo at a time.
 *
 * This file is the doorway only. The dialog itself is
 * components/image-library/UploadDetailsHost.tsx, mounted once in the app
 * shell; it registers here, and anything that uploads calls askUploadDetails.
 * Where no dialog is mounted (the rep portal, sign-in pages) the upload simply
 * goes ahead as before.
 */

export type ShareScope = "internal" | "third_party";

/** What the person answered for one photo. Blank text fields are left for Sage to write. */
export type PhotoAnswers = {
  title: string;
  altText: string;
  description: string;
  shareScope: ShareScope;
  /** The library folder they chose; null when the photo's place is fixed (a product or fragrance). */
  folder: string | null;
};

export type UploadAsk = {
  files: { blob: Blob; name: string }[];
  /** The folder uploads land in unless the person picks another; null when the place is fixed. */
  folder: string | null;
  /** Shown instead of the folder picker when the place is fixed, e.g. "This product's photos". */
  place?: string;
  /** One line for "Where it's used". */
  usedIn: string;
};

type Opener = (ask: UploadAsk) => Promise<PhotoAnswers[] | null>;

let opener: Opener | null = null;

/** The mounted dialog registers itself here; returns the un-register. */
export function registerUploadPrompt(open: Opener): () => void {
  opener = open;
  return () => {
    if (opener === open) opener = null;
  };
}

/**
 * Ask for the details of the photos about to be uploaded.
 *   - an array, one entry per file, when the person confirms
 *   - null when they cancel (upload nothing)
 *   - undefined when no prompt is available here (upload without details)
 */
export function askUploadDetails(ask: UploadAsk): Promise<PhotoAnswers[] | null | undefined> {
  if (!opener || ask.files.length === 0) return Promise.resolve(undefined);
  return opener(ask);
}

/** Uploads that are not library photos: nobody should be asked to name a profile picture or a bug screenshot. */
export const NO_PROMPT_FOLDERS = ["avatars", "bug-reports"];

/** The usual "Where it's used" line for a folder upload, from where the upload was started. */
export function usedInFor(folder: string): string {
  if (folder.startsWith("email-uploads")) return "In the email you are building, once you save it.";
  if (folder.startsWith("blog-uploads")) return "In the post or page you are building, once you save it.";
  if (folder.startsWith("social")) return "In the social post you are building, once you save it.";
  if (folder.startsWith("~products-")) return "On the product pages this folder belongs to, on our storefronts.";
  return "Nowhere yet. It shows here once it is placed in an email, post or page.";
}

export const CANCELLED = "Upload cancelled.";
