import { NextResponse } from "next/server";
import { supabaseServer as db } from "@/lib/supabaseServer";
import { requireInternalUser } from "@/lib/email/server-auth";
import { canOpenPath } from "@/components/navConfig";
import type { UserRole } from "@/components/UserContext";
import { canReadRoom, messageId, statuses, uuid } from "@/lib/chat";
import { centralToday, dateString } from "@/lib/chatActions";
import { bucket, emojiChoices, fileInfo, folder, type ChatFile, type Scope } from "@/lib/chatFiles";

const json = (data:object,status=200) => NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
const denied = () => json({error:"This action is unavailable."},403);
const invalid = (error:string) => json({error},400);
const retry = () => json({error:"Could not complete that action. Try again."},503);
const ok = () => json({ok:true});

export async function POST(req:Request) {
  const user=await requireInternalUser(req);
  if (!user || !canOpenPath(user.access as UserRole,"/chat")) return denied();
  const input=await req.json().catch(()=>null);
  if (!input || typeof input!=="object") return denied();
  const {action,room,ticket,message,requestId}=input;
  try {
    if (action==="status") {
      const {availability,note,returnOn}=input;
      if (typeof availability!=="string" || !Object.hasOwn(statuses,availability) ||
          typeof note!=="string" || note.length>80 ||
          (returnOn && (!dateString(returnOn) || returnOn<=centralToday()))) return invalid("Check your status and return date.");
      const {error}=await db.from("fmg_chat_presence").upsert({
        person:user.id,availability,status_note:note.trim(),return_on:returnOn || null,seen_at:new Date().toISOString(),
      },{onConflict:"person"});
      return error ? retry() : ok();
    }
    let scope:Scope;
    if (uuid(room) && !ticket) {
      const {data}=await db.from("fmg_chat_rooms").select("kind,members").eq("id",room).maybeSingle();
      if (!data || !canReadRoom(data,user.id)) return denied();
      scope={room};
    } else if (uuid(ticket) && !room && canOpenPath(user.access as UserRole,"/customer-service")) {
      const {data}=await db.from("support_conversations").select("id,status").eq("id",ticket).maybeSingle();
      if (!data || (data.status==="closed" && action!=="open")) return denied();
      scope={ticket};
    } else return denied();

    if (action==="upload") {
      const info=fileInfo(input.name,input.size);
      if (!info || !uuid(requestId)) return invalid("Choose a supported file up to 50 MB.");
      const path=folder(scope,user.id,requestId)+crypto.randomUUID()+"."+info.ext;
      const {data,error}=await db.storage.from(bucket).createSignedUploadUrl(path,{upsert:false});
      return error ? retry() : json({path,token:data.token,type:info.type});
    }
    if (room ? !messageId(message) : !uuid(message)) return denied();
    const result=room
      ? await db.from("fmg_chat_messages").select("id,author,sage,files").eq("room_id",room).eq("id",message).maybeSingle()
      : await db.from("support_messages").select("id,author_id,role,team_files").eq("conversation_id",ticket).eq("id",message).maybeSingle();
    if (!result.data || result.error) return denied();
    const item=result.data;
    if (action==="pin" || action==="save") {
      if(typeof input.active!=="boolean")return invalid("Choose a valid action.");
      const key=room?"message":"support_message";
      const marks=db.from("fmg_chat_marks");
      if(input.active) {
        const {error}=await marks.insert({[key]:message,actor:user.id,kind:action});
        return error && error.code!=="23505"?retry():ok();
      }
      let remove=marks.delete().eq(key,message).eq("kind",action);
      if(action==="save")remove=remove.eq("actor",user.id);
      return (await remove).error?retry():ok();
    }
    if (action==="react") {
      const {emoji,active}=input;
      if (!emojiChoices.includes(emoji) || typeof active!=="boolean") return invalid("Choose a reaction.");
      const key=room ? "message" : "support_message";
      const reactions=db.from("fmg_chat_reactions");
      const {error}=active ? await reactions.insert({[key]:message,actor:user.id,emoji})
        : await reactions.delete().eq(key,message).eq("actor",user.id).eq("emoji",emoji);
      return error && error.code!=="23505" ? retry() : ok();
    }
    if ("role" in item && item.role!=="note") return denied();
    const files:ChatFile[]=("files" in item ? item.files : item.team_files) || [];
    if (action==="open") {
      const file=files.find(f=>f.path===input.path);
      if (!file) return denied();
      const preview=/^(image\/(jpeg|png|webp|gif|avif)|video\/|audio\/)/.test(file.type);
      const storage=db.storage.from(bucket);
      const [download,view]=await Promise.all([
        storage.createSignedUrl(file.path,300,{download:file.name}),
        preview ? storage.createSignedUrl(file.path,300) : null,
      ]);
      if (!download.data) return retry();
      return json({download:download.data.signedUrl,preview:view?.data?.signedUrl || null});
    }
    const owned="author" in item ? item.author===user.id : item.author_id===user.id;
    if (!owned) return denied();
    if (action==="edit") {
      if ("sage" in item && item.sage) return denied();
      const body=typeof input.body==="string" ? input.body.trim() : "";
      if (!body || body.length>(room ? 5000 : 4000)) return invalid("Check your message text.");
      const now=new Date().toISOString();
      const update=room ? db.from("fmg_chat_messages").update({body,edited_at:now}).eq("author",user.id)
        .eq("room_id",room).eq("sage",false)
        : db.from("support_messages").update({content:body,team_edited_at:now}).eq("author_id",user.id)
          .eq("conversation_id",ticket).eq("role","note");
      const {data,error}=await update.eq("id",message).select("id").maybeSingle();
      return error ? retry() : data ? ok() : denied();
    }
    if (action!=="delete") return denied();
    const removed=room ? await db.rpc("fmg_chat_delete",{p_actor:user.id,p_room:room,p_id:message})
      : await db.from("support_messages").delete().eq("author_id",user.id).eq("role","note").eq("id",message)
        .eq("conversation_id",ticket).select("id").maybeSingle();
    if (removed.error || !removed.data) return retry();
    if (files.length) {
      const paths=files.map(f=>f.path);
      const storage=db.storage.from(bucket);
      let cleanup=await storage.remove(paths);
      if (cleanup.error) cleanup=await storage.remove(paths);
      if (cleanup.error) return json({ok:true,warning:"Message removed. File cleanup failed. Contact the portal administrator."});
    }
    return ok();
  } catch {return retry();}
}
