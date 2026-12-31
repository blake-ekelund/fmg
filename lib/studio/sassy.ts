import { sassyClaimProblem } from "@/lib/sassyClaims";
import type {Design} from "./design";
import {niCopy,niSku} from "./ni";

export const sassyCampaigns=["character","quiz","drop","gifting","win-back","welcome","offer","wholesale","reorder","letter"] as const;
export const sassyTreatments=["standard","pair","chat","pick","fact"] as const;
export const sassySite="https://sassyandco.com";
export const sassyFont="Geist, Arial, sans-serif";
export const isSassy=(d:Design)=>d.kind==="email"&&d.brand==="Sassy"&&d.emailEngine==="react"&&!!d.sassyCampaign;

export function sassyProduct(part:string,channel?:string|null){
  return /^\d{3}-\d{2}-\d{2}$/.test(part) && (channel==="both"||channel==="d2c") ?
    sassySite+"/products/"+part : null;
}
export function sassyWarnings(d:Design){
  if(!isSassy(d))return [];
  const all=[d.headline,d.copy,...d.blocks.map(niCopy)].join(" ");
  const warnings:string[]=[];
  if(d.headline.length>45)warnings.push("Try a shorter, text-message subject.");
  if(/\b(?:slay|rizz|no cap|obsessed|indulge|pamper|ritual|nourish your|creme)\b|—/i.test(all) || (all.match(/!/g)?.length??0)>1)
    warnings.push("Check the Sassy+Co voice, accents and punctuation.");
  if(d.blocks.map(b=>b.text+" "+b.detail).join(" ").trim().split(/\s+/).length>160)warnings.push("Trim the story to 160 words.");
  const count=d.blocks.filter(b=>b.treatment==="chat").length;
  if(count && (count<4||count>6))warnings.push("Aim for four to six chat messages.");
  return warnings;
}
export function sassyProblem(d:Design){
  if(!isSassy(d))return "";
  if(d.audience==="both")return "Create separate Sassy+Co emails for shoppers and retailers.";
  if(!d.copy.trim())return "Add preview text explaining the product.";
  const all=[d.headline,d.copy,...d.alternates??[],...d.blocks.map(niCopy)].join(" ");
  const claim=sassyClaimProblem(all,d.blocks.map(b=>[b.image,b.href].join(" ")).join(" "));
  if(claim)return claim;
  if(/\b(?:natural inspirations|exseed|eczema|heals?|cures?|anti-aging|psoriasis|arthritis|clinically proven|chemical-free|dermatologist tested|sun protection|sunburn|TODO|TBD)\b/i.test(all))
    return "Check for unsupported claims, other brands or placeholder copy.";
  if(/\bvegan\b/i.test(all) && (/\b(?:lip butter|gift set|spf)\b/i.test(all)||d.blocks.some(b=>/^[24]/.test(niSku(b.image)??""))))
    return "Remove vegan wording from emails with lip butters or sets.";
  const heroes=d.blocks.filter(b=>b.type==="hero");
  const words=heroes[0]?.text.trim().split(/\s+/)??[];
  if(heroes.length!==1||words.length<2||words.length>7||words.some(w=>w.replace(/[^a-z]/gi,"").length>9))
    return "Use one Shout hero with 2–7 words of up to nine letters each.";
  const choices=d.blocks.filter(b=>b.treatment==="pick");
  if((d.sassyCampaign==="quiz"||choices.length) && (choices.length<3||choices.length>4||new Set(choices.map(b=>b.href)).size!==choices.length))
    return "Give the quiz three or four distinct answers and shopping links.";
  const signatures=new Set(d.blocks.map(b=>b.treatment).filter(t=>t==="pick"||t==="chat"||t==="fact"));
  if(signatures.size>1)return "Choose one signature for this email. Use chat, picks or facts.";
  for(const b of d.blocks){
    if(b.type==="spotlight" && (!b.image||!b.href))return "Add a product photo and shop link to each spotlight.";
    if(!b.href)continue;
    try {
      const url=new URL(b.href,sassySite);
      if(url.protocol!=="https:"||!["www.sassyandco.com","sassyandco.com"].includes(url.host))return "Use a Sassy+Co destination.";
      if(b.treatment==="pick" && !/^\/products\/\d{3}-\d{2}-\d{2}$/.test(url.pathname))return "Link each answer to a Sassy+Co product.";
      if(niSku(b.image) && url.pathname.startsWith("/products/") && url.pathname!=="/products/"+niSku(b.image))return "Match the Sassy+Co photo and product link.";
    }catch{return "Check the Sassy+Co link."}
  }
  return "";
}
