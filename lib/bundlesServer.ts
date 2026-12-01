// Server-only: the bundle API's cleaning, shaping and saving.
import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabaseServer";
import {
  BUNDLES_MIGRATION_HINT,
  MAX_PHOTOS,
  RETAIL_RESERVE,
  benefitsToText,
  isPhotoUrl,
  parseBenefits,
  parseLayout,
  parseMoments,
  parsePhotos,
  photoProblem,
  photosToSave,
  saleProblem,
  slotKey,
  slugify,
  type Bundle,
  type BundleBrand,
  type BundleProductOption,
  type BundleSlot,
  type BundleStatus,
} from "@/lib/bundles";
import { carryMoments, isSharedField, spreadShared, type BundleSet } from "@/lib/bundleSets";
import { sanitizeWithLinks } from "@/lib/richTextLinks";

export const BRANDS: BundleBrand[] = ["NI", "Sassy"];
const STATUSES: BundleStatus[] = ["draft", "coming_soon", "live"];
// Everything, so the page works before the latest migration.
export const COLS = "*";

export const tableMissing = (msg: string | undefined) => !!msg && /storefront_bundles|schema cache|does not exist/i.test(msg);
export const migrationResponse = () =>
  NextResponse.json({ error: BUNDLES_MIGRATION_HINT, needsMigration: true }, { status: 503 });

export const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

export function shape(row: Record<string, unknown>): Bundle {
  return {
    ...(row as unknown as Bundle),
    percent_off: row.percent_off == null ? null : Number(row.percent_off),
    images: parsePhotos(row.images),
    moments: parseMoments(row.moments),
    sell_short: row.sell_short === true,
    slots: Array.isArray(row.slots) ? (row.slots as BundleSlot[]) : [],
    set_id: typeof row.set_id === "string" ? row.set_id : null,
    scent_label: typeof row.scent_label === "string" ? row.scent_label : null,
    overrides: Array.isArray(row.overrides) ? row.overrides.filter((f): f is string => typeof f === "string") : [],
    draft: shapeDraft(row.draft),
    story_heading: typeof row.story_heading === "string" ? row.story_heading : null,
    benefits_rows: Array.isArray(row.benefits_rows) ? parseBenefits(row.benefits_rows, "") : null,
    moments_layout: parseLayout(row.moments_layout),
  };
}

/** Unpublished edits, in the shape the page works with. Null when there are none. */
function shapeDraft(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || !Object.keys(raw).length) return null;
  const d = { ...(raw as Record<string, unknown>) };
  if ("images" in d) d.images = parsePhotos(d.images);
  if ("moments" in d) d.moments = parseMoments(d.moments);
  if ("moments_layout" in d) d.moments_layout = parseLayout(d.moments_layout);
  return d;
}

/** The writable fields of a request body, cleaned. Returns an error string
 *  when something required is wrong. `partial` allows fields to be absent. */
