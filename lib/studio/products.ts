import { supabaseServer as db } from "@/lib/supabaseServer";
import { findProductPhotos, type PriceAudience } from "@/lib/email/productPhotos";
import { StudioError, type Brand, type Design } from "./design";
import {sassyProduct} from "./sassy";

const storefront = { NI: "https://www.naturalinspirations.com", Sassy: "https://www.sassyandco.com" };

type Listing = {handle?: string; title?: string; variants?: {sku?: string; price?:string;available?:boolean}[]};

export function shopperPrice(catalog:string|null, storefront?:string) {
  if (!catalog || !storefront || !/^\d+(?:\.\d{1,2})?$/.test(storefront)) return {price:catalog};
  if (Number(storefront) === Number(catalog.replace(/^\$/,""))) return {price:catalog};
  return {price:null,priceWarning:"The shop price differs from FMG. Omit prices and flag this for review."};
}

// The public shop may be offline or use a different catalog. Fail closed on
// missing/ambiguous matches. Never construct a handle from the product name.
export function productLinks(brand:Brand, listings:Listing[]) {
  const links = new Map<string, {href:string; title:string; price?:string;available?:boolean} | null>();
  for (const item of listings) {
    if (!item?.handle || !/^[a-z0-9-]+$/.test(item.handle) || !Array.isArray(item.variants)) continue;
    const href = storefront[brand]+"/products/"+item.handle;
    for (const variant of item.variants) {
      const sku = typeof variant?.sku === "string" ? variant.sku.trim() : "";
      if (!sku) continue;
      if (links.has(sku)) links.set(sku,null);
      else links.set(sku,{href,title: String(item.title || "").slice(0,160),price:variant.price,available:variant.available});
    }
  }
  return links;
}

export async function shop(brand:Brand,fresh=false) {
  const listings:Listing[] = [];
  for (let page=1;page<=3;page++) {
    try {
      const response = await fetch(storefront[brand]+"/products.json?limit=250&page="+page,
        {signal:AbortSignal.timeout(4500),...(fresh?{cache:"no-store" as const}:{next:{revalidate:1800}})});
      if (!response.ok) break;
      const {products} = await response.json();
      if (!Array.isArray(products)) break;
      listings.push(...products);
      if (products.length < 250) break;
    } catch { break; }
  }
  return productLinks(brand,listings);
}

export function isProductContextPhoto(img:{title?:string|null;alt_text?:string|null}) {
  // "Applying crème to the back of one hand" is an application photo.
  // Look for back-of-package language, never the word "back" in isolation.
  const words = [img.title,img.alt_text].filter(Boolean).join(" ");
  return !/\b(?:back[- ](?:label|panel|view|packaging)|rear[- ](?:label|panel|view)|ingredients?|infographic|back of (?:[^.,]{0,85} )?(?:bottle|tube|box|pouch|packaging|carton|container|jar|product))\b/i.test(words);
}

export async function studioProducts(names:string[], brand:Brand, audience:PriceAudience) {
  const [photos, links] = await Promise.all([
    findProductPhotos(names.map(n=>n.replace(/\bcream\b/gi,"creme")), brand === "NI" ? "ni" : "sassy", audience, 5),
    audience === "d2c" && brand==="NI" ? shop(brand) : Promise.resolve(productLinks(brand,[])),
  ]);
  const found = await Promise.all(photos.found.map(async item=>{
    const {data:inventory}=await db.from("inventory_products").select("storefront_in_stock,display_name,infused_with,storefront_channel").eq("brand",brand).eq("part",item.part).maybeSingle();
    const prefix = "media-kit:inventory_products/"+item.part+"/";
    const {data} = await db.from("email_asset_meta").select("path,title,alt_text").like("path",prefix+"%").limit(30);
    const images = (data ?? []) as {path:string; title:string; alt_text:string}[];
    const additional = images.filter(img=>img.path.startsWith(prefix+"other/") && isProductContextPhoto(img)).slice(0,3)
      .map(img=>({url:db.storage.from("media-kit").getPublicUrl(img.path.slice(10)).data.publicUrl,
        alt:img.alt_text?.slice(0,200),title:img.title?.slice(0,120)}));
    const sassyHref=brand==="Sassy" && audience==="d2c" && sassyProduct(item.part,inventory?.storefront_channel);
    const listing=sassyHref ? {href:sassyHref,title:String(inventory?.display_name??""),available:inventory?.storefront_in_stock,price:undefined}:links.get(item.part);
    const price=audience==="d2c" && brand==="NI" && !listing?.price ?
      {price:null,priceWarning:"Shop price unverified. Leave out prices."}:shopperPrice(item.price,listing?.price);
    return {...item,...price,...(brand==="Sassy" && {infusedWith:inventory?.infused_with}),...(brand==="NI" && audience==="wholesale" && {price:null,retailPrice:null}),
      storefrontStock:inventory?.storefront_in_stock===false || listing?.available===false ? "unavailable":
        inventory?.storefront_in_stock===true && listing?.available===true?"available":"unconfirmed",
      frontAlt: images.find(img=>item.url.endsWith(img.path.slice(10)))?.alt_text?.slice(0,200),
      additional, shop:listing ? {href:listing.href,title:listing.title} : null};
  }));
  return {found,missing:photos.missing};
}

export type ProductMatch = Awaited<ReturnType<typeof studioProducts>>["found"][number];

// Reject the common failure modes before a new product draft is committed.
// A validation error goes back to Sage in the same turn for correction.
export function checkProductEmail(d:Design, matches:Pick<ProductMatch,"url"|"shop"|"additional">[]) {
  if (d.kind !== "email" || !matches.length) return;
  const front = d.blocks.filter(b=>matches.some(m=>m.url === b.image));
  if (!front.length) throw new StudioError("Show the product itself. Use the catalog front photo from products.url in a spotlight.");
  if (!d.headline.trim() || !d.copy.trim()) throw new StudioError("Write a subject and complementary preview line before saving.");
  for (const b of d.blocks) {
    if (b.image && !b.alt.trim()) throw new StudioError("Describe each photo in alt text.");
    if (b.type === "text" && b.text.split(/\s+/).length > 65)
      throw new StudioError("Shorten the paragraph to one or two sentences. Use a hero and spotlight for visual hierarchy.");
    const item = matches.find(m=>m.url===b.image || m.additional.some(a=>a.url===b.image));
    if (item && !front.some(f=>f.image===item.url))
      throw new StudioError("The lifestyle photo and front photo are for different products. Choose the same part number.");
    if (!b.href) continue;
    const url = new URL(b.href,"https://example.org");
    if (url.pathname==="/" && (b.type==="button" || b.label || item))
      throw new StudioError("Use the product destination instead of the homepage. If unknown, leave href empty and flag it for review.");
    const product = item ?? (matches.length===1 ? matches[0] : null);
    if (product?.shop && url.pathname.startsWith("/products/") && url.pathname !== new URL(product.shop.href).pathname)
      throw new StudioError("That product link does not match the photo SKU. Use "+product.shop.href);
  }
}
