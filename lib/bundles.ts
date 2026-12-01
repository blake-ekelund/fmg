/**
 * Bundles — predetermined groupings of products that save a percentage when
 * bought together. Website only, retail only: no bundle product, no Fishbowl
 * kit, never wholesale. Built on Catalog → Bundles; the table is
 * `storefront_bundles` (migration 20261130020000). The storefront recognizes
 * the grouping in a bag and prices it (ni/src/lib/bundle-engine.ts).
 *
 * Shared by the API route and the page. No server-only imports here.
 */

export type BundleBrand = "NI" | "Sassy";
export type BundleStatus = "draft" | "coming_soon" | "live";

/** A piece of a bundle. Keep in step with the storefront's BundleSlot.
 *  `image` is its photo under "What's included"; without one, the product's. */
export type BundleSlot =
  | { kind: "product"; part: string; name: string; quantity: number; image?: string }
  | { kind: "type"; type: string; name: string; quantity: number; image?: string }
  /** A piece with no product behind it: can be shown, can't be sold. */
  | { kind: "note"; name: string; quantity: number; image?: string };

/** When a photo shows on the bundle's page. Keep in step with the storefront's
 *  photosNow (ni/src/lib/bundle-photos.ts). */
export type PhotoWhen = "always" | "coming_soon" | "live" | "dates";

/** Saved in `images`, in page order. A photo that always shows is saved as just
 *  its URL; the rest as this object. */
export type BundlePhoto = {
  url: string;
  when: PhotoWhen;
  /** yyyy-mm-dd, both inclusive, in Eastern time. Only with `when: "dates"`. */
  from?: string;
  until?: string;
};

export const PHOTO_WHEN_LABEL: Record<PhotoWhen, string> = {
  always: "Always",
  coming_soon: "While coming soon",
  live: "Once on sale",
  dates: "Between dates",
};

/** How many a bundle can hold, and how many its page shows at once. */
export const MAX_PHOTOS = 12;
export const MAX_PHOTOS_SHOWN = 8;

/** The storefront only shows photos kept in FMG's own storage. */
const PHOTO_URL = /^https:\/\/vxisjubwezhxfxocoawk\.supabase\.co\/storage\/v1\/object\/public\/[^\s"'<>]+$/i;
export const isPhotoUrl = (u: unknown): u is string => typeof u === "string" && u.length <= 600 && PHOTO_URL.test(u);

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Photos as saved (URLs or objects), cleaned and without repeats. */
export function parsePhotos(raw: unknown): BundlePhoto[] {
  const out: BundlePhoto[] = [];
  for (const x of Array.isArray(raw) ? raw : []) {
    const o = (typeof x === "string" ? { url: x } : x) as Record<string, unknown> | null;
    const url = o?.url;
    if (!o || !isPhotoUrl(url) || out.some((p) => p.url === url)) continue;
    const when = typeof o.when === "string" && Object.hasOwn(PHOTO_WHEN_LABEL, o.when) ? (o.when as PhotoWhen) : "always";
    const photo: BundlePhoto = { url, when };
    if (when === "dates") {
      if (typeof o.from === "string" && DATE.test(o.from)) photo.from = o.from;
      if (typeof o.until === "string" && DATE.test(o.until)) photo.until = o.until;
    }
    out.push(photo);
  }
  return out.slice(0, MAX_PHOTOS);
}

/** What goes in the row: a plain URL unless the photo has a rule. */
export const photosToSave = (photos: BundlePhoto[]): (string | BundlePhoto)[] =>
  photos.map((p) => (p.when === "always" ? p.url : p));

/** Today in Eastern time, yyyy-mm-dd. */
export const easternToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());

export function photoShows(p: BundlePhoto, status: BundleStatus, today: string): boolean {
  if (p.when === "always") return true;
  if (p.when === "dates") return (!p.from || today >= p.from) && (!p.until || today <= p.until);
  return p.when === status;
}

