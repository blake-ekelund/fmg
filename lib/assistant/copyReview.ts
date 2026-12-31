import { sassyClaimProblem } from "@/lib/sassyClaims";
import type { CopyAudience, CopyBrand } from "./productCopySkills";

export const channels = {
  shopper: "Storefront", wholesale: "Wholesale website", faire: "Faire", markettime: "MarketTime",
  catalog: "Catalog or line sheet", shelf: "Shelf card", staff: "Staff talking points",
  search: "Search results", photos: "Photo descriptions",
};
export type Channel = keyof typeof channels;
export const fieldLabels = {
  shortDescription: "Short description", longDescription: "Long description",
  benefits: "Benefits", howToUse: "How to use", ingredients: "Ingredients",
  headline: "Headline", description: "Description", reasons: "Why stock it", placement: "Where to display it",
  contents: "What’s included", details: "Product details", title: "Title", text: "Copy",
};
export type Fields = Partial<Record<keyof typeof fieldLabels,string>>;
export const fieldsFor: Record<Channel,(keyof Fields)[]> = {
  shopper: ["shortDescription","longDescription","benefits","howToUse","ingredients"],
  wholesale:["headline","description","reasons","placement","contents","details"],
  catalog:["headline","description","details","contents"], shelf:["text"], staff:["text"],
  search:["title","description"], photos:["text"], faire:["title","description"], markettime:["title","description"],
};
export function audienceFor(channel:Channel):CopyAudience {
  return ["shopper","photos","search"].includes(channel) ? "shopper" : "wholesale";
}
export type Facts = {
  part:string; brand:CopyBrand; display_name:string|null; product_name:string|null; product_form:string|null;
  fragrance:string|null; size:string|null; infused_with:string|null; collection:string|null;
  msrp:number|null; case_pack:number|null; moq:number|null; barcode:string|null;
  storefront_channel:string|null; storefront_in_stock:boolean|null;
  notes:Record<string,string>; copy:Fields;
};
export type Draft = {
  id:string; group_id:string; part:string; channel:Channel; revision:number;
  proposed:Fields; original:Fields; approved_at:string|null; evidence:string|null;
};
export const own = (obj:object,k:string)=>Object.prototype.hasOwnProperty.call(obj,k);
export const plain = (v?:string|null) => (v??"").replace(/<\/?(?:p|br|li|ul|ol)\b[^>]*>/gi,"\n")
  .replace(/<[^>]*>/g,"").replace(/&nbsp;/gi," ").replace(/&amp;/gi,"&").replace(/\n{2,}/g,"\n").trim();
export function parseFields(channel: Channel, raw:unknown):Fields|null {
  if(!own(channels,channel) || !raw || typeof raw!=="object" || Array.isArray(raw))return null;
  const entries=Object.entries(raw);
  if(!entries.length || entries.some(([k,v])=>!fieldsFor[channel].includes(k as keyof Fields) ||
    typeof v!=="string" || !v.trim() || v.length>12000 || /[<>\0]/.test(v)))return null;
  return Object.fromEntries(entries.map(([k,v])=>[k,v.trim()]));
}

