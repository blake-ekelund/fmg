import {NextResponse} from "next/server";
import {requireInternalUser} from "@/lib/email/server-auth";
import {supabaseServer as db} from "@/lib/supabaseServer";
import {canOpenPath} from "@/components/navConfig";
import type {UserRole} from "@/components/UserContext";
import {canGenerate} from "@/lib/images/higgsfield";
import {uuid} from "@/lib/chat";
import {validDraft} from "@/lib/chatProject";
import {sourceFor,buildProject} from "@/lib/chatProjectServer";

export const runtime="nodejs";
export const maxDuration=100;
const send=(data:object,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
const fail=(error:string,status=400)=>send({error},status);
const columns="id,part,draft,revision,updated_at";
const table="fmg_chat_projects";
const stale=()=>fail("This draft changed in another tab. Reopen the latest saved version before revising.",409);

export async function POST(req:Request){
  const user=await requireInternalUser(req);
  const role=user?.access as UserRole|null;
  if(!user || !canGenerate(role) || !canOpenPath(role,"/chat") || !canOpenPath(role,"/products"))
    return fail("Catalog and AI Images access required.",403);
  const input=await req.json().catch(()=>null);
  if(!input || (input.room!=="sage" && !uuid(input.room)))return fail("Choose Sage or a board.");
  const {room,part,action,id,revision}=input;
  const direct=room==="sage";
  try{
    if(!direct){
      const board=await db.from("fmg_chat_rooms").select("id").eq("id",room).eq("kind","board").maybeSingle();
      if(!board.data)return fail("Choose Sage or a team board.",403);
    }
    if(action==="list"){
      const mine=db.from(table).select(columns).eq("actor",user.id);
      const {data,error}=await (direct?mine.is("room_id",null):mine.eq("room_id",room))
        .order("updated_at",{ascending:false}).limit(50);
      if(error)throw error;
      return send({projects:data});
    }
    if(typeof part!=="string" || !/^[a-z0-9._-]{1,60}$/i.test(part))return fail("Select a product.");
    const data=await sourceFor(part);
    if(!data)return fail("This product is unavailable. Select another SKU.",404);
    const {source}=data;
    if(action==="source")return send({source});
    if(!["draft","save"].includes(action) || !uuid(id) || !Number.isSafeInteger(revision) || revision<0 ||
       !validDraft(input.draft,source))return fail("Check your photo selection, format and draft fields.");
    const d=input.draft;
    if(revision){
      const mine=db.from(table).select("revision").eq("actor",user.id);
      const prior=await (direct?mine.is("room_id",null):mine.eq("room_id",room))
        .eq("part",part).eq("id",id).maybeSingle();
      if(prior.data?.revision!==revision)return stale();
    }
    const note=typeof input.request==="string"?input.request.trim():"";
    if(note.length>1000)return fail("Shorten your revision request.");
    let draft=d;
    if(action==="draft"){
      if(!process.env.ANTHROPIC_API_KEY?.trim())return fail("Sage is unavailable. You can still edit and save a draft.",503);
      // Reuse the existing per-user board request limit. No post is written.
      const claim=direct?await db.rpc("fmg_sage_reserve_draft",{p_actor:user.id}):
        await db.rpc("fmg_chat_reserve",{p_actor:user.id,p_room:room,p_reply:null});
      if(claim.error)throw claim.error;
      if(!claim.data)return fail("Please wait a few minutes before requesting another Sage draft.",429);
      try{draft=await buildProject(data,d,note);}
      catch{return fail("Sage couldn’t finish this draft. Check the references and retry. Your previous draft is unchanged.",503);}
    }
    const fields={draft,revision:revision+1,updated_at:new Date().toISOString()};
    const write=()=>{
      if(!revision)return db.from(table).insert({...fields,actor:user.id,room_id:direct?null:room,id,part});
      const edit=db.from(table).update(fields).eq("id",id).eq("actor",user.id).eq("part",part).eq("revision",revision);
      return direct?edit.is("room_id",null):edit.eq("room_id",room);
    };
    const result=await write().select(columns).maybeSingle();
    if(result.error?.code==="23505" || (!result.data && !result.error))return stale();
    if(result.error)throw result.error;
    return send({project:result.data,source});
  }catch{return fail("Could not load or save this product project. Try again.",503);}
}