/** What's wrong with a photo's rule, or null. */
export function photoProblem(p: BundlePhoto): string | null {
  if (p.when !== "dates") return null;
  if (!p.from && !p.until) return "Set a start or end date.";
  if (p.from && p.until && p.until < p.from) return "The end date is before the start date.";
  return null;
}

/** A moment on the bundle's page: a photo that opens to show its pieces.
 *  Migration 20261130040000. */
export type BundleMoment = {
  /** The same on every scent of a set, so a title change finds its photo. */
  id: string;
  title: string;
  image: string;
  /** How the photo sits in its panel; the middle, uncropped further, if absent. */
  focus?: PhotoFocus;
  /** On phones, when it should sit differently. */
  focusPhone?: PhotoFocus;
  /** slotKey of each. */
  pieces: string[];
};

/** The point of a photo kept in view (percent across and down) and how far it
 *  is zoomed in. Keep in step with the storefront's focusStyle. */
export type PhotoFocus = { x: number; y: number; zoom: number };
export const MAX_ZOOM = 3;
export const CENTERED: PhotoFocus = { x: 50, y: 50, zoom: 1 };

/** The moments section as a whole. Migration 20261201010000. */
export type MomentsLayout = { height: "short" | "standard" | "tall"; /** The panel open to begin with. */ open: number };
export const DEFAULT_LAYOUT: MomentsLayout = { height: "standard", open: 0 };

export type BenefitRow = { title: string; text: string };
export const MAX_BENEFITS = 12;

export const MAX_MOMENTS = 6;

const between = (v: unknown, lo: number, hi: number, fallback: number) => {
  const n = Number(v);
  return v != null && Number.isFinite(n) ? Math.round(Math.max(lo, Math.min(hi, n)) * 100) / 100 : fallback;
};

export function parseFocus(raw: unknown): PhotoFocus | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const f = raw as Record<string, unknown>;
  const out = { x: between(f.x, 0, 100, 50), y: between(f.y, 0, 100, 50), zoom: between(f.zoom, 1, MAX_ZOOM, 1) };
  return out.x === 50 && out.y === 50 && out.zoom === 1 ? undefined : out;
}

export function parseLayout(raw: unknown): MomentsLayout | null {
  if (!raw || typeof raw !== "object") return null;
  const l = raw as Record<string, unknown>;
  return {
    height: l.height === "short" || l.height === "tall" ? l.height : "standard",
    open: Math.floor(between(l.open, 0, MAX_MOMENTS - 1, 0)),
  };
}

/** Benefits: rows as saved, or the older one-per-line text ("Title – the rest"). */
export function parseBenefits(rows: unknown, legacy: string): BenefitRow[] {
  if (Array.isArray(rows)) {
    return rows
      .flatMap((x) => {
        const r = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
        return [{ title: String(r.title ?? "").trim().slice(0, 80), text: String(r.text ?? "").trim().slice(0, 400) }];
      })
      .slice(0, MAX_BENEFITS);
  }
  return legacy
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const m = line.match(/^(.{2,60}?)\s+[–—-]\s+(.+)$/);
      return m ? { title: m[1], text: m[2] } : { title: "", text: line };
    })
    .slice(0, MAX_BENEFITS);
}

/** The rows as the older text, kept alongside for anything that reads it. */
export const benefitsToText = (rows: BenefitRow[]) =>
  rows.map((r) => (r.title && r.text ? `${r.title} – ${r.text}` : r.title || r.text)).filter(Boolean).join("\n");

/** The story's heading and words. Null heading = the older way, where a short
 *  first line with no full stop was the heading. */
export function splitStory(heading: string | null | undefined, long: string): { heading: string; text: string } {
  if (heading != null) return { heading, text: long };
  const [first, ...rest] = long.split(/\r?\n\s*\r?\n/).map((p) => p.trim()).filter(Boolean);
  return rest.length && first.length <= 48 && !/[.!?]$/.test(first) && !/</.test(first)
    ? { heading: first, text: rest.join("\n\n") }
    : { heading: "", text: long };
}

/** What a moment calls a piece. Keep in step with the storefront's slotKey. */
export const slotKey = (s: BundleSlot) =>
  s.kind === "product" ? s.part : s.kind === "type" ? `type:${typeKey(s.type)}` : `note:${s.name}`;

