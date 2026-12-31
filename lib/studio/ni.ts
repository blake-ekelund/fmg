import type {Block, Design} from "./design";

export const campaigns=["seasonal","bestsellers","launch","ritual","welcome","win-back","offer","letter","wholesale","reorder"] as const;
export const treatments=["standard","pair","scent","step","ingredient","signoff"] as const;
export const niSite="https://www.naturalinspirations.com";
export const niLogo=niSite+"/cdn/shop/files/NI-Full-logo-White-and-black-v1.png?v=1724169704&width=280";
export const niFont="Figtree, Helvetica, Arial, sans-serif";
export function niColors(tone:Block["tone"]){
  const dark=tone==="dark";
  return {bg:dark?"#495639":tone==="tint"?"#f7f7f7":"#ffffff",ink:dark?"#ffffff":"#212121",
    soft:dark?"#ffffff":"#515151",accent:dark?"#fff4cc":"#444444",onAccent:dark?"#212121":"#ffffff",
    small:dark?"#fff4cc":"#495639",radius:0};
}
export function isNi(d:Design) {
  return d.kind==="email" && d.brand==="NI" && d.emailEngine==="react" && !!d.niCampaign;
}
export function pairStart(blocks:Block[],i:number){
  if (blocks[i]?.treatment!=="pair") return false;
  let first=i;
  while(first>0 && blocks[first-1]?.treatment==="pair")first--;
  return (i-first)%2===0 && blocks[i+1]?.treatment==="pair";
}
export function niSku(image:string){
  return image.match(/\/media-kit\/inventory_products\/(\d{3}-\d{2}-\d{2})\//)?.[1];
}
export function niStep(blocks:Block[],index:number){
  let start=index;
  while(start>0 && blocks[start-1]?.treatment==="step")start--;
  return index-start+1;
}
export function niCopy(b:Block){return [b.text,b.kicker,b.detail,b.alt,b.label].join(" ")}
export function niWarnings(d:Design){
  if (!isNi(d))return [];
  const all=[d.headline,d.copy,...d.blocks.map(niCopy)].join(" ");
  const warnings:string[]=[];
  if(d.headline.length>50)warnings.push("Shorten the subject for smaller screens.");
  if(d.copy.length>100 || (d.headline && d.copy.toLowerCase().includes(d.headline.toLowerCase())))warnings.push("Give the preview a short, distinct detail.");
  if(/\b(?:elevate your|treat yourself|must-have|unlock|obsessed|act now|hurry|last chance|game.changer|don't miss|creme|cypr[eé]s)\b|[!—]/i.test(all))warnings.push("Check NI spelling, stock phrases and punctuation.");
  if(d.blocks.map(b=>b.text+" "+b.detail).join(" ").trim().split(/\s+/).length>220)warnings.push("Consider trimming the email to 220 words.");
  if(!d.blocks.some(b=>b.href))warnings.push("Check whether this email needs a shopping link.");
  if(d.blocks.some((b,i)=>b.treatment==="pair"&&!pairStart(d.blocks,i)&&!pairStart(d.blocks,i-1)))warnings.push("An unpaired product will display on its own.");
  return warnings;
}
// Only NI editorial drafts use this policy. Keep drafts editable even when
// something still needs attention before a human can request approval.
export function niProblem(d:Design){
  if(!isNi(d))return "";
  if(d.audience==="both")return "Separate shoppers and wholesale buyers into two NI emails.";
  if(!d.copy.trim())return "Add preview text for the inbox.";
  const all=[d.headline,d.copy,...d.alternates??[],...d.blocks.map(niCopy)].join(" ");
  if(/\b(?:heals?|healing|cures?|treatment for|treats? (?:skin|eczema|psoriasis|acne|pain)|eczema|psoriasis|arthritis|rosacea|dermatitis|inflammation|anti-inflammatory|anti-?age?ing|collagen|repairs? (?:skin|cells)|protects? (?:healthy )?cells|free radicals?|clinically proven|dermatologist[- ](?:tested|recommended|approved)|chemical-free|toxin-free|non-toxic|helps? you sleep|treats? anxiety)\b/i.test(all))return "Remove the unsupported health or treatment claim before review.";
  if(/\b(?:TBD|TODO|lorem ipsum|undefined|sassy)\b|RESEND_UNSUBSCRIBE_URL|\{\{\{/i.test(all))return "Remove placeholder text or other brand copy.";
  if(d.audience==="wholesale" && /\$|free shipping/i.test(all))return "Keep pricing behind the wholesale login and remove consumer shipping offers.";
  if(d.blocks.filter(b=>b.type==="hero").length>1)return "Use a single hero for this email.";
  for (const b of d.blocks){
    if(b.href){
      let url:URL;
      try {url=new URL(b.href,niSite)} catch {return "Check the NI link."}
      if(!["www.naturalinspirations.com","naturalinspirations.com"].includes(url.host) || url.protocol!=="https:")return "Use an NI shop or article link.";
      if(url.pathname==="/" && b.type==="button")return "Choose the relevant product or collection for this button.";
    }
    if(b.type==="spotlight" && (!b.image || !b.href))return "Give each NI product its photo and a verified shopping link.";
  }
  return "";
}
