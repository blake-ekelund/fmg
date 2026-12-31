import {ratios} from "@/lib/images/higgsfield";
import {uuid,type Person} from "./chat";
import {productUrl,type ChatProduct} from "./chatActions";

export type Reference={path:string;url:string;label:string};
export type Source={part:string;brand:"NI"|"Sassy";name:string;size:string;current:string;refs:Reference[];guidance:string[]};
export type ProjectDraft={
  studio?:{id:string;revision:number};
  instruction:string;count:number;ratio:string;photos:string[];reviewer:string;
  title:string;prompt:string;headline:string;copy:string;review:string;
};
export type Project={id:string;revision:number;part:string;draft:ProjectDraft;updated_at:string};
export const blankDraft:ProjectDraft={instruction:"",count:1,ratio:"4:5",photos:[],reviewer:"",
  title:"",prompt:"",headline:"",copy:"",review:""};
export const limits={instruction:1200,title:120,prompt:2000,headline:180,copy:1800,review:500};
export const validDraft=(input:unknown,source:Source):input is ProjectDraft=>{
  if(!input || typeof input!=="object")return false;
  const d=input as ProjectDraft;
  return (Object.keys(limits) as (keyof typeof limits)[]).every(k=>typeof d[k]==="string" && d[k].length<=limits[k]) &&
    Number.isSafeInteger(d.count) && d.count>=1 && d.count<=10 && ratios.includes(d.ratio) &&
    (d.studio===undefined || (!!d.studio && uuid(d.studio.id) && Number.isSafeInteger(d.studio.revision) && d.studio.revision>0)) &&
    (d.reviewer==="" || uuid(d.reviewer)) && Array.isArray(d.photos) && d.photos.length<=10 &&
    new Set(d.photos).size===d.photos.length && d.photos.every(path=>source.refs.some(r=>r.path===path));
};
export function suggestedCount(input:string){
  const words=["one","two","three","four","five","six","seven","eight","nine","ten"];
  const m=input.toLowerCase().match(/\b(10|[1-9]|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:(?:lifestyle|different|new|product|ai|hero|higgsfield)\s+){0,3}(?:photos?|images?|variations?|shots?)\b/);
  return m ? Number(m[1]) || words.indexOf(m[1])+1 : 1;
}
export function suggestedReviewer(text:string,people:Person[]){
  const words=text.toLowerCase().split(/[^\p{L}'-]+/u);
  const found=people.filter(p=>words.includes(p.name.toLowerCase()));
  return found.length===1 ? found[0].id : "";
}
export function projectSearch(text:string,products:ChatProduct[]){
  const lower=text.toLowerCase();
  const sku=products.find(p=>lower.includes(p.part.toLowerCase()));
  if(sku)return sku.part;
  const scent=products.find(p=>p.fragrance.length>3 && lower.includes(p.fragrance.toLowerCase()));
  if(scent)return [scent.fragrance,...["wash","lotion","cream","soap","mist","balm","scrub"].filter(word=>lower.includes(word))].join(" ");
  return "";
}
export const projectCommand=(s:string)=>/^\s*\/project(?:\s|$)/i.test(s);
export function suggestsProject(s:string){
  return /(?:\bhiggsfield\b|\b(?:images?|photos?|pictures?)\b)/i.test(s) && /(?:\b(?:task|copy|listing|description|review|sku)\b|\/products\/)/i.test(s);
}
export const studioDesign=(d:ProjectDraft,s:Source)=>({
  kind:"image",brand:s.brand,name:d.title.trim().slice(0,120),headline:d.headline,copy:d.prompt,ratio:d.ratio,
  imageCount:d.count,
  brief:[productUrl(s.part),"Draft product copy",d.headline,d.copy,"Review",d.review].join("\n"),
  blocks:d.photos.map(path=>{const ref=s.refs.find(r=>r.path===path);
    if(!ref)throw new Error("Refresh the product references before sharing.");
    return {type:"reference",image:ref.url,alt:(s.name+" · "+ref.label).slice(0,200)};
  }),
});
export function reviewText(d:ProjectDraft,s:Source,studio?:string){
  return [
    ("Review "+s.part+" · "+s.name).slice(0,170),productUrl(s.part),
    studio?"https://app.fragrancemarketinggroup.com/studio/"+studio:"",
    d.review,"Proposed product copy",d.headline,d.copy,
    "Photography brief · "+d.count+" requested · "+d.ratio,d.title,d.prompt,
  ].filter(Boolean).join("\n").slice(0,5000);
}
