import {supabaseServer as db} from "@/lib/supabaseServer";
import {canOpenPath} from "@/components/navConfig";
import type {ToolContext} from "@/lib/assistant/helpTools";
import {StudioError, type Design} from "./design";
import {isNi,niCopy,niLogo,niSite,niSku,niProblem} from "./ni";
import {shop, type ProductMatch} from "./products";
import {isSassy,sassyProduct,sassySite} from "./sassy";
import {emailLogoFor} from "@/lib/email/brandLogo";

// No recipient data enters Sage. Read only approved NI work and existing
// Campaign Results aggregates, under the caller's normal page permissions.
export async function niInspiration(ctx:ToolContext,audience:Design["audience"],brand:Design["brand"]="NI"){
  const {data:cards}=await db.from("fmg_studio_cards").select("id,revision").eq("brand",brand).eq("kind","email")
    .eq("stage","approved").order("at",{ascending:false}).limit(12);
  const {data:versions}=cards?.length?await db.from("fmg_studio_versions").select("id,revision,design")
    .in("id",cards.map(v=>v.id)).eq("stage","approved").eq("design->>audience",audience)
    .order("at",{ascending:false}).limit(30):{data:[]};
  const examples=(versions??[]).filter(v=>cards?.some(c=>c.id===v.id&&c.revision===v.revision)).slice(0,3).map(v=>{
    const d=v.design as Design;
    return {id:v.id,subject:d.headline,preview:d.copy,structure:d.blocks.map(b=>b.treatment||b.type),opening:d.blocks[0]?.text.slice(0,145)};
  });
  const fallback={examples,campaigns:[],scope:"No verified campaign results available."};
  if(!canOpenPath(ctx.role,"/automations/cohorts"))return fallback;
  try{
    const {data:jobs}=await db.from("email_campaign_sends").select("id").eq("brand",brand.toLowerCase()).eq("is_test",false)
      .eq("status","completed").order("campaign_date",{ascending:false}).limit(8);
    if(!jobs?.length)return fallback;
    const response=await fetch(new URL("/api/email/campaign-results",ctx.origin),{
      headers:{Authorization:ctx.authorization},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(9000)});
    if(!response.ok)return fallback;
    type Metrics={key:string;isTest:boolean;subject:string;date:string;sent:number;clicked:number;unsubscribed:number};
    const {campaigns}=await response.json() as {campaigns:Metrics[]};
    return {examples,scope:"Recent "+brand+" sends, all audiences. Tracked recipient counts, not sales or evidence of cause.",
      campaigns:campaigns.filter(c=>!c.isTest&&c.sent>0&&jobs.some(j=>j.id===c.key)).map(c=>({
        subject:c.subject,date:c.date,sent:c.sent,clicked:c.clicked,unsubscribed:c.unsubscribed}))};
  }catch{return fallback}
}

export function niPriceIssue(copy:string,price?:string|null) {
  const amounts=Array.from(copy.matchAll(/\$\s*(\d+(?:,\d{3})*(?:\.\d+)?)/g),m=>Number(m[1].replaceAll(",","")));
  if(!amounts.length)return "";
  if(!price || amounts.some(n=>Number(price.replace(/^\$/,""))!==n))return "Remove or verify the price against this exact product.";
  return "";
}

// Same-turn feedback so Sage can repair an incorrect pair before saving.
// Review below uses fresh server data even for direct Chat proposals and human edits.
export function checkNiDraft(d:Design,items:ProductMatch[]){
  if(!isNi(d))return;
  const error=niProblem(d);
  if(error && !error.startsWith("Give each NI product"))throw new StudioError(error);
  for(const b of d.blocks){
    const part=niSku(b.image);
    const item=items.find(m=>m.part===part);
    if(!item)continue;
    if(item.storefrontStock==="unavailable")throw new StudioError(part+" is unavailable. Leave it out and flag it.");
    if(item.shop && b.href && new URL(b.href,niSite).pathname.startsWith("/products/") &&
      new URL(item.shop.href).pathname!==new URL(b.href,niSite).pathname)throw new StudioError("Match "+part+" to "+item.shop.href);
    if(niPriceIssue(niCopy(b),item.price))throw new StudioError("Omit the unverified price for "+part+".");
  }
}

type Listing={href:string;price?:string;available?:boolean};
async function productFallback(path:string,sku:string):Promise<Listing|undefined>{
  if(!/^\/products\/[a-z0-9-]+$/.test(path))return;
  const r=await fetch(niSite+path+".js",{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(4500)});
  if(!r.ok)return;
  const p=await r.json() as {handle?:string;variants?:{sku?:string;price:number;available:boolean}[]};
  const items=p.variants?.filter(v=>v.sku===sku);
  if(!items || items.length!==1 || "/products/"+p.handle!==path)return;
  return {href:niSite+path,price:(items[0].price/100).toFixed(2),available:items[0].available};
}

