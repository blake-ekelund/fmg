import type { LoadedGuide } from "@/lib/assistant/brain";
import type { ToolAction } from "@/lib/assistant/helpTools";
import { work, type AppView, type WorkEvent, type WorkStep } from "@/lib/assistant/work";
import { countHashtags } from "@/lib/social/types";
import type { PhotoPlan } from "@/lib/assistant/work";
import { parseDesign, publicStudioPhoto, reviewProblem, type Brand, type Design } from "./design";
import { disclosure, socialPhotos, socialTips } from "./social";

export const socialWorkflow=`WATCH SAGE WORK — social drafting
On a request to create or revise, work now. Never ask to get started, to approve a plan, or for optional preferences. Don't treat questions, reviews or requests for ideas as permission to save.
Use the user's brand (NI = Natural Inspirations, Sassy = Sassy+Co), D2C unless specified, a feed post for Instagram and Facebook unless specified. Reuse the brief across replies. If the user left the topic open choose a fitting verified product or a useful brand story. State important defaults briefly.
Use Studio products and find_images for matching real FMG photos. Choose a verified match yourself for this draft. Never guess a SKU, provenance or required offer. When a new scene is requested or needed and a real product reference exists, use prepare_higgsfield alone after the lookup. It prepares one image for the user's review, never spends credits. If a photo is optional and unavailable use a designed text slide. If a required fact, brand, reference or decision is missing after lookup, use ask_for_input alone, with one specific question. On their answer resume the unfinished work. Paid images require a human click and stay in AI Images until deliberately moved.
Apply the matching master brand guide together with the Artwork skill for styling and image choice. Include artworkRule and artworkEdit for a verifiable example tied to a visible element. If a required Sassy item may have a legacy logo and current packaging cannot be verified, stop and ask which packaging ships. Never claim to have inspected lettering from metadata. The Social skill controls captions and channel limits. Use the overlap of both skills for reel timing.
Use the matching Brain Social skill. Include socialRule and socialEdit on the studio call for a visible example of how the draft reflects it. These fields are public. Do not include hidden reasoning, private notes or raw tool data. Write kind, brand, name, socialMode, audience, copy, facebook before blocks. For an existing draft, read first and revise the latest version in place, preserving untouched content. Correct fixable validation issues yourself. On conflict stop and ask. A pending private proposal is not saved. For changes to it prepare one replacement proposal, preserving everything else. Never re-create a successful draft or automatically approve, generate paid media, schedule or publish.`;

type Data=Record<string,unknown>;
export const photoPlanTool={
  name:"prepare_higgsfield",
  description:"Pause to review a proposed product photo. Use 1–3 exact URLs returned by Products or Image Library in this turn. Title, scene direction and crop only. Does not generate.",
  input_schema:{type:"object" as const,required:["title","prompt","ratio","refs"],properties:{
    title:{type:"string"},prompt:{type:"string"},ratio:{type:"string",enum:["4:5","9:16"]},
    refs:{type:"array",items:{type:"string"},minItems:1,maxItems:3}
  }}
};
const row=(v:unknown):Data=>v && typeof v==="object"&&!Array.isArray(v)?v as Data:{};
const list=(v:unknown)=>Array.isArray(v)?v.map(row):[];
const short=(v:unknown,n=100)=>typeof v==="string"?v.replace(/\s+/g," ").trim().slice(0,n):"";
const step=(key:string,label:string,detail="",status:WorkStep["status"]="done",rule?:string,view?:AppView)=>
  work({kind:"step",step:{key,label,detail,status,...(rule?{rule}:{}),...(view?{view}:{})}});
const reading=(g:LoadedGuide,focus?:string):AppView=>({app:"Brain",id:g.id,title:g.title,text:g.text,focus});
const isBrand=(s:unknown):s is Brand=>s==="NI" || s==="Sassy";
const compact=(s:string)=>s.replace(/\s+/g," ").trim();
const title=(s:Data)=>short(s.title||s.altText||s.name,70);
const first=(s:string)=>s.split("\n")[0].trim();
const matches=(n:number)=>n+" "+(n===1?"match":"matches");

// One instance per turn. Keep lookup results, private briefs and raw errors
// server-side. A loaded guide, a cited rule and an automatic check are distinct.
export class SocialWork {
  private guides=new Map<string,LoadedGuide>();
  private sources=new Map<string,string>();
  private versions=new Map<string,Design>();
  private last?:Design;
  private brand?:Brand;
  private serial=0;
  private attempt=0;
  private saved=false;
  private pending?:string;
  private failed=false;
  private shown="";
  private seenRule="";
  private brief="";
  observe=(g:LoadedGuide)=>{if(/^(ni|sassy)(-(social|artwork))?$/.test(g.id))this.guides.set(g.id,g)};

