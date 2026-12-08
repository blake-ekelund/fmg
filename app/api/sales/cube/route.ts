import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { loadSalesCube } from "@/lib/salesCube";

export const runtime = "nodejs";

/** The roles the Sales pages are shown to (components/navConfig.ts). */
const SALES_ROLES = ["owner", "admin", "user", "sales"];
export const maxDuration = 60;

const MONTH = /^\d{4}-(0[1-9]|1[0-2])-01$/;

/**
 * GET /api/sales/cube?from=2025-12-01&until=2026-12-01
 * Every completed sales line from `from` up to (not including) `until`, both
 * first-of-month dates, at most 13 months apart. Staff only.
 */
export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Sign in as FMG staff to see sales." }, { status: 401 });
  if (!SALES_ROLES.includes(user.access ?? "")) {
    return NextResponse.json({ error: "Sales Analysis is open to owners, admins, full-access users and sales. Ask an owner for access." }, { status: 403 });
  }

  const url = new URL(request.url);
  const from = url.searchParams.get("from") ?? "";
  const until = url.searchParams.get("until") ?? "";
  if (!MONTH.test(from) || !MONTH.test(until) || from >= until) {
    return NextResponse.json({ error: "Pick a start month before the end month." }, { status: 400 });
  }
  const span = (Number(until.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(until.slice(5, 7)) - Number(from.slice(5, 7));
  if (span > 13) return NextResponse.json({ error: "Ask for 13 months or fewer at a time." }, { status: 400 });

  try {
    return NextResponse.json(await loadSalesCube(from, until));
  } catch (e) {
    console.error("[sales/cube]", e);
    return NextResponse.json({ error: "Sales couldn't be loaded. Try again in a minute." }, { status: 500 });
  }
}