/** Moments as saved or sent, cleaned. Unfinished ones are kept. */
export function parseMoments(raw: unknown): BundleMoment[] {
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_MOMENTS).flatMap((x, i) => {
    if (!x || typeof x !== "object") return [];
    const m = x as Record<string, unknown>;
    const pieces = (Array.isArray(m.pieces) ? m.pieces : []).filter((k): k is string => typeof k === "string" && k.length <= 160);
    const focus = parseFocus(m.focus);
    const focusPhone = parseFocus(m.focusPhone);
    return [
      {
        id: typeof m.id === "string" && /^[a-z0-9-]{1,40}$/i.test(m.id) ? m.id : `m${i + 1}`,
        title: String(m.title ?? "").trim().slice(0, 40),
        image: isPhotoUrl(m.image) ? m.image : "",
        ...(focus ? { focus } : {}),
        ...(focusPhone ? { focusPhone } : {}),
        pieces: [...new Set(pieces)].slice(0, 24),
      },
    ];
  });
}

/** What a moment still needs before the page can show it, or null. */
export function momentProblem(m: BundleMoment, slots: BundleSlot[]): string | null {
  if (!m.title.trim()) return "Needs a title.";
  if (!m.image) return "Needs a photo.";
  if (!slots.some((s) => m.pieces.includes(slotKey(s)))) return "Needs at least one piece.";
  return null;
}

export type Bundle = {
  id: string;
  created_at: string;
  updated_at: string;
  brand: BundleBrand;
  slug: string;
  name: string;
  short_description: string;
  long_description: string;
  /** One benefit per line. */
  benefits: string;
  images: BundlePhoto[];
  moments: BundleMoment[];
  slots: BundleSlot[];
  same_scent: boolean;
  /** Keeps selling, at the same percentage, without its sold-out pieces.
   *  Migration 20261130050000. Storefront: availableRule in bundle-engine.ts. */
  sell_short: boolean;
  percent_off: number | null;
  status: BundleStatus;
  is_gift: boolean;
  coming_label: string | null;
  remind: boolean;
  sort_order: number;
  /* Migration 20261201010000. */
  set_id: string | null;
  scent_label: string | null;
  /** Shared settings this scent has its own value for. */
  overrides: string[];
  /** Edits not yet published, by field. */
  draft: Record<string, unknown> | null;
  story_heading: string | null;
  benefits_rows: BenefitRow[] | null;
  moments_layout: MomentsLayout | null;
};

/** A product that can go in a bundle. */
export type BundleProductOption = {
  part: string;
  brand: BundleBrand;
  /** "Cyprès Hand + Body Lotion". */
  label: string;
  fragrance: string;
  form: string;
  msrp: number | null;
  images: string[];
  /** Units the storefront can still sell: none when it's switched off or down
   *  to the reserve. Null = no count, so stock doesn't limit it. */
  sellable: number | null;
};

/** The storefront stops selling an item at this many left (its SAFETY_STOCK). */
export const RETAIL_RESERVE = 18;

/** How many of a bundle the stock allows, and the pieces that stop it. Shared
 *  with ordinary sales of the same products, so it is a ceiling. */
