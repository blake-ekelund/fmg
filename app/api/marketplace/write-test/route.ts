import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { canOpenPath } from "@/components/navConfig";
import type { UserRole } from "@/components/UserContext";
import { readTestListings, setTestMarker, type TestSite } from "@/lib/marketplaceWriteTest";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * GET  /api/marketplace/write-test   the two test listings as they are on the sites now
 * POST /api/marketplace/write-test   { site: "markettime" | "faire", action: "add" | "remove" }
 *
 * The only write FMG makes to a MarketTime or Faire listing's text: a marker on
 * the end of one hidden listing's description (lib/marketplaceWriteTest.ts).
 * Anyone who can open Marketplace Listings can look; owners and admins can write.
 */
const canWrite = (access: string | null) => access === "owner" || access === "admin";

export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!canOpenPath(user.access as UserRole, "/products/marketplaces")) {
    return NextResponse.json({ error: "Your account can't open Marketplace Listings." }, { status: 403 });
  }
  return NextResponse.json({ listings: await readTestListings(), canWrite: canWrite(user.access), readAt: new Date().toISOString() });
}

export async function POST(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!canWrite(user.access)) return NextResponse.json({ error: "Only owners and admins can run the write test." }, { status: 403 });
  const body = (await request.json().catch(() => null)) as { site?: string; action?: string } | null;
  const site = body?.site;
  const action = body?.action;
  if ((site !== "markettime" && site !== "faire") || (action !== "add" && action !== "remove")) {
    return NextResponse.json({ error: "Send a site (markettime or faire) and an action (add or remove)." }, { status: 400 });
  }
  try {
    const listing = await setTestMarker(site as TestSite, action === "add");
    return NextResponse.json({ listing, readAt: new Date().toISOString() });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
