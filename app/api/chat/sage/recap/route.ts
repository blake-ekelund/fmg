import {NextResponse} from "next/server";
import {requireInternalUser} from "@/lib/email/server-auth";
import {canOpenPath} from "@/components/navConfig";
import type {UserRole} from "@/components/UserContext";
import {ProjectError} from "@/lib/projects/model";
import {readSource} from "@/lib/chatRecap";
import {recap,handoff,snapshot} from "@/lib/chatRecapServer";

export const runtime="nodejs";
export const maxDuration=100;
const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});

export async function POST(request:Request){
  try{
    const user=await requireInternalUser(request);
    const role=user?.access as UserRole;
    if(!user || !["/chat","/task-list","/projects"].every(path=>canOpenPath(role,path)))
      return json({error:"Chat and Projects access required."},403);
    const raw=await request.text();
    if(raw.length>40000)throw new ProjectError("Shorten the selected work.");
    const input=JSON.parse(raw);
    const src=readSource(input?.source);
    if(src.kind==="sage" && request.headers.get("x-fmg-viewer")!==user.id)
      return json({error:"Open your own Sage conversation."},403);
    const actor={userId:user.id,role};
    if(input.action==="recap")return json(await recap(actor,src));
    if(input.action==="check")return json({fresh:(await snapshot(actor,src)).stamp===input.stamp});
    if(input.action==="save")return json(await handoff(actor,src,input.requestId,input.stamp,input.plan));
    throw new ProjectError("Choose a valid action.");
  }catch(e){
    if(e instanceof ProjectError)return json({error:e.message},e.status);
    if(e instanceof SyntaxError)return json({error:"Check the recap request."},400);
    return json({error:"Chat is temporarily unavailable. Please try again."},503);
  }
}
