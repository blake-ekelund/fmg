import { supabaseServer } from "@/lib/supabaseServer";
import { canEditCatalog } from "@/lib/catalogAccess";
import { canOpenPath } from "@/components/navConfig";
import { composeDisplayName } from "@/components/products/copySheet";
import { syncFragranceImages } from "@/lib/images/registry";
import type { ImportAdapter } from "./adapters";
import type { ExistingRecord } from "./engine";
import { COPY_KEYS, NEW_PRODUCT_FIELDS, inventoryColumns, newProductRefiner, newProductRow, productValues } from "./newProductRules";
import { backupOf, pageAll, text } from "./rows";

/**
 * Adding products and copying details between them, against the database. The
 * rules are in newProductRules.ts. Portal only: nothing here reaches Fishbowl
 * or GS1.
 */

async function must<T>(q: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data;
}

export async function loadProducts(): Promise<ExistingRecord[]> {
  const [inv, copy] = await Promise.all([pageAll("inventory_products", "*"), pageAll("media_kit_products", ["part", ...COPY_KEYS].join(", "))]);
  const copyBy = new Map(copy.map((c) => [text(c.part), c]));
  return inv.map((p) => {
    const part = text(p.part);
    const scent = text(p.fragrance);
    return {
      id: part,
      // The part number leads: a whole line of products shares one name.
      label: [part, [text(p.display_name), scent].filter(Boolean).join(", ")].filter(Boolean).join(" "),
      sub: part,
      values: productValues(p, copyBy.get(part)),
    };
  });
}

/** Someone else may have taken the UPC since the proposal was made. */
async function checkUpcFree(upc: string, part: string) {
  const rows = await must(supabaseServer.from("inventory_products").select("part").eq("barcode", upc).neq("part", part).limit(1));
  if (rows?.length) throw new Error(`UPC ${upc} now belongs to ${(rows[0] as { part: string }).part}`);
}

/** Link the source's own photos (the shared scent photos follow the fragrance by themselves). Files are shared, never duplicated. */
async function copyPhotos(from: string, to: string) {
  const photos = (await must(supabaseServer.from("media_kit_assets").select("*").eq("part", from).is("shared_from", null))) as Record<string, unknown>[] | null;
  if (!photos?.length) return;
  await must(
    supabaseServer.from("media_kit_assets").insert(
      photos.map((p) => ({ part: to, asset_type: p.asset_type, storage_path: p.storage_path, tags: p.tags, sort_order: p.sort_order })),
    ),
  );
}

/** Take a product, its copy and its photo links out of the portal. The photo files stay. */
export async function dropProduct(part: string) {
  await must(supabaseServer.from("media_kit_assets").delete().eq("part", part));
  await must(supabaseServer.from("media_kit_products").delete().eq("part", part));
  await must(supabaseServer.from("inventory_products").delete().eq("part", part));
}

/** Add one product, unpublished. All of it is saved, or none of it. */
export async function createProduct(values: Record<string, string>): Promise<string> {
  const part = values.part;
  const now = new Date().toISOString();
  if (values.barcode) await checkUpcFree(values.barcode, part);
  const { error } = await supabaseServer.from("inventory_products").insert(newProductRow(values, now));
  if (error) throw new Error(error.code === "23505" ? `${part} already exists` : error.message);
  try {
    const copy = Object.fromEntries(COPY_KEYS.filter((k) => values[k]).map((k) => [k, values[k]]));
    if (Object.keys(copy).length) {
      await must(supabaseServer.from("media_kit_products").upsert({ part, ...copy, created_at: now, updated_at: now }, { onConflict: "part" }));
    }
    if (values.copy_photos === "yes" && values.copy_from) await copyPhotos(values.copy_from, part);
    await syncFragranceImages({ part });
  } catch (e) {
    await dropProduct(part).catch((x) => console.error("[new-product] could not clean up", part, x));
    throw e;
  }
  return part;
}

