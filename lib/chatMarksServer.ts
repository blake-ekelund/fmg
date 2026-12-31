import {supabaseServer as db} from "@/lib/supabaseServer";

// Filter out every other person's saves in the query, even in a shared room.
export async function withMarks<T extends {id:unknown}>(rows:T[],actor:string,ticket=false) {
  const key=ticket?"support_message":"message";
  const saved=new Set<unknown>(), pinned=new Set<unknown>();
  for(let offset=0;offset<rows.length;offset+=100){
    const {data,error}=await db.from("fmg_chat_marks").select("message,support_message,kind")
      .in(key,rows.slice(offset,offset+100).map(r=>r.id)).or("kind.eq.pin,actor.eq."+actor);
    if(error) throw error;
    for(const item of data)(item.kind==="pin"?pinned:saved).add(item[key]);
  }
  return rows.map(r=>({...r,saved:saved.has(r.id),pinned:pinned.has(r.id)}));
}
