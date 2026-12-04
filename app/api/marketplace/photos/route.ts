import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { canOpenPath } from "@/components/navConfig";
import type { UserRole } from "@/components/UserContext";
import { loadProductPhotos } from "@/lib/marketplacePhotos";
import { readPushLog } from "@/lib/marketplacePush";
import { knownFaireMatches } from "@/lib/marketplaceImageSet";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * GET /api/marketplace/photos?sku=X
 *
 * One product's FMG photos beside the images its MarketTime and Faire listings
 * hold now (lib/marketplacePhotos.ts), with the photo pushes already made for
 * it. Reads only. For whoever can open Products.
 */
export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!canOpenPath(user.access as UserRole, "/products/marketplaces")) {
    return NextResponse.json({ error: "Your account can't open Products." }, { status: 403 });
  }
  const sku = (new URL(request.url).searchParams.get("sku") ?? "").trim();
  if (!sku) return NextResponse.json({ error: "Send a sku." }, { status: 400 });
  try {
    const [photos, log, matches] = await Promise.all([loadProductPhotos(sku), readPushLog({ sku, limit: 30 }), knownFaireMatches(sku)]);
    // Mark the Faire photos FMG put there itself, so they aren't offered twice.
    photos.faire.photos = photos.faire.photos.map((p) => (p.id && matches.get(p.id) ? { ...p, fmgUrl: matches.get(p.id) } : p));
    return NextResponse.json({
      ...photos,
      canPush: user.access === "owner" || user.access === "admin",
      logReady: log.ready,
      // Photo pushes only; text and price pushes are listed with each site's preview.
      log: log.rows.filter((r) => (r.changes as { kind?: string }[]).some((c) => c.kind === "image")),
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
