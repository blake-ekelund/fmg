import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabaseServer";
import { requireCatalogEditor, requireInternalUser } from "@/lib/email/server-auth";
import { sanitizeRichText } from "@/lib/richText";
import { liveSummary, syncLive } from "@/lib/marketplaceLive";

export const runtime = "nodejs";

/**
 * A product's storefront copy — the same `media_kit_products` columns the
 * Products page edits, so a change made here IS the catalog change (no
 * draft: the stores read it live, within about a minute).
 *
 *  GET   ?part=…                      — the copy fields, the fragrance notes + the product's name.
 *  PATCH { part, field, value }       — one field, rich-text sanitized.
 *  PATCH { part, notes: {top,mid,dry} } — the fragrance notes (inventory_products
 *                                         metafields.notes), all three replaced.
 *
 * Used by the Website editor, where shoppers' product text is typed straight
 * onto the page. Service role, internal staff only.
 */

/** Editor field name → media_kit_products column. */
const COPY_FIELDS = {
  shortDescription: "short_description",
  longDescription: "long_description",
  benefits: "benefits",
  ingredients: "ingredients_text",
  howToUse: "how_to_use",
} as const;
type CopyField = keyof typeof COPY_FIELDS;

const MAX = 20000;

/** Fragrance notes live in inventory_products.metafields.notes as {top, mid, dry}. */
const NOTE_KEYS = ["top", "mid", "dry"] as const;
type Notes = Partial<Record<(typeof NOTE_KEYS)[number], string>>;

function readNotes(metafields: unknown): Notes {
  const raw = (metafields as { notes?: unknown } | null)?.notes;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Notes = {};
  for (const k of NOTE_KEYS) {
    const v = (raw as Record<string, unknown>)[k];
    if (typeof v === "string" && v.trim()) out[k] = v.trim().slice(0, 500);
  }
  return out;
}

/** The page's editor can hand back any markup it shows (links, headings,
 *  the ® superscript): keep the text of anything the catalog doesn't allow,
 *  then the catalog's own allowlist sanitizer. */
function clean(value: string): string {
  const kept = value
    // Headings from the page's toolbar → paragraphs.
    .replace(/<(\/?)h[1-6][^>]*>/gi, "<$1p>")
    .replace(/<(?!\/?(p|br|strong|em|b|i|ul|ol|li|div)\b)\/?[a-z][^>]*>/gi, "");
  const html = sanitizeRichText(kept);
  // One plain paragraph = plain text, like legacy copy.
  const single = html.match(/^<p>([^<]*)<\/p>$/);
  return single ? single[1].replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'") : html;
}

export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const part = new URL(request.url).searchParams.get("part");
  if (!part) return NextResponse.json({ error: "part is required" }, { status: 400 });
  const [copy, product] = await Promise.all([
    supabaseServer
      .from("media_kit_products")
      .select("short_description, long_description, benefits, ingredients_text, how_to_use")
      .eq("part", part)
      .maybeSingle(),
    supabaseServer.from("inventory_products").select("display_name, metafields").eq("part", part).maybeSingle(),
  ]);
  if (copy.error) return NextResponse.json({ error: copy.error.message }, { status: 500 });
  const row = (copy.data ?? {}) as Record<string, string | null>;
  return NextResponse.json({
    part,
    name: (product.data as { display_name: string | null } | null)?.display_name || part,
    found: !!product.data,
    notes: readNotes((product.data as { metafields?: unknown } | null)?.metafields),
    copy: Object.fromEntries(
      Object.entries(COPY_FIELDS).map(([field, col]) => [field, row[col] ?? ""]),
    ) as Record<CopyField, string>,
  });
}

export async function PATCH(request: Request) {
  const { profile: user, denied } = await requireCatalogEditor(request);
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) as { part?: unknown; field?: unknown; value?: unknown; notes?: unknown };
  const part = typeof body.part === "string" ? body.part.trim() : "";

  // Fragrance notes: replace all three on the product row, keeping its other metafields.
  if (part && body.notes && typeof body.notes === "object" && !Array.isArray(body.notes)) {
    const notes = readNotes({ notes: body.notes });
    const { data: row, error: readErr } = await supabaseServer
      .from("inventory_products")
      .select("part, metafields")
      .eq("part", part)
      .maybeSingle();
    if (readErr) return NextResponse.json({ error: readErr.message }, { status: 500 });
    if (!row) return NextResponse.json({ error: `No product with part number ${part}.` }, { status: 404 });
    const current = (row as { metafields: unknown }).metafields;
    const metafields = { ...(current && typeof current === "object" && !Array.isArray(current) ? current : {}) } as Record<string, unknown>;
    if (Object.keys(notes).length > 0) metafields.notes = notes;
    else delete metafields.notes;
    const { error: saveErr } = await supabaseServer
      .from("inventory_products")
      .update({ metafields, updated_at: new Date().toISOString() })
      .eq("part", part);
    if (saveErr) return NextResponse.json({ error: saveErr.message }, { status: 500 });
    return NextResponse.json({ ok: true, notes });
  }

  const field = body.field as CopyField;
  if (!part || !(field in COPY_FIELDS) || typeof body.value !== "string") {
    return NextResponse.json({ error: "part, field and value are required" }, { status: 400 });
  }
  if (body.value.length > MAX) return NextResponse.json({ error: "That's too long." }, { status: 400 });
  const value = clean(body.value);
  const { error } = await supabaseServer.from("media_kit_products").upsert(
    { part, [COPY_FIELDS[field]]: value || null, updated_at: new Date().toISOString() },
    { onConflict: "part" },
  );
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  // The long description is what MarketTime and Faire show. If someone has made
  // it live there, this save goes to those listings too (lib/marketplaceLive.ts).
  let live: ReturnType<typeof liveSummary> = null;
  if (field === "longDescription") {
    try {
      live = liveSummary(await syncLive(part, { id: user.id, name: user.email ?? "FMG staff" }));
    } catch {
      // The save itself stands; the product's Marketplaces tab shows where the listings are.
    }
  }
  return NextResponse.json({ ok: true, value, live });
}