const seedOils=[/punica|pomegranate/i,/vaccinium|cranberry/i,/nigella|black cumin/i,/daucus|carrot/i,/vitis|grape ?seed/i];
const ingredients = [
  [/\bshea\b/i,/shea|butyrospermum/i],[/\bcoconut oil\b/i,/coconut|cocos nucifera/i],
  [/\bvitamin e\b/i,/tocopher|vitamin e/i],[/\bbeeswax\b/i,/beeswax|cera alba/i],
  [/\bsunflower oil\b/i,/sunflower|helianthus/i],[/\bjojoba\b/i,/jojoba|simmondsia/i],
  [/\baloe\b/i,/aloe/i],[/\bhyaluronic acid\b/i,/hyaluron/i],[/\bcocoa butter\b/i,/cocoa|theobroma/i],
];
// Hard contradictions must be corrected. Evidence is supplied by a human
// in the review screen and never accepted from a tool or a Brain guide.
export function checkCopy(f:Facts, channel:Channel, fields:Fields) {
  const errors=new Set<string>(), checks=new Set<string>();
  const copy=Object.values(fields).join("\n");
  const form=[f.display_name,f.product_form].join(" ");
  const formula=plain(f.copy.ingredients);
  const kit=/gift set|prepack|assortment|bundle|grwm|\bkit\b/i.test(form);
  const claim=f.brand==="Sassy"?sassyClaimProblem(copy,f.part):"";
  if(claim)errors.add(claim);
  const spf=/lip butter|\bspf\b/i.test(form) || (kit && f.brand==="Sassy");
  if(kit || fields.contents)checks.add("Verify every item, quantity, flavor and any extras against the approved set list.");
  if(!formula && !/display|tester stand|signage|rack|empty box|gift card/i.test(form))
    checks.add("No ingredient list is on file. Verify the formula or explain why it does not apply.");
  if(spf || /\b(spf|uv[ab]?|sunscreen|sun protection)\b/i.test(copy))
    checks.add("Check the approved SPF name, active ingredients, warnings and directions against the label.");
  if(/\b(97\s*%|sun protection|broad spectrum|sunscreen|uv[ab]?)\b|(?:protect|shield|block)\w*[^.\n]{0,50}\b(?:rays|sun)\b/i.test(copy))
    errors.add("Remove sun protection claims. Keep only the approved product name.");
  if(/\bspf\s*\d+/i.test(copy) && (!spf || /\bspf\s*(?!30\b)\d+/i.test(copy)))errors.add("Check the SPF number and product.");
  if(/\b(?:eczema|psoriasis|rosacea|dermatitis|heal\w*|repair\w*|cures?|treats?|infection|anti[- ]?(?:inflammatory|bacterial|fungal)|cell renewal|relieves? itching|reduces? wrinkles|improves? elasticity|strengthens? (?:the )?skin barrier)\b/i.test(copy))
    errors.add("Remove medical or skin treatment claims from the proposed copy.");
  if(/\bvegan\b/i.test(copy) && (/\b(beeswax|cera alba|honey|lanolin|carmine)\b/i.test(formula) || (spf && f.brand==="Sassy")))
    errors.add(claim.includes("vegan")?claim:"Remove the vegan claim. Check the formula and every component.");
  if(/\bexseed/i.test(copy) && (f.brand!=="NI" || !seedOils.every(re=>re.test(formula))))
    errors.add("ExSeed® needs all five seed oils in the NI ingredient record.");
  for(const [mention,listed] of ingredients){
    const named=mention.exec(copy);
    if(named && formula && !listed.test(formula))checks.add("Verify "+named[0]+" against the label. It is missing from the current ingredient list.");
  }
  if(fields.ingredients || fields.howToUse || /\b(warning|external use|avoid contact|keep out of reach|caution)\b/i.test(
    (Object.keys(fields) as (keyof Fields)[]).map(k=>f.copy[k]).join(" ")))
    checks.add("Compare ingredients, directions and all warnings with the approved label. Preserve exact safety wording.");
  if((f.brand==="NI" && /\b(antioxidants?|all[- ]natural|women[- ]owned|free from|no added fragrance)\b/i.test(copy)) ||
    /\b(vegan|award[- ]winning|best[- ]?sell\w*|top[- ]?sell\w*|#1|hypoallergenic|sensitive skin|cruelty[- ]free|clinically|dermatologist|proven|made in|customer favou?rite|free of|petrochemical[- ]free|sell[- ]?through)\b|#1|\d\s*%/i.test(copy))
    checks.add("Give the source for claims, certifications or sales results. Include the audience and dates for sales claims.");
  if(/\b(?:wholesale (?:price|cost)|trade price|margin|markup|net \d+|protected territory)\b/i.test(copy))
    errors.add("Keep private pricing and terms out of shared copy.");
  if(/\b(?:case packs?|packs? of|per case|cases? of|order minimum|minimum order|reorder|ships? in|in stock|free shipping)\b/i.test(copy) || /[$€£]/.test(copy))
    checks.add("Confirm current price, pack size, availability and order terms for this item.");
  if(/\b(?:usd|dollars?|eur|gbp)\b|[£€]/i.test(copy))errors.add("Use only the verified dollar amount from this product’s FMG record.");
  if(/\b(?:percentage|sell[- ]?through|reorder rate|revenue|units sold|sells? out|flies off|customers love|retailers love|exclusive|guaranteed)\b/i.test(copy))
    checks.add("Provide sales data or the approved terms for this statement.");
  for(const m of copy.matchAll(/(under |below )?\$\s*(\d+(?:\.\d+)?)/gi)){
    if(!f.msrp || (m[1] ? Number(f.msrp)>=Number(m[2]) : Number(f.msrp)!==Number(m[2])))
      errors.add("This price conflicts with FMG’s retail price. Check the amount or omit it.");
  }
  for(const m of copy.matchAll(/\b(?:case packs?|cases?)(?: of|:)?\s*(\d+)(?:\s*(?:or|\/|and)\s*(\d+))?|\b(\d+)\s*(?:per case|\/case)\b/gi)){
    if([m[1],m[2],m[3]].some(v=>v && Number(v)!==Number(f.case_pack)))
      errors.add("Use the verified case pack for this product or omit the quantity.");
  }
  const size=f.size?.match(/(\d*\.?\d+)\s*(?:fl\.?\s*)?oz/i);
  for(const m of copy.matchAll(/(\d*\.?\d+)\s*(?:fl\.?\s*)?oz\b/gi)){
    if(!kit && size && Number(size[1])!==Number(m[1]))errors.add("The size differs from the FMG record.");
    if(!size)checks.add("Verify the size against the package.");
  }
  if(f.brand==="Sassy" ? /\bnatural inspirations\b/i.test(copy) : /\bsassy\s*(?:\+|and)\s*co\b/i.test(copy))errors.add("Remove the other brand’s name.");
  if(f.brand==="Sassy" && /infused with/i.test(copy) && (!f.infused_with || !copy.toLowerCase().includes(f.infused_with.toLowerCase())))
    errors.add("Use the exact printed tagline or leave it out.");
  if(channel==="shelf" && (copy.split(/\s+/).length>15 || /[$£€]/.test(copy)))errors.add("Keep a shelf card to 15 words or fewer with no price.");
  if((fields.title?.length??0)>60)errors.add("Shorten the title to 60 characters.");
  if(channel==="search" && (!fields.title || !fields.description || fields.description.length<110 || fields.description.length>155))
    errors.add("Include a title and a search description of 110 to 155 characters.");
  if((channel==="faire" || channel==="markettime") && (!fields.description || fields.description.length>(channel==="faire"?3000:1000)))
    errors.add("Include a description within the marketplace length limit.");
  if(channel==="photos")checks.add("Compare each photo description with the actual image.");
  return {errors:[...errors],checks:[...checks]};
}
