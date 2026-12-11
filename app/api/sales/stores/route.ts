import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { loadStoreFinder } from "@/lib/storeFinder";
import { hiddenAccounts, setAccountHidden } from "@/lib/storeLocator";
import { zipPoint } from "@/lib/zipPoint";

export const runtime = "nodejs";
export const maxDuration = 60;

/** The roles the Store Finder is shown to (components/navConfig.ts). */
const ROLES = ["owner", "admin", "user", "sales", "operations"];
/** The roles that may hide an account from the storefronts' Where to buy lookup. Customer care only views. */
const HIDE_ROLES = ["owner", "admin", "user", "sales"];

/**
 * GET /api/sales/stores
 * Every wholesale ship-to location with a completed order in the last two
 * years: where it is and which products it bought (no money), plus the
 * accounts hidden from shoppers. Staff only.
 */
export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Sign in as FMG staff to see stores." }, { status: 401 });
  if (!ROLES.includes(user.access ?? "")) {
    return NextResponse.json({ error: "The Store Finder is open to owners, admins, full-access users, sales and customer care. Ask an owner for access." }, { status: 403 });
  }
  // ?zip=55126 asks only where that zip is, so the page can measure miles from it.
  const zip = new URL(request.url).searchParams.get("zip");
  if (zip !== null) return NextResponse.json({ at: zipPoint(zip) });
  try {
    const [data, hidden] = await Promise.all([loadStoreFinder(), hiddenAccounts()]);
    return NextResponse.json({ ...data, hidden: [...hidden] });
  } catch (e) {
    console.error("[sales/stores]", e);
    return NextResponse.json({ error: "Stores couldn't be loaded. Try again in a minute." }, { status: 500 });
  }
}

/**
 * POST /api/sales/stores   { customerId, hidden }
 * Hide an account from the storefronts' Where to buy lookup, or show it again.
 */
export async function POST(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Sign in as FMG staff to change this." }, { status: 401 });
  if (!HIDE_ROLES.includes(user.access ?? "")) {
    return NextResponse.json({ error: "Only owners, admins, full-access users and sales can hide a store from shoppers. Ask one of them to do it." }, { status: 403 });
  }
  const body = (await request.json().catch(() => ({}))) as { customerId?: unknown; hidden?: unknown };
  const customerId = String(body.customerId ?? "").trim();
  if (!customerId || customerId.length > 40) return NextResponse.json({ error: "This store has no account number, so it can't be hidden." }, { status: 400 });
  const error = await setAccountHidden(customerId, body.hidden === true, user.id);
  return error ? NextResponse.json({ error }, { status: 500 }) : NextResponse.json({ ok: true });
}
