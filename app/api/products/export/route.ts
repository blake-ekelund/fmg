import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { canOpenPath } from "@/components/navConfig";
import type { UserRole } from "@/components/UserContext";
import { buildProductSheet, productRows, type SheetWanted } from "@/lib/imports/productSheet";

export const runtime = "nodejs";

/**
 * Every detail of these products as an Excel file, shop text included.
 *  GET  ?parts=A,B  or  ?prefixes=100-00,102-00     (Sage's download button)
 *  POST { parts: [...] }                            (a selection on Products)
 * Anyone who can open Products can download what it shows.
 */
async function send(request: Request, want: SheetWanted) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!canOpenPath(user.access as UserRole, "/products")) return NextResponse.json({ error: "Your account can't open Products." }, { status: 403 });
  if (!want.parts?.length && !want.prefixes?.length) return NextResponse.json({ error: "Choose the products to download." }, { status: 400 });
  try {
    const rows = await productRows(want);
    if (!rows.length) return NextResponse.json({ error: "No products match that." }, { status: 404 });
    return new Response(new Uint8Array(await buildProductSheet(rows)), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="product-details.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    console.error("[products/export]", e);
    return NextResponse.json({ error: "The file couldn't be made. Please try again." }, { status: 500 });
  }
}

const list = (v: string | null) => (v ?? "").split(",").map((s) => s.trim()).filter(Boolean);

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  return send(request, { parts: list(q.get("parts")), prefixes: list(q.get("prefixes")) });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { parts?: unknown } | null;
  return send(request, { parts: (Array.isArray(body?.parts) ? body.parts : []).filter((p): p is string => typeof p === "string").slice(0, 5000) });
}
