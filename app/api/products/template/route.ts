import { NextResponse } from "next/server";
import { requireCatalogEditor } from "@/lib/email/server-auth";
import { loadProducts } from "@/lib/imports/newProducts";
import { buildProductTemplate } from "@/lib/imports/productTemplate";

export const runtime = "nodejs";

/** GET /api/products/template — the Excel file to fill in and attach to Sage to add products. */
export async function GET(request: Request) {
  const { denied } = await requireCatalogEditor(request);
  if (denied) return denied;
  try {
    const body = await buildProductTemplate(await loadProducts());
    return new Response(new Uint8Array(body), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="new-products-template.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    console.error("[products/template]", e);
    return NextResponse.json({ error: "The template couldn't be made. Please try again." }, { status: 500 });
  }
}
