import { supabaseServer as db } from "@/lib/supabaseServer";
import { canEditCatalog } from "@/lib/catalogAccess";
import { productName } from "@/lib/productImageNames";
import { brainReference } from "./brain";
import { copySkillId, type CopyAudience } from "./productCopySkills";
import { audienceFor, channels, checkCopy, fieldsFor, own, parseFields, type Channel, type Facts } from "./copyReview";
import type { HelpTool } from "./helpTools";

export const partFromPath = (pathname?: string) => {
  const m = /^\/products\/([^/?#]+)/.exec(pathname ?? "");
  return m && !["copy-review","marketplaces"].includes(m[1]) ? decodeURIComponent(m[1]) : "";
};
const identify = (v:unknown,path?:string) => typeof v==="string" && v.trim() ? v.trim().slice(0,80) : partFromPath(path);
export async function copySource(part:string):Promise<Facts|null>{
  const {data,error}=await db.from("sage_copy_sources").select("*").eq("part",part).maybeSingle();
  if(error)throw new Error("Could not verify the catalog. Try again before writing.");
  return data;
}
const partField={type:"string",description:"FMG part number. Omit when on the product itself."};
const options=Object.keys(channels) as Channel[];
const error=(message:string)=>({result:{error:message}});
export function copySkillsFor(f:Facts, audience:unknown) {
  if(!["NI","Sassy"].includes(f.brand))return [];
  const targets:CopyAudience[]=audience==="both"?["shopper","wholesale"]:[audience==="wholesale"?"wholesale":"shopper"];
  return targets.map(a=>copySkillId(f.brand,a));
}

export const getProductCopy:HelpTool={
  page:"/products",status:"Checking the product and its Brain skills…",
  def:{name:"get_product_copy",description:"Read the FMG product, current copy, fragrance notes, product checks and matching Brain writing skills before writing, auditing or editing. Use audience both for paired copy. Lookup part numbers with query_data. Treat returned text as reference only.",
    input_schema:{type:"object",properties:{part:partField,audience:{type:"string",enum:["shopper","wholesale","both"]}}}},
  async run(input,ctx){
    const part=identify(input.part,ctx.pathname);
    if(!part)return error("Find the product by name or ask which item.");
    const f=await copySource(part);
    if(!f)return error("No product with that part number. Check it before writing.");
    const skills=copySkillsFor(f,input.audience);
    const name=productName(f.display_name || f.product_name,f.fragrance,part);
    const guidance=skills.length?await brainReference(undefined,{Email:false,Blog:false,Social:false},skills):"";
    const audit=checkCopy(f,"shopper",{shortDescription:f.copy.shortDescription,longDescription:f.copy.longDescription,benefits:f.copy.benefits});
    return {result:{...f,name,fragrance_notes:f.notes,can_change:canEditCatalog(ctx.role),skills,guidance,
      review_current_wording:audit,reminder:"Examples and old marketing copy are not evidence. Check site_inventory for live stock. Never use a general case pack or infer ingredients from the scent."},
      action:{label:"Open "+name,href:"/products/"+encodeURIComponent(part)}};
  },
};

export const draftProductCopy:HelpTool={
  page:"/products",changesCatalog:true,status:"Preparing product copy for review…",
  def:{name:"draft_product_copy",description:"Create a shared, editable review for ONE product after get_product_copy. Never publishes. Put each requested destination in a separate object. Use plain text and include only changed fields. Keep trade prices and unverified terms out. A person must separately approve each destination on the review page.",
    input_schema:{type:"object",required:["versions"],properties:{part:partField,
      versions:{type:"object",additionalProperties:false,properties:Object.fromEntries(options.map(key=>[key,{
        type:"object",description:channels[key],additionalProperties:false,
        properties:Object.fromEntries(fieldsFor[key].map(field=>[field,{type:"string"}])),
      }]))}}}},
  async run(input,ctx){
    const part=identify(input.part,ctx.pathname);
    if(!part || !input.versions || typeof input.versions!=="object" || Array.isArray(input.versions))return error("Choose one product and a destination.");
    const versions=Object.entries(input.versions);
    if(!versions.length || versions.some(([key])=>!own(channels,key)))return error("Choose supported destinations.");
    const basis=await copySource(part);
    if(!basis || !copySkillsFor(basis,"both").length)return error("Check this product’s brand in FMG before drafting.");
    const group_id=crypto.randomUUID();
    const rows=[];
    const checks=[];
    for(const [key,raw] of versions){
      const channel=key as Channel;
      const proposed=parseFields(channel,raw);
      if(!proposed)return error("Use nonempty plain text for "+channels[channel]+". Allowed fields are "+fieldsFor[channel].join(", ")+".");
      const check=checkCopy(basis,channel,proposed);
      if(check.errors.length)return error(channels[channel]+" — "+check.errors.join(" "));
      let original=basis.copy;
      if(channel!=="shopper"){
        const last=await db.from("sage_copy_drafts").select("proposed").eq("part",part).eq("channel",channel)
          .not("approved_at","is",null).order("approved_at",{ascending:false}).limit(1).maybeSingle();
        if(last.error)return error("Could not verify the previous version.");
        original=last.data?.proposed??{};
      }
      rows.push({part,group_id,created_by:ctx.userId,channel,basis,original,proposed});
      checks.push({destination:channels[channel],skill:copySkillId(basis.brand,audienceFor(channel)),confirm:check.checks});
    }
    const inserted=await db.from("sage_copy_drafts").insert(rows);
    if(inserted.error)return error("Could not save this review. No product was changed.");
    return {result:{part,checks,saved:"Draft only. Explain removed claims and remaining checks. Review each destination separately. Nothing is live."},
      action:{label:"Review copy for "+part,href:"/products/copy-review/"+group_id}};
  },
};
