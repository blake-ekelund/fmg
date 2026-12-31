import {NextResponse} from "next/server";
import {supabaseServer as db} from "@/lib/supabaseServer";
import {requireInternalUser} from "@/lib/email/server-auth";
import {canOpenPath} from "@/components/navConfig";
import type {UserRole} from "@/components/UserContext";
import {uuid} from "@/lib/chat";
import {views,type Hit} from "@/lib/chatDiscovery";

export async function POST(req:Request){
  const person=await requireInternalUser(req);
  const role=person?.access as UserRole|null;
  if(!person || !canOpenPath(role,"/chat"))return NextResponse.json({error:"Chat access required."},{status:403});
  const body=await req.json().catch(()=>null);
  if(!body || typeof body.view!=="string" || !Object.hasOwn(views,body.view) || typeof body.q!=="string" ||
     body.q.length>160 || (body.scope && !uuid(body.scope)) || (body.author && !uuid(body.author)) ||
     (body.before && (typeof body.before!=="string" || !Number.isFinite(Date.parse(body.before)) ||
       typeof body.key!=="string" || !/^[0-9a-f-]{1,36}$/.test(body.key))))
    return NextResponse.json({error:"Check your search filters."},{status:400});
  const {data,error}=await db.rpc("fmg_chat_find",{
    p_actor:person.id,p_support:canOpenPath(role,"/customer-service"),p_view:body.view,p_query:body.q.trim(),
    p_scope:body.scope || null,p_author:body.author || null,p_before:body.before || null,p_key:body.before ? body.key : null,
  });
  if(error || !Array.isArray(data))return NextResponse.json({error:"Could not load messages. Try again."},{status:503});
  return NextResponse.json({hits:(data as Hit[]).slice(0,40),more:data.length>40},{headers:{"Cache-Control":"private, no-store"}});
}
