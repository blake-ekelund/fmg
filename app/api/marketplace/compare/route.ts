import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { canOpenPath } from "@/components/navConfig";
import type { UserRole } from "@/components/UserContext";
import { marketplaceCompare, trimForList } from "@/lib/marketplaceCompare";
import { readLive } from "@/lib/marketplaceLiveStore";

export const runtime = "nodejs";
export const maxDuration = 120;

/**
 * GET /api/marketplace/compare            every product, long text cut short
 * GET /api/marketplace/compare?sku=X      one product, text in full
 *   &fresh=1                              re-read the sites instead of the 5-minute copy
 *
 * Our catalog beside the live MarketTime and Faire listings (read-only; see
 * lib/marketplaceCompare.ts). For whoever can open Products.
 */
export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!canOpenPath(user.access as UserRole, "/products/marketplaces")) {
    return NextResponse.json({ error: "Your account can't open Products." }, { status: 403 });
  }
  const params = new URL(request.url).searchParams;
  try {
    const result = await marketplaceCompare(params.get("fresh") === "1");
    const sku = (params.get("sku") ?? "").trim().toUpperCase();
    if (sku) {
      const row = result.rows.find((r) => r.sku.toUpperCase() === sku) ?? null;
      // Which of this product's fields are live on which site (phase 5), for the Details tab.
      const live = await readLive(sku);
      return NextResponse.json({ row, errors: result.errors, loadedAt: result.loadedAt, live: live.rows.filter((r) => !r.off_at), livePaused: live.paused });
    }
    return NextResponse.json({ rows: trimForList(result.rows), errors: result.errors, loadedAt: result.loadedAt });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
