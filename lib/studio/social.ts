import { sassyClaimProblem } from "@/lib/sassyClaims";
import type { Design, Block } from "./design";
import { countHashtags } from "@/lib/social/types";

export const photoOrigins=["original","ai","unknown"] as const;

export function photoSource(b:Pick<Block,"image"|"origin">) {
  return /\/higgsfield\//i.test(b.image)?"ai":b.origin??"unknown";
}
export function socialPhotos(d:Design) {
  return d.blocks.filter(b=>b.image && ["photo","product","cover"].includes(b.layout));
}
export function disclosure(d:Design) {
  const sources=socialPhotos(d).map(photoSource);
  if(sources.includes("ai"))return "AI disclosure required on both platforms";
  if(sources.includes("unknown"))return "Confirm how every photo was made";
  return sources.length?"Original photography":"Designed slides";
}
export function socialHandoff(d:Design) {
  if(d.kind!=="social" || !d.socialMode)return "";
  if(d.socialMode==="reel")return "This is a reel storyboard. Finish the video and upload it in Social Media. Check AI disclosure on both channels.";
  if(socialPhotos(d).some(b=>photoSource(b)!=="original"))
    return "AI disclosure is required. Download the slides and publish manually with the AI label on both platforms.";
  return "";
}
export function fbLinks(d:Design){
  return (d.facebook??"").match(/https?:\/\/[^\s<>"']+/gi)?.map(s=>s.replace(/[).!,;]+$/,""))??[];
}
export function socialProblem(d:Design) {
  if(d.kind!=="social" || !d.socialMode)return "";
  if(!d.copy.trim() || !d.facebook?.trim())return "Write both Instagram and Facebook captions.";
  if(d.copy.trim()===d.facebook.trim())return "Give Facebook its own caption.";
  if(/https?:\/\/|www\./i.test(d.copy))return "Move the link from Instagram to the Facebook caption.";
  if(countHashtags(d.copy)>5)return "Use at most five Instagram hashtags.";
  const urls=fbLinks(d);
  if(urls.length>1)return "Use one Facebook link at most.";
  for(const url of urls){
    try{
      const u=new URL(url);
      if(u.protocol!=="https:" || u.username || u.password || u.port ||
        u.hostname.replace(/^www\./,"")!==(d.brand==="NI"?"naturalinspirations.com":"sassyandco.com"))throw new Error();
    }catch{return "Use an HTTPS link to the matching brand on Facebook.";}
  }
  const all=[d.copy,d.facebook,...d.blocks.flatMap(b=>[b.kicker,b.text,b.detail,b.label,b.alt])].join(" ");
  if(d.brand==="Sassy"){
    const problem=sassyClaimProblem(all,d.blocks.map(b=>[b.image,b.href].join(" ")).join(" "));
    if(problem)return problem;
  }
  if(/\b(?:heal[s]?|cures?|treats eczema|eczema|psoriasis|anti[- ]?aging|clinically proven|chemical-free|dermatologist tested|free radicals?|protects healthy cells|repairs skin|reduces anxiety|promotes sleep)\b/i.test(all))
    return "Remove medical or unsupported benefit claims before review.";
  if(d.brand==="Sassy" && /\bvegan\b/i.test(all) && /\b(?:lip butter|gift set)s?\b/i.test(all))
    return "Check the vegan claim. Sassy+Co lip butter contains beeswax.";
  if(d.socialMode==="reel" && d.blocks.length>4)return "Keep a reel storyboard to four shots or fewer.";
  for(const photo of socialPhotos(d)){
    if(!photo.alt.trim())return "Describe each photo for the reviewer.";
    if(photoSource(photo)==="unknown")return "Confirm each photo’s origin. Choose AI if unsure.";
  }
  return "";
}
export function socialTips(d:Design){
  const tips:string[]=[];
  if(d.kind!=="social" || !d.socialMode)return tips;
  const ni=d.brand==="NI";
  if(d.copy.split("\n")[0].length>=125)tips.push("Shorten the first Instagram line to under 125 characters.");
  if(d.copy.length>(ni?600:300))tips.push("Try a shorter Instagram caption.");
  if(countHashtags(d.copy)<3)tips.push("Try three to five specific Instagram hashtags.");
  if(countHashtags(d.facebook??"")>(ni?1:0))tips.push("Trim the Facebook hashtags.");
  if(/—|tag a friend|comment yes|double tap/i.test(d.copy+" "+d.facebook))tips.push("Cut em dashes and engagement bait.");
  if(!ni)tips.push("Verify the Sassy+Co destinations on both platforms before publishing.");
  if(socialPhotos(d).length)tips.push("Compare labels with the original photo at full size. Check spelling, crop and photo origin.");
  return tips;
}
