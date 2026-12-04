import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { canOpenPath } from "@/components/navConfig";
import type { UserRole } from "@/components/UserContext";
import { loadProductPhotos } from "@/lib/marketplacePhotos";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * GET /api/marketplace/photos?sku=X
 *
 * One product's FMG photos beside the images its MarketTime and Faire listings
 * hold now (lib/marketplacePhotos.ts). Reads only. For whoever can open the
 * Marketplace Listings page.
 */
export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!canOpenPath(user.access as UserRole, "/products/marketplaces")) {
    return NextResponse.json({ error: "Your account can't open Marketplace Listings." }, { status: 403 });
  }
  const sku = (new URL(request.url).searchParams.get("sku") ?? "").trim();
  if (!sku) return NextResponse.json({ error: "Send a sku." }, { status: 400 });
  try {
    return NextResponse.json(await loadProductPhotos(sku));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