export function clean(body: Record<string, unknown>, partial: boolean): { fields: Record<string, unknown> } | { error: string } {
  const f: Record<string, unknown> = {};
  const has = (k: string) => k in body;

  if (has("name") || !partial) {
    const name = text(body.name, 120);
    if (!name) return { error: "Give the bundle a name." };
    f.name = name;
  }
  if (has("brand") || !partial) {
    if (!BRANDS.includes(body.brand as BundleBrand)) return { error: "Choose which store the bundle is for." };
    f.brand = body.brand;
  }
  if (has("slug") || !partial) {
    const slug = slugify(text(body.slug, 80) || text(body.name, 120));
    if (!slug) return { error: "The page address needs at least one letter or number." };
    f.slug = slug;
  }
  if (has("status")) {
    if (!STATUSES.includes(body.status as BundleStatus)) return { error: "Unknown status." };
    f.status = body.status;
  }
  if (has("short_description")) f.short_description = richOrPlain(body.short_description, 2000);
  if (has("long_description")) f.long_description = richOrPlain(body.long_description, 12000);
  if (has("story_heading")) f.story_heading = body.story_heading == null ? null : text(body.story_heading, 80);
  if (has("benefits_rows")) {
    const rows = parseBenefits(body.benefits_rows, "").map((r) => ({ title: r.title, text: r.text }));
    f.benefits_rows = rows;
    // Kept as the older lines too, for anything that reads those.
    f.benefits = benefitsToText(rows);
  }
  if (has("moments_layout")) f.moments_layout = parseLayout(body.moments_layout);
  if (has("set_id")) f.set_id = isId(body.set_id) ? body.set_id : null;
  if (has("scent_label")) f.scent_label = text(body.scent_label, 80) || null;
  if (has("overrides")) {
    f.overrides = [...new Set((Array.isArray(body.overrides) ? body.overrides : []).filter((x): x is string => typeof x === "string" && isSharedField(x)))];
  }
  if (has("percent_off")) {
    if (body.percent_off === null || body.percent_off === "") f.percent_off = null;
    else {
      const n = Math.round(Number(body.percent_off) * 100) / 100;
      if (!Number.isFinite(n) || n <= 0 || n > 90) return { error: "The percentage off has to be between 1 and 90." };
      f.percent_off = n;
    }
  }
  if (has("same_scent")) f.same_scent = body.same_scent === true;
  if (has("sell_short")) f.sell_short = body.sell_short === true;
  if (has("is_gift")) f.is_gift = body.is_gift === true;
  if (has("coming_label")) f.coming_label = text(body.coming_label, 60) || null;
  if (has("remind")) f.remind = body.remind === true;
  if (has("sort_order")) f.sort_order = Math.max(0, Math.min(9999, Math.floor(Number(body.sort_order) || 0)));
  if (has("images")) {
    const raw = Array.isArray(body.images) ? body.images : [];
    if (raw.length > MAX_PHOTOS) return { error: `A bundle can hold up to ${MAX_PHOTOS} photos.` };
    const photos = parsePhotos(raw);
    if (photos.length < raw.length) {
      return { error: "One of the photos isn't from the Image Library. Remove it, then upload it or choose it from the library." };
    }
    const bad = photos.map(photoProblem).find(Boolean);
    if (bad) return { error: `A photo shown between dates needs fixing. ${bad}` };
    f.images = photosToSave(photos);
  }
  if (has("slots")) {
    const slots: BundleSlot[] = [];
    for (const raw of (Array.isArray(body.slots) ? body.slots : []).slice(0, 24)) {
      if (!raw || typeof raw !== "object") continue;
      const it = raw as Record<string, unknown>;
      const name = text(it.name, 120);
      const quantity = Math.max(1, Math.min(24, Math.floor(Number(it.quantity) || 1)));
      const part = text(it.part, 40);
      const type = text(it.type, 80);
      if (!name) continue;
      const image = isPhotoUrl(it.image) ? { image: it.image } : {};
      if (it.kind === "product" && part) slots.push({ kind: "product", part, name, quantity, ...image });
      else if (it.kind === "type" && type) slots.push({ kind: "type", type, name, quantity, ...image });
      else if (it.kind === "note") slots.push({ kind: "note", name, quantity, ...image });
    }
    f.slots = slots;
  }
  if (has("moments")) {
    const moments = parseMoments(body.moments);
    const keys = f.slots ? new Set((f.slots as BundleSlot[]).map(slotKey)) : null;
    f.moments = keys ? moments.map((m) => ({ ...m, pieces: m.pieces.filter((k) => keys.has(k)) })) : moments;
  }
  return { fields: f };
}

export const isId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);

/** Words: formatted text is cleaned, older plain text kept as it is. */
function richOrPlain(v: unknown, max: number): string {
  const s = String(v ?? "").trim();
  return (/<[a-z/]/i.test(s) ? sanitizeWithLinks(s) : s).slice(0, max);
}

/** Whether a row marked "on sale" can actually be sold. */
export function liveProblem(row: Record<string, unknown>): string | null {
  if (row.status !== "live") return null;
  return saleProblem({
    slots: Array.isArray(row.slots) ? (row.slots as BundleSlot[]) : [],
    percent_off: row.percent_off == null ? null : Number(row.percent_off),
  });
}

export async function loadProducts(): Promise<BundleProductOption[]> {
  const { data, error } = await supabaseServer
    .from("storefront_products")
    .select("*")
    .in("storefront_channel", ["d2c", "both"])
    .order("part");
  if (error || !data) return [];
  const url = (path: string) => supabaseServer.storage.from("media-kit").getPublicUrl(path).data.publicUrl;
  return (data as Record<string, unknown>[])
    .filter((r) => !/^tester\b/i.test(String(r.display_name ?? "")))
    .map((r) => {
      const fragrance = String(r.fragrance ?? "").trim();
      // The storefront reads a product's type from its display name too.
      const name = String(r.display_name ?? r.product_form ?? r.product_type ?? "").trim();
      const form = name;
      const assets = (Array.isArray(r.assets) ? r.assets : []) as { asset_type?: string; storage_path?: string; sort_order?: number | null }[];
      // The storefront gallery's order: as dragged on the product page, else by type.
      const types = ["front", "benefits", "lifestyle", "fragrance", "ingredients"];
      const rank = (t: string | undefined) => (types.includes(t ?? "") ? types.indexOf(t as string) : types.length);
      const last = Number.MAX_SAFE_INTEGER;
      return {
        part: String(r.part),
        brand: (String(r.brand).toLowerCase() === "ni" ? "NI" : "Sassy") as BundleBrand,
        // Lip flavours and the like carry no fragrance: their name is enough.
        label: fragrance && !name.toLowerCase().includes(fragrance.toLowerCase()) ? `${fragrance} ${name}` : name,
        fragrance,
        form,
        msrp: r.msrp == null ? null : Number(r.msrp),
        images: assets
          .filter((a) => a.storage_path)
          .sort((a, b) => (a.sort_order ?? last) - (b.sort_order ?? last) || rank(a.asset_type) - rank(b.asset_type))
          .slice(0, 8)
          .map((a) => url(a.storage_path as string)),
        sellable:
          r.in_stock === false ? 0 : r.on_hand == null ? null : Math.max(0, Number(r.on_hand) - RETAIL_RESERVE),
      };
    });
}

