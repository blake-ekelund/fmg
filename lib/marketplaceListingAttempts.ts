import { createHash } from "node:crypto";
import { supabaseServer } from "@/lib/supabaseServer";
import type { PushSite } from "@/lib/marketplacePushRules";

export type CreateAttempt = {
  id: string;
  sku: string;
  status: string;
  listing_ref: { recordID?: number; productId?: string; variantId?: string };
  detail: string | null;
};

const key = (sku: string) => sku.trim().toUpperCase();

/** The log's existing UUID primary key is also an atomic claim across server instances.
 * A new generation is allowed only after a definite refusal. Never update or
 * delete earlier attempts to release a claim. */
export function createClaim(site: PushSite, sku: string, rejectedId = ""): string {
  const bytes = createHash("sha256").update(JSON.stringify(["fmg-listing", site, key(sku), rejectedId])).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 15) | 0x80;
  bytes[8] = (bytes[8] & 63) | 0x80;
  const hex = bytes.toString("hex");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

export const duplicateResponse = (detail: string) => /duplicate|already exists|already in use|id_catalog_unique|\(409\)/i.test(detail);

/** A timeout, malformed success, duplicate, or failed GET never permits a second POST. */
export function refusedCreate(detail: string): boolean {
  return /^(?:MarketTime POST \/items|Faire POST \/products) failed \((400|401|403|422|429)\)/.test(detail) && !duplicateResponse(detail);
}

/** Older Faire code stored the returned product ID only inside the failed GET message. */
export function previousProductId(a: CreateAttempt): string | undefined {
  return a.listing_ref.productId || a.detail?.match(/"entity_token"\s*:\s*"(p_[\w-]+)"/)?.[1];
}

/** Only creation events are relevant. Read newest first, including old mixed-case SKUs.
 * Failure to check the log must never be interpreted as permission to create. */
export async function previousCreates(site: PushSite, missing: string[]): Promise<Map<string, CreateAttempt>> {
  const wanted = new Set(missing.map(key));
  const found = new Map<string, CreateAttempt>();
  for (let from = 0; wanted.size; from += 500) {
    const { data, error } = await supabaseServer.from("marketplace_push_log")
      .select("id, sku, status, listing_ref, detail").eq("site", site)
      .contains("changes", JSON.stringify([{ field: "listing", label: "Listing created" }]))
      .order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, from + 499);
    if (error || !data) throw new Error("Couldn't check previous listing attempts. Refresh before publishing.");
    for (const row of data as CreateAttempt[]) {
      const sku = key(row.sku);
      if (wanted.delete(sku)) found.set(sku, row);
    }
    if (data.length < 500) break;
  }
  return found;
}