/** Undo of an add. Something a person has worked on since is theirs, so it stays. */
async function removeUntouched(part: string) {
  const row = (await must(supabaseServer.from("inventory_products").select("*").eq("part", part).maybeSingle())) as Record<string, unknown> | null;
  if (!row) return;
  if (row.storefront_channel && row.storefront_channel !== "off") throw new Error("it is on sale now");
  const made = Date.parse(text(row.created_at));
  const later = (t: unknown, slack: number) => !!t && Date.parse(text(t)) - made > slack;
  if (later(row.updated_at, 1000)) throw new Error("it was edited after the import");
  const copy = (await must(supabaseServer.from("media_kit_products").select("updated_at").eq("part", part).maybeSingle())) as { updated_at: string } | null;
  if (later(copy?.updated_at, 1000)) throw new Error("its descriptions were edited after the import");
  const photos = (await must(supabaseServer.from("media_kit_assets").select("uploaded_at").eq("part", part).is("shared_from", null))) as { uploaded_at: string }[] | null;
  if (photos?.some((p) => later(p.uploaded_at, 120_000))) throw new Error("photos were added after the import");
  await dropProduct(part);
}

async function updateProduct(part: string, patch: Record<string, string>) {
  const now = new Date().toISOString();
  if (patch.barcode) await checkUpcFree(patch.barcode, part);
  const inv = inventoryColumns(patch);
  const noteKeys = Object.keys(patch).filter((k) => k.startsWith("note_"));
  const named = ["brand", "product_name", "product_form", "is_tester"].some((k) => k in patch);
  if (noteKeys.length || named) {
    const row = (await must(supabaseServer.from("inventory_products").select("*").eq("part", part).maybeSingle())) as Record<string, unknown> | null;
    if (!row) throw new Error("it no longer exists");
    if (noteKeys.length) {
      const meta = { ...((row.metafields as Record<string, unknown> | null) ?? {}) };
      const notes = { ...((meta.notes as Record<string, string> | undefined) ?? {}) };
      for (const k of noteKeys) {
        if (patch[k]) notes[k.slice(5)] = patch[k];
        else delete notes[k.slice(5)];
      }
      if (Object.keys(notes).length) meta.notes = notes;
      else delete meta.notes;
      inv.metafields = meta;
    }
    if (named) {
      const name = composeDisplayName({ ...row, ...inv } as Parameters<typeof composeDisplayName>[0]);
      if (name) inv.display_name = name;
    }
  }
  // Always stamped, so the Products list shows the product as updated.
  await must(supabaseServer.from("inventory_products").update({ ...inv, updated_at: now }).eq("part", part));
  const copy = Object.fromEntries(COPY_KEYS.filter((k) => k in patch).map((k) => [k, patch[k] || null]));
  if (Object.keys(copy).length) {
    await must(supabaseServer.from("media_kit_products").upsert({ part, ...copy, updated_at: now }, { onConflict: "part" }));
  }
  if ("fragrance" in patch) await syncFragranceImages({ part });
}

export const newProducts: ImportAdapter = {
  kind: "new_products",
  about:
    "ADD products that don't exist yet, and copy details from one product to another (a Copy from column names the product to copy). This is the kind for the new-product template, and for any list of new part numbers. New ones start unpublished. Each needs a part number plus either Copy from, or brand and form (and product name for Sassy). Retail and wholesale prices are allowed on new products only. On a part number that already exists, copying fills blanks only.",
  noun: "product",
  home: "Products",
  href: (id) => `/products/${encodeURIComponent(id)}`,
  canUse: (role) => canOpenPath(role, "/products") && canEditCatalog(role),
  denied: "This account can view products but not add or change them. Ask Blake or Brooke if something is needed.",
  fields: NEW_PRODUCT_FIELDS,
  // The part number and nothing else: a line for a new code must never land on
  // an old product because the name or UPC looks alike.
  matchBy: ["part"],
  exactOnly: true,
  createNeeds: "part",
  refiner: newProductRefiner,
  load: loadProducts,
  backup: (ids) => backupOf(ids, [["inventory_products", "part"], ["media_kit_products", "part"]]),
  valuesOf: (copy) => {
    const all = productValues(copy.inventory_products ?? {}, copy.media_kit_products);
    return Object.fromEntries(NEW_PRODUCT_FIELDS.filter((f) => !f.control && f.key !== "part").map((f) => [f.key, all[f.key]]));
  },
  update: updateProduct,
  create: createProduct,
  remove: removeUntouched,
};
