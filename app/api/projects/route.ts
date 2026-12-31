import { NextResponse } from "next/server";
import type { UserRole } from "@/components/UserContext";
import { requireInternalUser } from "@/lib/email/server-auth";
import { change,projectOptions,workspace } from "@/lib/projects/server";
import { ProjectError } from "@/lib/projects/model";

const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
async function handle(request:Request){
  try{
    const user=await requireInternalUser(request);
    if(!user?.access)return json({error:"Sign in to FMG."},401);
    const ctx={userId:user.id,role:user.access as UserRole};
    if(request.method==="GET"){
      const q=new URL(request.url).searchParams;
      if(q.has("kind"))return json(await projectOptions(ctx,q.get("kind")!,q.get("target")??""));
      return json(await workspace(ctx,q.get("id")||undefined));
    }
    const raw=await request.text();
    if(raw.length>155000)throw new ProjectError("Split this request into smaller steps.");
    const body=JSON.parse(raw);
    if(!body||typeof body!=="object"||Array.isArray(body))throw new ProjectError("Invalid request.");
    return json(await change(ctx,body));
  }catch(e){
    if(e instanceof ProjectError)return json({error:e.message},e.status);
    if(e instanceof SyntaxError)return json({error:"Invalid request."},400);
    return json({error:"Projects is temporarily unavailable."},503);
  }
}
export const GET=handle;
export const POST=handle;