export function bundleStock(
  b: { slots: BundleSlot[]; same_scent: boolean; sell_short?: boolean },
  products: BundleProductOption[],
): { canMake: number | null; out: string[]; tightest: string | null; without: string[] } {
  const units = (p: BundleProductOption) => p.sellable ?? Infinity;
  const ways = (s: BundleSlot) =>
    s.kind === "product"
      ? products.filter((p) => p.part === s.part)
      : s.kind === "type"
        ? products.filter((p) => typeKey(p.form) === typeKey(s.type))
        : [];
  let real = b.slots.filter((s) => s.kind !== "note");
  if (!real.length) return { canMake: null, out: [], tightest: null, without: [] };
  let out = [...new Set(real.filter((s) => !ways(s).some((p) => units(p) >= s.quantity)).map((s) => s.name))];
  // Selling short: the sold-out pieces drop out, while two or more are left.
  let without: string[] = [];
  const left = real.filter((s) => ways(s).some((p) => units(p) > 0));
  if (b.sell_short && left.length < real.length && left.reduce((n, s) => n + s.quantity, 0) >= 2) {
    without = [...new Set(real.filter((s) => !left.includes(s)).map((s) => s.name))];
    real = left;
    out = [...new Set(real.filter((s) => !ways(s).some((p) => units(p) >= s.quantity)).map((s) => s.name))];
  }
  // Same scent: each scent makes its own; unscented pieces go with any.
  const scents = b.same_scent ? [...new Set(real.flatMap((s) => ways(s).map((p) => p.fragrance)).filter(Boolean))] : [];
  const makes = (scent: string | null) => {
    let n = Infinity;
    let tightest: string | null = null;
    for (const s of real) {
      const total = ways(s)
        .filter((p) => !scent || !p.fragrance || p.fragrance === scent)
        .reduce((sum, p) => sum + units(p), 0);
      const m = Math.floor(total / s.quantity);
      if (m < n) {
        n = m;
        tightest = s.name;
      }
    }
    return { n, tightest };
  };
  if (scents.length) {
    const n = scents.reduce((sum, sc) => sum + makes(sc).n, 0);
    return { canMake: Number.isFinite(n) ? n : null, out, tightest: null, without };
  }
  const { n, tightest } = makes(null);
  return { canMake: Number.isFinite(n) ? n : null, out, tightest, without };
}

export const BUNDLE_STATUS_LABEL: Record<BundleStatus, string> = {
  draft: "Draft",
  coming_soon: "Coming soon",
  live: "On sale",
};

export const SETS_MIGRATION_HINT =
  "Sets and the new editor need a database update first (npx supabase db push, 20261201010000_bundle_sets.sql).";

export const BUNDLES_MIGRATION_HINT =
  "Bundles need a database update first — run supabase/migrations/20261130020000_storefront_bundles.sql (npx supabase db push).";

/** "Cyprès Indulgence for Him" → "cypres-indulgence-for-him". */
export function slugify(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
}

/** Product type as the storefront compares it (its bundleType). */
export function typeKey(form: string): string {
  return form
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:.*\s)?spf (\d+) lip butter$/, "lip butter spf $1");
}

/** Product type as people read it: lip butter flavors fold into one. */
export function typeLabel(form: string): string {
  return form.trim().replace(/^(?:.*\s)?SPF (\d+) Lip Butter$/i, "Lip Butter SPF $1");
}

/** What the pieces cost bought one by one, lowest and highest (a "any scent"
 *  piece can vary). Pieces with no product count as nothing. */
export function piecesPrice(slots: BundleSlot[], products: BundleProductOption[]): { low: number; high: number } {
  let low = 0;
  let high = 0;
  for (const s of slots) {
    const prices =
      s.kind === "product"
        ? products.filter((p) => p.part === s.part).map((p) => p.msrp ?? 0)
        : s.kind === "type"
          ? products.filter((p) => typeKey(p.form) === typeKey(s.type) && p.msrp).map((p) => p.msrp as number)
          : [];
    if (!prices.length) continue;
    low += Math.min(...prices) * s.quantity;
    high += Math.max(...prices) * s.quantity;
  }
  return { low, high };
}

/** Why a bundle can't go on sale, or null when it can. */
export function saleProblem(b: { slots: BundleSlot[]; percent_off: number | null }): string | null {
  const note = b.slots.find((s) => s.kind === "note");
  if (note) return `"${note.name}" isn't a product yet. Add it as a product, or remove it, before putting the bundle on sale.`;
  const pieces = b.slots.reduce((n, s) => n + s.quantity, 0);
  if (pieces < 2) return "A bundle needs at least two pieces before it can go on sale.";
  if (pieces > 24) return "A bundle can hold up to 24 pieces.";
  if (!b.percent_off) return "Set a percentage off before putting the bundle on sale.";
  return null;
}
