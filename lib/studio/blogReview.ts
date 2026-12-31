import { supabaseServer as db } from "@/lib/supabaseServer";
import { StudioError, type Design } from "./design";
import { shop } from "./products";
import { checkResources } from "./niReview";
import { sassyProduct } from "./sassy";

// Called on the stored version when requesting review and again at sign-off.
// The network gets only FMG media allowlisted by parseDesign or our own shop.
// Never request a URL submitted as a source or as an arbitrary external link.
export async function blogPreflight(d:Design) {
  if(!d.article)return;
  const photos=new Set([d.article.image,...d.blocks.filter(b=>b.type==="image").map(b=>b.image)].filter(Boolean));
  await checkResources(photos);
  const products=d.blocks.flatMap(b=>{
    if(!b.href)return [];
    const path=new URL(b.href,"https://example.org").pathname;
    return path.startsWith("/products/")?[{path,copy:b.text}]:[];
  });
  if(!products.length)return;
  const ni=d.brand==="NI" ? [...(await shop("NI",true)).entries()] : [];
  const parts=products.map(({path})=>{
    if(d.brand==="Sassy")return path.match(/^\/products\/(\d{3}-\d{2}-\d{2})$/)?.[1];
    const matches=ni.filter(([,v])=>v?.available===true && new URL(v.href).pathname===path);
    if(matches.length===1)return matches[0][0];
  });
  if(parts.some(p=>!p))throw new StudioError("Check the product links and availability in the brand catalog.");
  const {data}=await db.from("inventory_products").select("part,msrp,storefront_in_stock,storefront_channel")
    .eq("brand",d.brand).in("part",parts as string[]);
  for(const [i,part] of parts.entries()){
    const row=data?.find(p=>p.part===part);
    if(!row || row.storefront_in_stock===false ||
      (d.brand==="Sassy" && (!row.storefront_in_stock || !sassyProduct(row.part,row.storefront_channel))))
      throw new StudioError("Verify stock for "+part+" or remove the link.");
    const storePrice=d.brand==="NI"?ni.find(([sku])=>sku===part)?.[1]?.price:row.msrp;
    for(const m of products[i].copy.matchAll(/\$(\d+(?:\.\d+)?)/g)){
      if(Number(m[1])!==Number(row.msrp) || Number(m[1])!==Number(storePrice))
        throw new StudioError("Remove or correct the price next to the link for "+part+".");
    }
  }
}
