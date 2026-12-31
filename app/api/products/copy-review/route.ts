import { requireInternalUser } from "@/lib/email/server-auth";
import { canOpenPath } from "@/components/navConfig";
import type { UserRole } from "@/components/UserContext";
import { canEditCatalog } from "@/lib/catalogAccess";
import { supabaseServer as db } from "@/lib/supabaseServer";
import { uuid } from "@/lib/chat";
import { checkCopy, parseFields, type Draft, type Facts } from "@/lib/assistant/copyReview";
import { forgetMarketplaceCompare } from "@/lib/marketplaceCompare";

export const runtime="nodejs";
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
const denied=()=>reply({error:"Product access is required."},403);
const stale=()=>reply({error:"This draft or its product has changed. Reopen the latest copy and review the details again."},409);
const failed=()=>reply({error:"Could not verify this draft. Please try again."},503);
const table="sage_copy_drafts";
const columns="id,group_id,part,channel,proposed,original,revision,evidence,approved_at";
async function staff(req:Request){
  const user=await requireInternalUser(req);
  return user && canOpenPath(user.access as UserRole,"/products") ? user : null;
}
export async function GET(req:Request){
  const user=await staff(req);
  if(!user)return denied();
  const group=new URL(req.url).searchParams.get("group");
  if(!group){
    const {data,error}=await db.from(table).select("part,channel,group_id,created_at,approved_at").order("created_at",{ascending:false}).limit(100);
    return error?failed():reply({recent:data});
  }
  if(!uuid(group))return reply({error:"Invalid review."},400);
  const {data,error}=await db.from(table).select(columns+",basis").eq("group_id",group).order("channel");
  if(error)return failed();
  const rows=data as unknown as (Draft & {basis:Facts})[];
  if(!rows?.length)return reply({error:"This review could not be found."},404);
  return reply({canEdit:canEditCatalog(user.access),facts:rows[0].basis,
    drafts:rows.map(row=>({...row,basis:undefined}))});
}
export async function POST(req:Request){
  const user=await staff(req);
  if(!user || !canEditCatalog(user.access))return denied();
  const input=await req.json().catch(()=>null);
  if(!uuid(input?.id) || !Number.isSafeInteger(input.revision) || !["save","approve"].includes(input.action))
    return reply({error:"Check the draft and try again."},400);
  const {data,error}=await db.from(table).select(columns+",basis").eq("id",input.id).maybeSingle();
  if(error)return failed();
  const row=data as unknown as Draft & {basis:Facts};
  if(!row || row.approved_at || row.revision!==input.revision)return stale();
  if(input.action==="save"){
    const proposed=parseFields(row.channel,input.proposed);
    if(!proposed || Object.keys(proposed).sort().join()!==Object.keys(row.proposed).sort().join())
      return reply({error:"Use plain text for each field and leave no section empty."},400);
    const save=await db.from(table).update({proposed,revision:row.revision+1}).eq("id",row.id)
      .eq("revision",row.revision).is("approved_at",null).select(columns).maybeSingle();
    if(save.error)return failed();
    return save.data?reply(save.data):stale();
  }
  // Approval never takes a replacement SKU, channel, actor or text from the client.
  if(input.channel!==row.channel || input.confirm!==true)return reply({error:"Confirm the destination before approving."},400);
  const check=checkCopy(row.basis,row.channel,row.proposed);
  if(check.errors.length)return reply({error:check.errors.join(" ")},400);
  const evidence=typeof input.evidence==="string"?input.evidence.trim():"";
  if(evidence.length>1200 || (check.checks.length && evidence.length<10))
    return reply({error:"Record the source and what you confirmed before approval."},400);
  const result=await db.rpc("approve_sage_copy",{
    p_id:row.id,p_revision:row.revision,p_actor:user.id,p_evidence:evidence||null,
  });
  if(result.error)return failed();
  if(!result.data)return stale();
  forgetMarketplaceCompare();
  return reply({...row,basis:undefined,revision:row.revision+1,approved_at:new Date().toISOString(),evidence});
}
