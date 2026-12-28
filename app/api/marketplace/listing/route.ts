import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { canOpenPath } from "@/components/navConfig";
import type { UserRole } from "@/components/UserContext";
import { planListings, setListing } from "@/lib/marketplaceListing";
import { LISTING_LABEL, type ListingState } from "@/lib/marketplaceListingRules";
import type { PushSite } from "@/lib/marketplacePushRules";

export const runtime = "nodejs";
// A new listing is created, given its photos and switched on: that can take a few minutes.
export const maxDuration = 300;

/**
 * Where a product is live on MarketTime and Faire (lib/marketplaceListing.ts).
 *
 * GET  ?site=faire&skus=A,B   where each stands, and what a new listing would say (reads only)
 * POST { sku, site, live, seen, target, name?, typeId?, allowUntracked?, publishOnCreate? }
 *
 * Anyone who can open Products can look. Only owners and admins can change a listing.
 */
const canList = (access: string | null) => access === "owner" || access === "admin";
const isSite = (v: unknown): v is PushSite => v === "markettime" || v === "faire";
/** Each change is its own request; this only bounds one review. */
const MAX_SKUS = 50;
const STATES = Object.keys(LISTING_LABEL);

export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!canOpenPath(user.access as UserRole, "/products/marketplaces")) {
    return NextResponse.json({ error: "Your account can't open Products." }, { status: 403 });
  }
  const params = new URL(request.url).searchParams;
  const site = params.get("site");
  const skus = [...new Set((params.get("skus") ?? "").split(",").map((s) => s.trim()).filter(Boolean))];
  if (!isSite(site) || !skus.length) return NextResponse.json({ error: "Send a site and the part numbers." }, { status: 400 });
  if (skus.length > MAX_SKUS) return NextResponse.json({ error: `Choose up to ${MAX_SKUS} products at a time.` }, { status: 400 });
  try {
    return NextResponse.json({ rows: await planListings(site, skus), canList: canList(user.access) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}

export async function POST(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!canList(user.access)) return NextResponse.json({ error: "Only owners and admins can change marketplace listings." }, { status: 403 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.sku !== "string" || !body.sku.trim() || !isSite(body.site) || typeof body.live !== "boolean" || !STATES.includes(body.seen as ListingState)) {
    return NextResponse.json({ error: "Send a sku, a site, whether it should be live, and what the page showed." }, { status: 400 });
  }
  try {
    const result = await setListing({
      site: body.site,
      sku: body.sku.trim(),
      live: body.live,
      seen: body.seen as ListingState,
      target: typeof body.target === "string" ? body.target : null,
      allowUntracked: body.allowUntracked === true,
      publishOnCreate: body.publishOnCreate === true,
      ...(typeof body.name === "string" ? { choice: { name: body.name.slice(0, 300), typeId: typeof body.typeId === "string" ? body.typeId : null } } : {}),
      user: { id: user.id, name: user.email ?? "FMG staff" },
    });
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 409 });
  }
}
