import { NextResponse } from "next/server";
import { isStorefrontRequest } from "@/lib/storefrontSecret";
import { locateStores } from "@/lib/storeLocator";
import type { Brand } from "@/types/brand";

export const runtime = "nodejs";
export const maxDuration = 60;

const BRAND: Record<string, Brand> = { sassy: "Sassy", ni: "NI" };

/**
 * POST /api/storefront/store-locator   { store: "sassy" | "ni", zip, product? }
 *
 * The storefronts' "Where to buy" page and chat ask here for the few stores
 * nearest a shopper's zip that carry a product. Called server to server with
 * STOREFRONT_NOTIFY_SECRET, never from a browser. What comes back, and why it
 * is so little, is in lib/storeLocator.
 */
export async function POST(request: Request) {
  if (!isStorefrontRequest(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as { store?: string; zip?: string; product?: string | null };
  const brand = BRAND[String(body.store ?? "").toLowerCase()];
  if (!brand) return NextResponse.json({ error: "store must be sassy or ni." }, { status: 400 });

  try {
    const result = await locateStores({ brand, zip: String(body.zip ?? ""), product: body.product });
    return NextResponse.json(result, { status: result.ok ? 200 : result.reason === "busy" ? 429 : 400 });
  } catch (e) {
    console.error("[storefront/store-locator]", e);
    return NextResponse.json({ error: "Stores couldn't be looked up." }, { status: 500 });
  }
}
