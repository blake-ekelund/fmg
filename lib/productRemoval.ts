/**
 * Archive or delete products, taking their MarketTime and Faire listings with
 * them.
 *
 *   Archive  off our stores and out of the forecast, then off both sites
 *            (archiveListings). A site that won't take it is reported; the
 *            product is still archived, and archiving it again tries again.
 *   Delete   the listings first. Only when every one is gone does the product
 *            go, so a failed delete leaves something to try again with.
 *
 * Fishbowl, past orders and sales history are never touched, and photo files
 * stay in the Image Library.
 */
import { supabaseServer } from "@/lib/supabaseServer";
import { dropProduct } from "@/lib/imports/newProducts";
import { metaKey, PRODUCT_BUCKET } from "@/lib/images/registry";
import { archiveListings, deleteListings, listedOn, readSites, type ListedOn } from "@/lib/marketplaceListing";

type Who = { id: string; name: string };
export type RemovalCheck = { part: string; listings: ListedOn[]; bundles: string[] };
export type RemovalResult = { part: string; ok: boolean; notes: string[] };

/** Bundles holding each part. A bundle with a deleted piece would break on the store. */
async function bundlesHolding(parts: string[]): Promise<Map<string, string[]>> {
  const { data, error } = await supabaseServer.from("storefront_bundles").select("name, scent_label, slots, draft");
  if (error) throw new Error(`Couldn't check the bundles: ${error.message}`);
  const rows = ((data ?? []) as { name: string; scent_label: string | null; slots: unknown; draft: unknown }[]).map((b) => ({
    name: [b.name, b.scent_label].filter(Boolean).join(", "),
    text: JSON.stringify([b.slots, b.draft]),
  }));
  return new Map(parts.map((p) => [p, rows.filter((b) => b.text.includes(JSON.stringify(p))).map((b) => b.name)]));
}

export async function checkRemoval(parts: string[]): Promise<{ rows: RemovalCheck[]; errors: string[] }> {
  const [{ reads, errors }, bundles] = await Promise.all([readSites(), bundlesHolding(parts)]);
  return { rows: parts.map((part) => ({ part, listings: listedOn(reads, part), bundles: bundles.get(part) ?? [] })), errors: Object.values(errors) };
}

async function setArchived(part: string) {
  const { data, error } = await supabaseServer
    .from("inventory_products")
    .update({ is_forecasted: false, storefront_channel: "off" })
    .eq("part", part)
    .select("part");
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error(`${part} isn't in Products any more.`);
}

async function removeFromPortal(part: string) {
  // Give every photo a library entry first, so its file is still there to find.
  const { data: photos, error } = await supabaseServer.from("media_kit_assets").select("storage_path").eq("part", part);
  if (error) throw new Error(error.message);
  const paths = [...new Set(((photos ?? []) as { storage_path: string }[]).map((p) => p.storage_path))];
  if (paths.length) {
    const { error: e } = await supabaseServer
      .from("email_asset_meta")
      .upsert(paths.map((p) => ({ path: metaKey(PRODUCT_BUCKET, p) })), { onConflict: "path", ignoreDuplicates: true });
    if (e) throw new Error(e.message);
  }
  await dropProduct(part);
  // Its listings are gone, so there is nothing left to keep in step.
  await supabaseServer.from("marketplace_live").delete().eq("sku", part);
}

/** One product after another; one failing never stops the rest. */
export async function removeProducts(action: "archive" | "delete", parts: string[], user: Who): Promise<RemovalResult[]> {
  const out: RemovalResult[] = [];
  const bundles = action === "delete" ? await bundlesHolding(parts) : null;
  const { reads, errors } = await readSites();
  const unread = Object.values(errors);
  for (const part of parts) {
    try {
      if (action === "archive") {
        await setArchived(part);
        out.push({ part, ok: true, notes: [...unread, ...(await archiveListings(reads, part, user))] });
        continue;
      }
      const held = bundles!.get(part) ?? [];
      if (held.length) throw new Error(`It's in ${held.length === 1 ? "the bundle" : "the bundles"} ${held.join("; ")}. Take it out first.`);
      if (unread.length) throw new Error(`${unread.join(" ")} It wasn't deleted.`);
      const { data, error } = await supabaseServer.from("inventory_products").select("part").eq("part", part).maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) throw new Error(`${part} isn't in Products any more.`);
      const problems = await deleteListings(reads, part, user);
      if (problems.length) throw new Error(`${problems.join(" ")} It's still in Products, so you can try again.`);
      await removeFromPortal(part);
      out.push({ part, ok: true, notes: [] });
    } catch (e) {
      out.push({ part, ok: false, notes: [e instanceof Error ? e.message : String(e)] });
    }
  }
  return out;
}
