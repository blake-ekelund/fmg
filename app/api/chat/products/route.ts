import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { supabaseServer as db } from "@/lib/supabaseServer";
import { canOpenPath } from "@/components/navConfig";
import type { UserRole } from "@/components/UserContext";
import { BRAND_NAMES, productName } from "@/lib/productImageNames";
import type { ChatProduct } from "@/lib/chatActions";

export async function GET(request: Request) {
  const profile = await requireInternalUser(request);
  const role = profile?.access as UserRole | null;
  if (!canOpenPath(role, "/chat") || !canOpenPath(role, "/products")) {
    return NextResponse.json({error:"Catalog access required."}, {status:403});
  }
  // Only the editorial fields used for matching and display. Exclude stock,
  // costs, pricing, retailer notes and supplier data.
  const products: ChatProduct[] = [];
  const unavailable = () => NextResponse.json({error:"Could not load the catalog."}, {status:503});
  for (let offset=0; ; offset+=100) {
    const list = await db.from("inventory_products").select("part,brand,product_name,display_name,fragrance,size")
      .order("part").range(offset,offset+99);
    if (list.error) return unavailable();
    if (!list.data.length) break;
    const copy = await db.from("media_kit_products").select("part,short_description,long_description")
      .in("part",list.data.map(p => p.part));
    if (copy.error) return unavailable();
    const descriptions = new Map(copy.data.map(p => [p.part, [p.short_description,p.long_description]
      .filter(Boolean).join(" ").replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim().slice(0,1800)]));
    for (const row of list.data) {
      products.push({
        part:row.part, brand:BRAND_NAMES[row.brand] || row.brand || "",
        name:productName(row.display_name || row.product_name,row.fragrance,row.part),
        fragrance:row.fragrance || "", size:row.size || "", description:descriptions.get(row.part) || "",
      });
    }
    if (list.data.length<100) break;
  }
  return NextResponse.json({products},{headers:{"Cache-Control":"private, no-store"}});
}
