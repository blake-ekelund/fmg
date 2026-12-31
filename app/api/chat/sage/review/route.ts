import {NextResponse} from "next/server";
import {requireInternalUser} from "@/lib/email/server-auth";
import {canOpenPath} from "@/components/navConfig";
import type {UserRole} from "@/components/UserContext";
import {supabaseServer as db} from "@/lib/supabaseServer";
import {canReview} from "@/lib/assistant/direct";
import {runHelpTool,toolsForRole} from "@/lib/assistant/helpTools";
import {uuid} from "@/lib/chat";

export const runtime="nodejs";
export const maxDuration=300;
const json=(data:object,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store"}});

export async function POST(request:Request){
  const user=await requireInternalUser(request);
  const role=user?.access as UserRole;
  const input=await request.json().catch(()=>null);
  if(!user || !canOpenPath(role,"/chat") || user.id!==input?.viewer)return json({error:"Chat is unavailable."},403);
  if(!uuid(input.id) || !["cancel","confirm"].includes(input.action))return json({error:"Invalid proposal."},400);
  // Delete and return the actor-owned proposal atomically. Double clicks and
  // replays never invoke the same tool twice. Nothing is taken from client text.
  const {data,error}=await db.from("fmg_sage_actions").delete().eq("actor",user.id).eq("id",input.id)
    .gt("expires_at",new Date().toISOString()).select("tool,payload").maybeSingle();
  if(error)return json({error:"Unable to check this proposal."},503);
  if(!data)return json({error:"Already handled or expired. Check the app before requesting another change."},409);
  if(input.action==="cancel")return json({cancelled:true});
  const tools=toolsForRole(role,user.id);
  if(!canReview(data.tool,data.payload) || !tools.some(t=>t.def.name===data.tool))
    return json({error:"This change is unavailable for your role."},403);
  const out=await runHelpTool(tools,data.tool,data.payload,{
    role,userId:user.id,direct:true,origin:new URL(request.url).origin,pathname:"/chat",
    authorization:request.headers.get("authorization")??"",
  });
  const info=out.result as {error?:unknown};
  if(info?.error)return json({error:typeof info.error==="string"?info.error:"Check the app before retrying."},400);
  return json({done:true,link:out.action && "href" in out.action?out.action:undefined});
}