// Sassy's storefront is backed by FMG inventory. Its product URLs use the
// actual part number, not a Shopify handle. Re-read the published channel.
export async function sassyPreflight(d:Design){
  if(!isSassy(d))return;
  const {renderStudioEmail}=await import("./reactEmail");
  const html=await renderStudioEmail(d);
  if(Buffer.byteLength(html)>100000||!html.includes("{{unsubscribeUrl}}"))throw new StudioError("Check the Sassy+Co footer or shorten this message.");
  const checks=new Set([emailLogoFor("sassy","#fff").url]);
  const products=d.blocks.map(b=>{
    if(b.image)checks.add(b.image);
    const path=b.href?new URL(b.href,sassySite).pathname:"";
    const linkPart=path.match(/^\/products\/(\d{3}-\d{2}-\d{2})$/)?.[1];
    const part=niSku(b.image);
    if(path.startsWith("/products/")&&!linkPart)throw new StudioError("Use the exact Sassy+Co product link.");
    if(b.type==="spotlight" && (!part || (d.audience==="d2c" && linkPart!==part)))throw new StudioError("Match each spotlight to its Sassy+Co catalog photo and product.");
    return {part:part||linkPart,b};
  });
  const parts=[...new Set(products.flatMap(p=>p.part?[p.part]:[]))];
  if(parts.length){
    const {data}=await db.from("inventory_products").select("part,msrp,wholesale_price,storefront_channel,storefront_in_stock")
      .eq("brand","Sassy").in("part",parts);
    for(const {part,b} of products){
      if(!part)continue;
      const item=data?.find(v=>v.part===part);
      if(!item || !item.storefront_in_stock || (d.audience==="d2c"?!sassyProduct(part,item.storefront_channel):
         !["wholesale","both"].includes(item.storefront_channel)))throw new StudioError("Verify Sassy+Co availability for "+part+".");
      const price=d.audience==="d2c"?item.msrp:item.wholesale_price;
      if(niPriceIssue(niCopy(b),price==null?null:String(price)))throw new StudioError("Check the price for "+part+".");
    }
  }
  await checkResources(checks);
}

export async function niPreflight(d:Design){
  if(!isNi(d))return;
  const {renderStudioEmail}=await import("./reactEmail");
  const html=await renderStudioEmail(d);
  if(Buffer.byteLength(html)>100000 || !html.includes("{{unsubscribeUrl}}"))throw new StudioError("Check the NI footer or shorten this message.");
  const parts=[...new Set(d.blocks.map(b=>niSku(b.image)).filter((v):v is string=>!!v))];
  const retail=d.audience==="d2c";
  const {data:inventory}=parts.length ? await db.from("inventory_products").select("part,msrp,storefront_in_stock").eq("brand","NI").in("part",parts):{data:[]};
  const listings=retail && parts.length?await shop("NI",true):new Map<string,Listing|null>();
  const checks=new Set<string>([niLogo]);
  if(d.niCampaign!=="offer" && /\$/.test(d.headline+d.copy))throw new StudioError("Keep product prices next to the matching product.");
  for(const b of d.blocks){
    if(b.image)checks.add(b.image);
    const sku=niSku(b.image);
    const path=b.href?new URL(b.href,niSite).pathname:"";
    if(!sku){
      if(b.type==="spotlight")throw new StudioError("Choose the FMG catalog photo for "+b.text+" so its SKU can be checked.");
      if(d.niCampaign!=="offer" && /\$/.test(niCopy(b)))throw new StudioError("Keep prices on product blocks for verification.");
    }else{
      const row=inventory?.find(item=>item.part===sku);
      if(!row || row.storefront_in_stock===false)throw new StudioError("Check NI availability for "+sku+".");
      if(retail){
        let listing:Listing|null|undefined=listings.get(sku);
        if(listing===undefined && path)listing=await productFallback(path,sku).catch(()=>undefined);
        if(!listing || listing.available!==true)throw new StudioError("Could not verify stock for "+sku+" on the NI store. Check the product and try again.");
        if((path.startsWith("/products/") || b.type==="spotlight") && new URL(listing.href).pathname!==path)
          throw new StudioError("The link for "+sku+" should be "+listing.href);
        const price=Number(row.msrp)===Number(listing.price)?listing.price:null;
        if(niPriceIssue(niCopy(b),price))throw new StudioError("Remove or correct the price for "+sku+".");
        if(path===new URL(listing.href).pathname)continue;
      }
    }
    if(path)checks.add(niSite+path);
  }
  await checkResources(checks);
}

export async function checkResources(checks:Set<string>){
  // Only fixed shop URLs and previously allowlisted FMG photo URLs, no redirects off site.
  const urls=[...checks];
  for(let i=0;i<urls.length;i+=5)await Promise.all(urls.slice(i,i+5).map(async url=>{
    const image=url===niLogo || !url.startsWith(niSite+"/");
    const result=await fetch(url,{method:"HEAD",redirect:"manual",signal:AbortSignal.timeout(5500),cache:"no-store"}).catch(()=>null);
    if(!result?.ok || (image && !/^image\/(png|jpe?g|gif|webp)/i.test(result.headers.get("content-type")??"")))
      throw new StudioError("Could not verify "+(image?"the photo ":"the link ")+new URL(url).pathname+". Check it and retry.");
  }));
}
