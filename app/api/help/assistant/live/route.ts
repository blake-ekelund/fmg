import {requireInternalUser} from "@/lib/email/server-auth";
import {answerStep} from "@/lib/assistant/liveServer";

export async function POST(req:Request){
  const user=await requireInternalUser(req);
  if(!user)return new Response(null,{status:401});
  const body=await req.json().catch(()=>null);
  if(typeof body?.id!=="string" || !/^[a-f0-9-]{36}$/i.test(body.id) ||
    !["continue","stop"].includes(body.decision))return new Response(null,{status:400});
  const ok=await answerStep(user.id,body.id,body.decision);
  return new Response(null,{status:ok?204:409});
}
