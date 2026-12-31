import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { supabaseServer as db } from "@/lib/supabaseServer";
import { canOpenPath } from "@/components/navConfig";
import type { UserRole } from "@/components/UserContext";
import { uuid } from "@/lib/chat";

const table="fmg_sage_direct";
const json=(data:object,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
const unavailable=()=>json({error:"Couldn’t reach private Sage history."},503);
const invalid=()=>json({error:"Invalid Sage conversation."},400);
async function handle(request:Request){
  const user=await requireInternalUser(request);
  if(!user || !canOpenPath(user.access as UserRole,"/chat") || user.id!==request.headers.get("x-fmg-viewer"))
    return json({error:"Sign in to your own Chat account."},403);
  const url=new URL(request.url);
  const id=url.searchParams.get("id");
  if(id!==null && !uuid(id))return invalid();
  if(request.method==="DELETE"){
    if(!id)return invalid();
    const {error}=await db.from(table).delete().eq("user_id",user.id).eq("id",id);
    return error?unavailable():json({ok:true});
  }
  if(request.method==="GET"){
    if(id || url.searchParams.has("latest")){
      const mine=db.from(table).select("id,title,messages,updated_at").eq("user_id",user.id);
      const {data,error}=await (id?mine.eq("id",id):mine.order("updated_at",{ascending:false}).limit(1)).maybeSingle();
      return error?unavailable():json({conversation:data});
    }
    const {data,error}=await db.from(table).select("id,title,updated_at").eq("user_id",user.id)
      .order("updated_at",{ascending:false}).limit(100);
    return error?unavailable():json({items:data,ready:true});
  }
  const body=await request.json().catch(()=>null);
  if(!body || !Array.isArray(body.messages) || !body.messages.length ||
     (body.id!=null && (!uuid(body.id) || typeof body.version!=="string")))return invalid();
  const messages=body.messages.slice(-600);
  if(messages.some((m:Record<string,unknown>)=>!m || !["assistant","user"].includes(String(m.role)) ||
    typeof m.content!=="string" || m.content.length>50000 || (m.actions && !Array.isArray(m.actions))))return invalid();
  const title=String(messages.find((m:{role:string})=>m.role==="user")?.content||"Private chat").trim().replace(/\s+/g," ").slice(0,72);
  const update={messages,updated_at:new Date().toISOString()};
  const change=body.id?db.from(table).update(update).eq("user_id",user.id).eq("id",body.id).eq("updated_at",body.version):
    db.from(table).insert({...update,user_id:user.id,title});
  const {data,error}=await change.select("id,updated_at").maybeSingle();
  if(error)return unavailable();
  if(!data)return json({error:"This chat changed in another tab. Open History to load it before making more changes."},409);
  return json(data);
}
export const GET=handle;
export const POST=handle;
export const DELETE=handle;
