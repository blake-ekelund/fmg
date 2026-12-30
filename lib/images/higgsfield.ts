/** Shared wire types. Credentials and provider links never appear in this view. */
export const ratios = ["1:1", "4:5", "9:16", "16:9", "3:2", "2:3", "4:3", "3:4", "5:4", "21:9"];
export type Scope = "team" | "personal";
export type AIPhoto = {
  id: string;
  title: string;
  scope: Scope;
  savedAt: string;
  preview: string | null;
};
export type AIGallery = { images: AIPhoto[]; count: number; hasMore: boolean };
export type AIProduct = { part: string; label: string; brand: string; live: boolean };
export type AIAction = "move" | "product" | "trash" | "restore" | "purge";
export const AI_PAGE_SIZE = 24;
export const MAX_REFERENCES = 10;
export const MAX_VARIATIONS = 10;
export type BatchProgress = { total: number; remaining: number; saved: number; failed: number };
export type Connection = { tag: string; scope: Scope; limit: number; used: number };
export type StudioState = {
  ready: boolean;
  manageTeam: boolean;
  personal: Connection | null;
  team: Connection | null;
  job: { id: string; stage: "prepare" | "submit" | "poll" | "ready"; scope: Scope; batch?: BatchProgress } | null;
};

export const managesTeam = (role?: string | null) => role === "owner" || role === "admin";
export const canGenerate = (role?: string | null) => managesTeam(role) || role === "marketing";
export function isReference(path: string) {
  const key = path.replace(/^media-kit:/, "");
  return key.length > 0 && key.length <= 480 && !/[\\:%?#\x00-\x1f]/.test(key)
    && !key.split("/").some((p) => !p || p === "." || p === "..")
    && /\.(?:png|webp|jpe?g)$/i.test(key);
}
