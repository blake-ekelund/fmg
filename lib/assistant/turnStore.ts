import { supabaseServer as db } from "@/lib/supabaseServer";
import { searchTextFrom, titleFrom } from "./sageMemory";
import { recoverMessages, runningTurn, type TurnMessage } from "./turn";

type Start = {
  userId: string; direct: boolean; conversationId: string | null;
  version: string | null; turnId: string; question: string;
};

export class TurnConflict extends Error {
  constructor() { super("This conversation changed or Sage is still working on it. Open it from History to see the latest reply."); }
}

// Compare and swap using the server's actual timestamp. A second tab cannot
// start another write on a busy conversation or replace a more recent reply.
export async function beginTurn({ userId, direct, conversationId, version, turnId, question }: Start) {
  const table = direct ? "fmg_sage_direct" : "sage_conversations";
  const id = conversationId || turnId;
  const max = direct ? 600 : 60;
  let previous: TurnMessage[] = [];
  let last: string | undefined;
  if (conversationId) {
    const {data,error} = await db.from(table).select("messages,updated_at")
      .eq("user_id",userId).eq("id",id).maybeSingle();
    if (error) throw new Error("Couldn’t open this conversation.");
    if (!data || ((direct || version) && data.updated_at !== version) || runningTurn(data.messages) ||
      data.messages.some((m:TurnMessage)=>m.completedTurnId===turnId)) throw new TurnConflict();
    previous = recoverMessages(data.messages);
    last = data.updated_at;
  }
  const since = Date.now();
  const base: TurnMessage[] = [...previous.slice(-(max-2)), {role:"user",content:question}];
  const messages: TurnMessage[] = [...base, {role:"assistant",content:"",running:{id:turnId,since}}];
  const stamp = (prior?:string) => new Date(Math.max(Date.now(), prior ? Date.parse(prior)+1 : 0)).toISOString();
  const row = (messages: TurnMessage[], prior?: string) => ({
    messages, updated_at:stamp(prior), ...(!direct && {search_text:searchTextFrom(messages)}),
  });
  const claim = last
    ? db.from(table).update(row(messages,last)).eq("id",id).eq("user_id",userId).eq("updated_at",last)
    : db.from(table).insert({...row(messages),user_id:userId,id,title:titleFrom(base)});
  const {data,error} = await claim.select("updated_at").maybeSingle();
  if (error?.code === "23505" || (!data && !error)) throw new TurnConflict();
  if (error || !data) throw new Error("Unable to start this job.");
  const held: string = data.updated_at;
  return {
    id,
    async finish(reply: TurnMessage): Promise<string | null> {
      // Retry only the idempotent history write. Never repeat a tool call.
      const final = row([...base,{...reply,completedTurnId:turnId}],held);
      for (let i=0;i<3;i++) {
        try {
          const changed = await db.from(table).update(final).eq("id",id).eq("user_id",userId)
            .eq("updated_at",held).select("updated_at").maybeSingle();
          if (!changed.error) return changed.data?.updated_at ?? null;
        } catch { /* transient connection failure */ }
        if (i<2) await new Promise(resolve => setTimeout(resolve, 200 * (i+1)));
      }
      return null;
    },
  };
}
