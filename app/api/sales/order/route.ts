import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { loadSalesOrder } from "@/lib/salesCube";

export const runtime = "nodejs";

/** The roles the Sales pages are shown to (components/navConfig.ts). */
const SALES_ROLES = ["owner", "admin", "user", "sales"];

/** GET /api/sales/order?id=18642 → one Fishbowl sales order with every line. Staff only. */
export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Sign in as FMG staff to see orders." }, { status: 401 });
  if (!SALES_ROLES.includes(user.access ?? "")) {
    return NextResponse.json({ error: "Sales Analysis is open to owners, admins, full-access users and sales. Ask an owner for access." }, { status: 403 });
  }

  const id = Number(new URL(request.url).searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "That isn't an order." }, { status: 400 });

  try {
    const order = await loadSalesOrder(id);
    if (!order) return NextResponse.json({ error: "That order is no longer in the sales data." }, { status: 404 });
    return NextResponse.json(order);
  } catch (e) {
    console.error("[sales/order]", e);
    return NextResponse.json({ error: "The order couldn't be loaded. Try again in a minute." }, { status: 500 });
  }
}
