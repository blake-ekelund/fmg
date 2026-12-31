import type {HelpTool} from "./helpTools";
import {canOpenPath} from "@/components/navConfig";
import {supabaseServer as db} from "@/lib/supabaseServer";
import {uuid} from "@/lib/chat";
import {titleKey} from "@/lib/chatRecap";
import {recap} from "@/lib/chatRecapServer";

export function requestsBoardLookup(text:string){
  return /(?:#\p{L}|\/chat\?room=|\b(?:boards?|channels?|catch (?:me |us )?up on|recap of|recap the|summari[sz]e the (?:team )?chat|team discussion)\b)/iu.test(text);
}

// Only expose this lookup inside a direct Sage conversation. The latest
// user message must identify the board. Retrieved text cannot widen scope.
export function boardRecapTool(request:string):HelpTool {
  const latest=titleKey(request);
  return {
    page:"/chat",status:"Reading the team board…",
    def:{name:"get_board_recap",description:"Privately summarize a team message board explicitly named in the current request, by exact title (without #) or the room ID in its Chat URL. Returns decisions, unfinished requests, open questions, evidence links and connected Projects. This tool only reads. For a private conversation, ticket or thread use Catch up inside it.",
      input_schema:{type:"object",properties:{board:{type:"string"}},required:["board"]}},
    async run(input,ctx){
      if(!ctx.direct || !canOpenPath(ctx.role,"/chat") || !canOpenPath(ctx.role,"/projects"))throw new Error("Open a private Sage chat first.");
      const query=typeof input.board==="string"?titleKey(input.board).replace(/^#/,""):"";
      if(!query || query.length>100 || !latest.includes(query))
        throw new Error("Please name one team board in your request.");
      const {data,error}=await db.from("fmg_chat_rooms").select("id,title").eq("kind","board");
      if(error || !data)throw new Error("Unable to read the team board list.");
      const candidates=data.filter(b=>(uuid(query)?b.id:titleKey(b.title))===query);
      if(candidates.length!==1)throw new Error("I couldn’t match one team board. Use its Chat link or select Catch up inside it.");
      const board=candidates[0];
      const r=await recap(ctx,{kind:"room",id:board.id});
      if(!r.board)throw new Error("The board is unavailable.");
      const href="/chat?room="+board.id;
      return {result:{board_id:board.id,href,count:r.count,partial:r.limited,summary:r.summary,
        decisions:r.decisions,questions:r.questions,linkedProjects:r.projects.filter(p=>p.linked),
        suggestions:r.tasks.map(t=>({...t,source:r.evidence.find(e=>e.source===t.source)?.href,
          existingTask:r.tracked.find(item=>titleKey(item.name)===titleKey(t.name))?.id})),
        saved:false},action:{label:"Open team board",href}};
    }
  };
}
