import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { supabaseServer } from "@/lib/supabaseServer";
import {
  BUNDLES_MIGRATION_HINT,
  MAX_PHOTOS,
  RETAIL_RESERVE,
  isPhotoUrl,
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

export const runtime = "nodejs";

/**
 * Bundles (lib/bundles.ts).
 *
 * GET    /api/bundles            every bundle, plus the products that can go in one
 * POST   /api/bundles            create
 * PATCH  /api/bundles  { id, … } update
 * DELETE /api/bundles?id=…       delete
 */

const BRANDS: BundleBrand[] = ["NI", "Sassy"];
const STATUSES: BundleStatus[] = ["draft", "coming_soon", "live"];
// Everything, so the page works before moments (migration 20261130040000) exist.
const COLS = "*";
const MOMENTS_HINT =
  "Moments need a database update first (20261130040000_bundle_moments.sql). Remove the moments to save the rest.";

const tableMissing = (msg: string | undefined) => !!msg && /storefront_bundles|schema cache|does not exist/i.test(msg);
const migrationResponse = () =>
  NextResponse.json({ error: BUNDLES_MIGRATION_HINT, needsMigration: true }, { status: 503 });

const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

function shape(row: Record<string, unknown>): Bundle {
  return {
    ...(row as unknown as Bundle),
    percent_off: row.percent_off == null ? null : Number(row.percent_off),
    images: parsePhotos(row.images),
    moments: parseMoments(row.moments),
    sell_short: row.sell_short === true,
    slots: Array.isArray(row.slots) ? (row.slots as BundleSlot[]) : [],
  };
}

/** The writable fields of a request body, cleaned. Returns an error string
 *  when something required is wrong. `partial` allows fields to be absent. */
function clean(body: Record<string, unknown>, partial: boolean): { fields: Record<string, unknown> } | { error: string } {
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
  if (has("short_description")) f.short_description = text(body.short_description, 600);
  if (has("long_description")) f.long_description = text(body.long_description, 6000);
  if (has("benefits")) {
    f.benefits = text(body.benefits, 4000)
      .split(/\r?\n/)
      .map((l) => l.replace(/^[\s•\-*]+/, "").trim())
      .filter(Boolean)
      .join("\n");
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

/** Whether a row marked "on sale" can actually be sold. */
function liveProblem(row: Record<string, unknown>): string | null {
  if (row.status !== "live") return null;
  return saleProblem({
    slots: Array.isArray(row.slots) ? (row.slots as BundleSlot[]) : [],
    percent_off: row.percent_off == null ? null : Number(row.percent_off),
  });
}

async function loadProducts(): Promise<BundleProductOption[]> {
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

export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const { data, error } = await supabaseServer
    .from("storefront_bundles")
    .select(COLS)
    .order("brand")
    .order("sort_order")
    .order("name");
  if (error) {
    if (tableMissing(error.message)) return migrationResponse();
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({
    bundles: ((data ?? []) as Record<string, unknown>[]).map(shape),
    products: await loadProducts(),
  });
}

export async function POST(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Nothing to save." }, { status: 400 });

  const cleaned = clean(body, false);
  if ("error" in cleaned) return NextResponse.json({ error: cleaned.error }, { status: 400 });
  const problem = liveProblem(cleaned.fields);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  // None is the column's default, and saves without the migration.
  if (!(cleaned.fields.moments as unknown[] | undefined)?.length) delete cleaned.fields.moments;
  if (!cleaned.fields.sell_short) delete cleaned.fields.sell_short;

  const { data, error } = await supabaseServer.from("storefront_bundles").insert(cleaned.fields).select(COLS).single();
  if (error) {
    if (/moments/i.test(error.message)) return NextResponse.json({ error: MOMENTS_HINT }, { status: 503 });
    if (tableMissing(error.message)) return migrationResponse();
    if (error.code === "23505") {
      return NextResponse.json({ error: "Another bundle already uses that page address." }, { status: 409 });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ bundle: shape(data as Record<string, unknown>) });
}

export async function PATCH(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const id = typeof body?.id === "string" && /^[0-9a-f-]{36}$/i.test(body.id) ? body.id : null;
  if (!body || !id) return NextResponse.json({ error: "This page is out of date. Refresh it and try again." }, { status: 400 });

  const cleaned = clean(body, true);
  if ("error" in cleaned) return NextResponse.json({ error: cleaned.error }, { status: 400 });

  // Going on sale is checked against the bundle as it will be after this save.
  const { data: current, error: readErr } = await supabaseServer.from("storefront_bundles").select(COLS).eq("id", id).maybeSingle();
  if (readErr) {
    if (tableMissing(readErr.message)) return migrationResponse();
    return NextResponse.json({ error: readErr.message }, { status: 500 });
  }
  if (!current) return NextResponse.json({ error: "That bundle no longer exists." }, { status: 404 });
  const problem = liveProblem({ ...(current as Record<string, unknown>), ...cleaned.fields });
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  if (!("moments" in (current as Record<string, unknown>))) {
    if ((cleaned.fields.moments as unknown[] | undefined)?.length) {
      return NextResponse.json({ error: MOMENTS_HINT }, { status: 503 });
    }
    delete cleaned.fields.moments;
  }
  // Off is the column's default, and saves without its migration.
  if (!("sell_short" in (current as Record<string, unknown>)) && !cleaned.fields.sell_short) delete cleaned.fields.sell_short;

  const { data, error } = await supabaseServer
    .from("storefront_bundles")
    .update({ ...cleaned.fields, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select(COLS)
    .single();
  if (error) {
    if (error.code === "23505") {
      return NextResponse.json({ error: "Another bundle already uses that page address." }, { status: 409 });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ bundle: shape(data as Record<string, unknown>) });
}

export async function DELETE(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Unknown bundle." }, { status: 400 });
  const { error } = await supabaseServer.from("storefront_bundles").delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
