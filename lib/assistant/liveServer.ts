import {supabaseServer as db} from "@/lib/supabaseServer";
import type {Checkpoints,Decision} from "./live";

const table="fmg_sage_live_steps";
const now=()=>new Date().toISOString();

export function checkpoints(actor:string,signal:AbortSignal,started:number):Checkpoints{
  let cleaned=false;
  return {
    async open(){
      if(!cleaned){
        await db.from(table).delete().lt("expires_at",now());
        cleaned=true;
      }
      const {data,error}=await db.from(table).insert({actor}).select("id").single();
      if(error || !data)throw new Error("Unable to start live step");
      return data.id;
    },
    async wait(id){
      const end=Math.min(started+264000,Date.now()+170000);
      for(let i=0;Date.now()<end && !signal.aborted;i++){
        await new Promise(res=>setTimeout(res,i<12?500:1550));
        if(signal.aborted)return false;
        const {data,error}=await db.from(table).select("decision").eq("id",id).eq("actor",actor).gt("expires_at",now()).maybeSingle();
        if(error || !data)return false;
        if(data.decision)return data.decision==="continue" && Date.now()<end;
      }
      return false;
    },
    async close(id){await db.from(table).delete().eq("id",id).eq("actor",actor)}
  };
}

export async function answerStep(actor:string,id:string,decision:Decision){
  const {data,error}=await db.from(table).update({decision})
    .eq("id",id).eq("actor",actor).gt("expires_at",now()).is("decision",null).select("id").maybeSingle();
  return !error && !!data;
}
