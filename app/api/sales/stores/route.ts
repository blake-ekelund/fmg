import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { loadStoreFinder } from "@/lib/storeFinder";

export const runtime = "nodejs";
export const maxDuration = 60;

/** The roles the Store Finder is shown to (components/navConfig.ts). */
const ROLES = ["owner", "admin", "user", "sales", "operations"];

/**
 * GET /api/sales/stores
 * Every wholesale ship-to location with a completed order in the last two
 * years: where it is and which products it bought (no money). Staff only.
 */
export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Sign in as FMG staff to see stores." }, { status: 401 });
  if (!ROLES.includes(user.access ?? "")) {
    return NextResponse.json({ error: "The Store Finder is open to owners, admins, full-access users, sales and customer care. Ask an owner for access." }, { status: 403 });
  }
  try {
    return NextResponse.json(await loadStoreFinder());
  } catch (e) {
    console.error("[sales/stores]", e);
    return NextResponse.json({ error: "Stores couldn't be loaded. Try again in a minute." }, { status: 500 });
  }
}