/* ─── Sets ─── */

export function shapeSet(row: Record<string, unknown>): BundleSet {
  const raw = row.shared && typeof row.shared === "object" && !Array.isArray(row.shared) ? (row.shared as Record<string, unknown>) : {};
  return { ...(row as unknown as BundleSet), shared: Object.fromEntries(Object.entries(raw).filter(([k]) => isSharedField(k))) };
}

/** Every set, or null before its migration. */
export async function loadSets(): Promise<BundleSet[] | null> {
  const { data, error } = await supabaseServer.from("storefront_bundle_sets").select("*").order("sort_order").order("name");
  if (error) return null;
  return ((data ?? []) as Record<string, unknown>[]).map(shapeSet);
}

/** Settings a save is asked to make the same on every scent. */
export const SHARE_ALL = "share_all";

/**
 * Put a bundle's edits live: its own row, and for the settings its set shares,
 * the set and its other scents. The others go first, and the row that holds the
 * unpublished edits last, so a failure part-way can simply be tried again.
 * Returns what went wrong, or null.
 */
export async function publish(current: Bundle, fields: Record<string, unknown>, shareAll: string[]): Promise<string | null> {
  const saved = { ...current, ...fields, overrides: ((fields.overrides as string[] | undefined) ?? current.overrides) } as Bundle;
  if (saved.set_id) {
    const { data, error } = await supabaseServer.from("storefront_bundles").select(COLS).eq("set_id", saved.set_id);
    if (error) return error.message;
    const siblings = ((data ?? []) as Record<string, unknown>[]).map(shape).filter((b) => b.id !== saved.id);
    const forced = shareAll.filter((f) => isSharedField(f) && !saved.overrides.includes(f));
    const asked: Record<string, unknown> = { ...fields };
    for (const f of forced) if (!(f in asked)) asked[f] = saved[f as keyof Bundle];
    const plan = spreadShared(
      saved,
      asked,
      siblings.map((b) => ({ ...b, overrides: b.overrides.filter((f) => !forced.includes(f)) })),
    );
    if ("percent_off" in plan.shared && plan.shared.percent_off == null && siblings.some((b) => b.status === "live" && !b.overrides.includes("percent_off"))) {
      return "Other scents of this set are on sale and share its percentage, so it can't be blank.";
    }
    for (const r of plan.rows) {
      const b = siblings.find((x) => x.id === r.id)!;
      const patch: Record<string, unknown> = { ...r.fields, updated_at: new Date().toISOString() };
      if (forced.some((f) => b.overrides.includes(f))) patch.overrides = b.overrides.filter((f) => !forced.includes(f));
      // A setting that just changed for the whole set is no longer that scent's pending edit.
      if (b.draft) {
        const rest = Object.fromEntries(Object.entries(b.draft).filter(([k]) => !(k in r.fields)));
        patch.draft = Object.keys(rest).length ? rawDraft(rest) : null;
      }
      const { error: e } = await supabaseServer.from("storefront_bundles").update(patch).eq("id", r.id);
      if (e) return `Couldn't update ${b.name}: ${e.message}. Nothing was lost, so try again.`;
    }
    if (Object.keys(plan.shared).length) {
      const { data: set } = await supabaseServer.from("storefront_bundle_sets").select("shared").eq("id", saved.set_id).maybeSingle();
      const { error: e } = await supabaseServer
        .from("storefront_bundle_sets")
        .update({ shared: { ...((set?.shared as object) ?? {}), ...plan.shared }, updated_at: new Date().toISOString() })
        .eq("id", saved.set_id);
      if (e) return e.message;
    }
  }
  const { error } = await supabaseServer
    .from("storefront_bundles")
    .update({ ...fields, draft: null, updated_at: new Date().toISOString() })
    .eq("id", saved.id);
  if (!error) return null;
  return error.code === "23505" ? "Another bundle already uses that page address." : error.message;
}

/** A draft back in the form it's stored in. */
export const rawDraft = (d: Record<string, unknown>) =>
  "images" in d ? { ...d, images: photosToSave(parsePhotos(d.images)) } : d;

/** A new scent's moments: its set's titles and pieces, waiting for photos. */
export const momentsFor = (from: Bundle, slots: BundleSlot[]) => carryMoments(from, { moments: [], slots });