  start(){return work({kind:"start",title:"Social post"})}
  isSocialSave(input:Data){
    const kind=row(input.design).kind;
    return input.action==="create"?kind==="social":
      input.action==="revise" && this.versions.has(String(input.id)) && (kind===undefined || kind==="social");
  }
  private *skill(brand:Brand):Generator<WorkEvent>{
    if(this.brand===brand)return;
    this.brand=brand;
    for(const kind of ["brand","social","artwork"]){
      const guide=this.guides.get(brand.toLowerCase()+(kind==="brand"?"":"-"+kind));
      if(!guide)continue;
      const fallback=guide.source==="fallback";
      yield step(kind==="social"?"skill":kind,guide.title,fallback?"Brain unavailable. Using the built-in guide.":
        guide.source==="approved"?"Loaded from Brain with approved guidance.":"Loaded the built-in Brain skill.",fallback?"attention":"done",
        undefined,reading(guide,kind==="artwork" || (kind==="brand" && brand==="Sassy")?this.brief:undefined));
    }
  }
  *loaded(prompt:string):Generator<WorkEvent>{
    this.brief=prompt.match(/\b(Agave Pear|Sea Salt Citrus|Orange Ginger|Lavender Ylang|Eucalyptus Rosemary Mint|Grapefruit Bergamot|Coconut Ambre Vanille|Cyprès|Queen|Bougie Babe|Bestie|Glow Up|Hot Mess|Fierce Vibes)\b/i)?.[0]??"";
    const ni=/\b(ni|natural inspirations)\b/i.test(prompt),sassy=/\bsassy\b/i.test(prompt);
    if(ni!==sassy)yield* this.skill(ni?"NI":"Sassy");
    else if(this.guides.size)yield step("guides","Social skills loaded","Waiting for the draft’s brand.");
  }
  *preview(d:Design,existing=false):Generator<WorkEvent>{
    if(d.kind!=="social")return;
    yield* this.skill(d.brand);
    const design={...d,brief:""};
    const key=JSON.stringify(design);
    if(this.shown===key)return;
    this.shown=key;
    yield work({kind:"preview",preview:{app:"social",design},existing});
  }
  *before(name:string,input:Data):Generator<WorkEvent>{
    this.serial++;
    const action=input.action;
    if(name==="studio" && isBrand(input.brand))yield* this.skill(input.brand);
    const label=name==="find_images"?"Searching the Image Library":name!=="studio"?"":action==="products"?
      "Checking the catalog":action==="read"?"Opening the design":action==="list"?"Finding Studio drafts":"";
    if(label){
      const search=name==="find_images"?{app:"Image Library" as const,query:short(input.query,120)}:
        action==="products"?{app:"Products" as const,query:Array.isArray(input.products)?short(input.products[0],120):""}:undefined;
      yield work({kind:"step",step:{key:"lookup"+this.serial,label,status:"running",search}});
    }
  }
  *check(name:string,input:Data):Generator<WorkEvent,string>{
    if(name!=="studio" || !["create","revise"].includes(String(input.action)))return "";
    const change=row(input.design);
    const original=input.action==="revise"?this.versions.get(String(input.id)) : undefined;
    if((original?.kind??change.kind)!=="social")return "";
    const id=String(++this.attempt);
    this.failed=true;
    let draft:Design;
    try{
      draft=parseDesign({...original,...change,...(!original && change.socialMode===undefined?{socialMode:"feed"}:{})});
    }catch{
      yield step("check"+id,"Draft needs a correction","Checking the slide fields and FMG image links.","attention");
      return "Invalid social design. Check the full Studio schema, including slide text length, public FMG photos and captions. Read before revising.";
    }
    yield* this.preview(draft);
    const guide=this.guides.get(draft.brand.toLowerCase()+"-social");
    const limit="Keep the first Instagram line under 125 characters.";
    const hasLimit=guide?.text.includes(limit) && first(draft.copy).length<125;
    const cited=short(input.socialRule,220);
    const valid=cited.length>=10 && guide && compact(guide.text).includes(cited) && short(input.socialEdit,230);
    const quote=valid?cited:hasLimit?limit:"";
    const edit=valid|| (hasLimit?"The opening line uses "+first(draft.copy).length+" characters.":"");
    if(guide && quote.length>=10 && compact(guide.text).includes(quote) && edit && quote+edit!==this.seenRule){
      this.seenRule=quote+edit;
      yield step("rule"+id,"Sage’s edit · "+guide.title,edit,"done",quote,reading(guide,quote));
    }
    const photos=socialPhotos(draft);
    const art=this.guides.get(draft.brand.toLowerCase()+"-artwork");
    if(art){
      const rule=short(input.artworkRule,220),effect=short(input.artworkEdit,230);
      const source=compact(art.text);
      if(rule.length>=10 && effect && source.includes(rule)){
        yield step("visual"+id,"Visual direction · "+art.title,effect,"done",rule,reading(art,rule));
      }else if(photos.length){
        const proof=draft.brand==="NI"?"Compare every label with the real pack at full size.":"Read the character name, SASSY+CO, tagline, scent, ounces and cap against the real package.";
        if(source.includes(proof))yield step("proof"+id,"Packaging review","Full-size visual check still required.","attention",proof);
      }
    }
    const matched=photos.map(b=>this.sources.get(b.image)).filter(Boolean);
    if(photos.length)yield step("photo"+id,disclosure(draft),[...new Set(matched)].slice(0,3).join(" · ")||
      "Check the label and framing against the original.");
    const previous=this.last??original;
    if(previous && previous.brand===draft.brand){
      const changed=[previous.copy!==draft.copy?"Instagram":"",previous.facebook!==draft.facebook?"Facebook":"",
        JSON.stringify(previous.blocks)!==JSON.stringify(draft.blocks)?"slides":""].filter(Boolean);
      if(changed.length)yield step("revision"+id,"Changed "+changed.join(" · "),
        first(previous.copy)!==first(draft.copy)?"Previous opening — “"+short(first(previous.copy),125)+"”":"Updated the draft.");
    }
    this.last=draft;
    const issue=!draft.socialMode?"Choose feed or reel and supply distinct captions.":reviewProblem(draft);
    if(issue){
      yield step("check"+id,"Studio flagged a problem",issue,"attention");
      return issue;
    }
    const tips=socialTips(draft);
    const extra=draft.brand==="NI" && guide?.text.includes("Skip exclamation marks.") && /!/.test(draft.copy+(draft.facebook??""));
    if(extra)tips.unshift("Remove exclamation marks from the Natural Inspirations captions.");
    const metrics="Instagram opening · "+first(draft.copy).length+" characters · "+countHashtags(draft.copy)+" hashtags. Separate Facebook copy.";
    yield step("check"+id,"Caption and slide checks",metrics);
    if(tips.length)yield step("tips"+id,"Review notes",tips.join(" "),"attention");
    if(extra)return tips[0];
    yield work({kind:"step",step:{key:"write"+id,label:"Preparing the Studio draft",status:"running",beforeSave:true}});
    return "";
  }
  private track(v:Data,label:string){
    const url=publicStudioPhoto(v.url);
    if(url)this.sources.set(url,label||"FMG photo");
  }
  photoPlan(data:unknown):PhotoPlan|undefined{
    const p=row(data);
    const title=short(p.title,90),prompt=short(p.prompt,1500);
    if(!title || !prompt || !Array.isArray(p.refs) || !p.refs.length || p.refs.length>3 ||
      p.refs.some(ref=>typeof ref!=="string" || !this.sources.has(ref)))return;
    return {title,prompt,ratio:p.ratio==="9:16"?"9:16":"4:5",refs:[...new Set<string>(p.refs)]};
  }
  *after(name:string,input:Data,result:unknown,action?:ToolAction):Generator<WorkEvent>{
    const r=row(result), key="lookup"+this.serial;
    if(name==="find_images" || (name==="studio" && ["read","list","products"].includes(String(input.action)))){
      if(r.error){yield step(key,"Lookup unsuccessful","Sage can try another source.","attention");return}
      if(name==="find_images"){
        const images=list(r.images);
        for(const image of images)this.track(image,title(image));
        yield step(key,"Image Library · "+matches(images.length),images.slice(0,3).map(title).filter(Boolean).join(" · ")||"No named matches.",
          "done",undefined,{app:"Image Library",query:short(input.query),items:images.slice(0,12).map(p=>({title:title(p)||"Library photo",url:publicStudioPhoto(p.url)}))});
      }else if(input.action==="products"){
        const products=list(r.found);
        const labels=products.map(p=>{
          const label=[short(p.part),short(p.name,60)].filter(Boolean).join(" · ");
          this.track(p,label);
          for(const image of list(p.additional))this.track(image,title(image)||label);
          return label;
        });
        yield step(key,"Catalog · "+matches(products.length),labels.join(" / ")||"No confirmed products.",
          "done",undefined,{app:"Products",query:Array.isArray(input.products)?input.products.slice(0,5).map(v=>short(v,60)).join(", "):"",
          items:products.slice(0,5).map(p=>({part:short(p.part,48),title:short(p.name),url:publicStudioPhoto(p.url)}))});
      }else if(input.action==="read"){
        const d=row(r.design);
        if(d.kind==="social"){
          try{
            const design=parseDesign(d);
            this.versions.set(String(r.id??input.id),design);
            yield* this.preview(design,true);
          }catch{/* Invalid saved content is never previewed. */}
        }
        yield step(key,"Opened Studio draft",short(d.name));
      }else yield step(key,"Studio drafts found",list(result).map(title).slice(0,3).join(" · "));
    }
    if(name!=="studio" || !["create","revise"].includes(String(input.action)) ||
      (row(input.design).kind!=="social" && !this.versions.has(String(input.id))))return;
    const id="write"+this.attempt;
    if(action && "review" in action){
      this.pending=action.review.id;
      this.failed=false;
      yield step(id,"Private proposal ready","Review in Chat before saving to the shared Studio.");
    }else if(action && "href" in action && action.href.startsWith("/studio/")){
      this.saved=true;
      this.failed=false;
      yield step(id,"Saved in Studio","Editable draft · Nothing published.");
    }else{
      this.failed=true;
      yield step(id,"Save not confirmed","Check the draft before trying again.","failed");
    }
  }
  finish(failed=false,question=false){
    const result=failed?"failed":this.failed?(question?"input":"failed"):
      this.pending?"review":this.saved?"saved":question?"input":"finished";
    return work({kind:"end",result,reviewId:this.pending});
  }
}
