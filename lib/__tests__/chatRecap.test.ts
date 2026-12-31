import {boardRecapTool,requestsBoardLookup} from "@/lib/assistant/boardRecap";
import {afterEach,beforeEach,describe,it,expect,vi} from "vitest";
import {POST} from "@/app/api/chat/sage/recap/route";
import {parseRecap,readSource,recentLines,type Plan,type Source} from "@/lib/chatRecap";
import {buildHandoff} from "@/lib/chatRecapServer";
import type {Workspace} from "@/lib/projects/model";

const {auth,from,rpc,ai,workspace}=vi.hoisted(()=>({auth:vi.fn(),from:vi.fn(),rpc:vi.fn(),ai:vi.fn(),workspace:vi.fn()}));
vi.mock("@/lib/email/server-auth",()=>({requireInternalUser:auth}));
vi.mock("@/lib/supabaseServer",()=>({supabaseServer:{from,rpc}}));
vi.mock("@/lib/projects/server",()=>({workspace}));
vi.mock("@/lib/assistant/brain",()=>({brainReference:async()=>"Use the approved brand voice."}));
vi.mock("@anthropic-ai/sdk",()=>({default:class {beta={messages:{create:ai}};}}));

const [me,room,other,id,design]=[1,2,3,4,5].map(i=>"7fc9ad35-5224-4da3-b250-00000000000"+i);
const src:Source={kind:"room",id:room};
const lines=[{key:"12",who:"Sam",when:"2026-12-31T13:00:00Z",text:"Alex, please check the label."}];
const draft={kind:"social" as const,name:"New post",brand:"NI" as const,brief:"New packaging",audience:"d2c" as const,headline:"Fresh",copy:"Try Agave Pear."};
const task={name:"Check label",owner:"Alex",due_date:"2027-01-01",priority:"High" as const,source:1};
const plan:Plan={tasks:[task],project:"",design:"",brand:"NI",title:"Launch",note:""};
const info={group:0,board:false,limited:false,stamp:"stamp",lines};
const w:Workspace={me:"Sam",studio:true,tasks:[],boards:[],events:[],designs:[],owners:["Sam","Alex"],projects:[]};
const raw={summary:"The team is checking the label.",title:"Launch",brand:"NI",creative:draft,tasks:[task],decisions:[],questions:[]};
const post=(body:object,viewer=me)=>POST(new Request("https://test.invalid/api/chat/sage/recap",{method:"POST",
  headers:{"x-fmg-viewer":viewer},body:JSON.stringify({source:src,action:"recap",...body})}));
function table(data:unknown){
  const result={data,error:null};
  const chain=()=>vi.fn().mockReturnThis();
  return {...result,select:chain(),eq:chain(),neq:chain(),order:chain(),in:chain(),limit:chain(),maybeSingle:vi.fn().mockResolvedValue(result)};
}
const messages=()=>table([{id:12,author:other,created_at:lines[0].when,body:lines[0].text+" user@example.org"}]);
beforeEach(()=>{
  vi.resetAllMocks();vi.stubEnv("ANTHROPIC_API_KEY","unit-test");
  auth.mockResolvedValue({id:me,access:"owner"});
  workspace.mockResolvedValue(w);
  ai.mockResolvedValue({content:[{type:"text",text:JSON.stringify(raw)}],stop_reason:"end_turn"});
  rpc.mockImplementation(async(name:string)=>({data:name==="fmg_chat_thread"?[12]:name==="fmg_chat_handoff"?{tasks:[id]}:id}));
  from.mockImplementation((name:string)=>{
    if(name==="fmg_chat_rooms")return table({kind:"group",members:[me,other],group_version:1});
    if(name==="fmg_chat_messages")return messages();
    if(name==="profiles")return table([{id:other,first_name:"Sam"}]);
    if(name==="fmg_chat_handoffs")return table(null);
    throw Error("unexpected table "+name);
  });
});
afterEach(()=>vi.unstubAllEnvs());

describe("Sage conversation boundaries",()=>{
  it("accepts a single room or thread and rejects malformed sources",()=>{
    expect(readSource({...src,actor:other,thread:12})).toEqual({...src,thread:12});
    for(const s of [null,{}, {...src,id:"wrong"},{...src,thread:-1},{...src,kind:"ticket",thread:12}])
      expect(()=>readSource(s)).toThrow();
  });
  it("bounds recent text in chronological order without inventing context",()=>{
    const res=recentLines(Array.from({length:100},(_,i)=>({...lines[0],key:String(i)})));
    expect(res.limited).toBe(true);expect(res.lines[0].key).toBe("20");expect(res.lines.at(-1)?.key).toBe("99");
    expect(()=>recentLines([])).toThrow();
    expect(recentLines([{...lines[0],text:"a".repeat(3200)}]).limited).toBe(true);
  });
  it("discards unsupported action items and uncertain assignments",()=>{
    const result=parseRecap({...raw,tasks:[{...task,owner:"Unknown",due_date:"2027-02-30"},task,
      {...task,name:"Invalid source",source:99}]},lines,w.owners);
    expect(result.tasks).toEqual([{...task,owner:"",due_date:""}]);
    expect(parseRecap(raw,lines,["Alex","Alex"]).tasks[0].owner).toBe("");
    expect(parseRecap({...raw,tasks:[]},lines,w.owners).tasks).toEqual([]);
  });
  it("denies non-staff and revoked members before reading any content",async()=>{
    auth.mockResolvedValueOnce({id:other,access:"rep"});
    expect((await post({})).status).toBe(403);
    from.mockReturnValueOnce(table({kind:"group",members:[other]}));
    expect((await post({actor:other})).status).toBe(403);
    expect(from).toHaveBeenCalledTimes(1);expect(ai).not.toHaveBeenCalled();
  });
  it("restricts personal Sage history to the current signed-in user",async()=>{
    const mine=table(null);
    from.mockReturnValueOnce(mine);
    const source={kind:"sage",id};
    expect((await post({source},other)).status).toBe(403);
    expect((await post({source})).status).toBe(403);
    expect(mine.eq).toHaveBeenCalledWith("user_id",me);expect(ai).not.toHaveBeenCalled();
  });
  it("scopes threads server-side and keeps the model read-only",async()=>{
    const res=await post({source:{...src,thread:12},messages:[{body:"unrelated"}]});
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(rpc).toHaveBeenCalledWith("fmg_chat_thread",{p_actor:me,p_room:room,p_message:12});
    const sent=ai.mock.calls[0][0];
    expect(sent.tools).toBeUndefined();
    expect(sent.messages[0].content).toContain("[email]");
    expect(sent.messages[0].content).not.toMatch(/user@example|unrelated/);
    expect(rpc.mock.calls.map(x=>x[0])).not.toContain("fmg_chat_handoff");
    expect((await res.json()).evidence[0].href).toContain("message=12");
  });
  it("does not summarize inaccessible thread ids",async()=>{
    expect((await post({source:{...src,thread:17}})).status).toBe(403);
    expect(ai).not.toHaveBeenCalled();
  });
  it("keeps team notes internal and never touches shopper read flags",async()=>{
    const tickets=table({id});const notes=table([{id:other,role:"note",content:"Customer waiting",created_at:"2026-12-31"}]);
    from.mockReturnValueOnce(tickets).mockReturnValueOnce(notes).mockReturnValueOnce(tickets);
    const res=await post({source:{kind:"ticket",id}});
    expect(res.status).toBe(200);
    expect(tickets.neq).toHaveBeenCalledWith("status","closed");
    expect(ai.mock.calls[0][0].messages[0].content).toContain("Internal note");
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it("respects the Sage request limit",async()=>{
    rpc.mockResolvedValueOnce({data:null});expect((await post({})).status).toBe(429);
    expect(ai).not.toHaveBeenCalled();
  });
  it("refuses a partial response",async()=>{
    ai.mockResolvedValueOnce({content:[],stop_reason:"max_tokens"});
    expect((await post({})).status).toBe(503);
  });
});

describe("shared handoffs",()=>{
  it("sends only selected fields and links back only to a public board",()=>{
    const data=buildHandoff({...plan,project:"new"},w,src,info);
    expect(data.project).not.toHaveProperty("board_id");
    expect(JSON.stringify(data)).not.toContain("Alex, please");
    expect(JSON.stringify(data)).not.toContain(room);
    const board=buildHandoff({...plan,project:"new"},w,src,{...info,board:true});
    expect(board.project).toMatchObject({board_id:room});
    expect(JSON.stringify(board.tasks)).toContain("message=12");
  });
  it.each(["email","social","image","blog","website"] as const)("builds a validated editable %s starter",kind=>{
    const result=buildHandoff({...plan,design:"new",creative:{...draft,kind}},w,src,info);
    expect(result.design).toMatchObject({kind,name:draft.name,brand:"NI",copy:draft.copy,brief:draft.brief});
    expect(result.design).not.toHaveProperty("stage");
  });
  it("blocks missing access, unrecognized owners, stale destinations and duplicate names",()=>{
    expect(()=>buildHandoff({...plan,design:"new",creative:draft},{...w,studio:false},src,info)).toThrow(/access/);
    for(const p of [{...plan,tasks:[{...task,owner:"External"}]},{...plan,tasks:[task,task]},
      {...plan,project:id},{...plan,note:"Private"},{...plan,design}])expect(()=>buildHandoff(p,w,src,info)).toThrow();
  });
  it("rechecks the conversation before writing and records the logged-in actor",async()=>{
    const input={action:"save",requestId:id,actor:other,plan,stamp:"stale"};
    expect((await post(input)).status).toBe(409);
    expect(rpc).not.toHaveBeenCalled();
    const {stamp}=await (await post({})).json();
    expect((await post({...input,stamp})).status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("fmg_chat_handoff",expect.objectContaining({p_actor:me,p_source:room,p_request:id,p_data:expect.objectContaining({tasks:[expect.objectContaining({name:task.name,description:null})]})}));
  });
});
describe("named team board lookups in private Sage chat",()=>{
  const ctx={userId:me,role:"owner" as const,direct:true,authorization:"",origin:"https://test.invalid"};
  it("offers board reading for board requests only, leaving Studio prompts alone",()=>{
    for(const text of ["Recap #Launch","Catch me up on General","Read the Launch board","/chat?room="+room])expect(requestsBoardLookup(text)).toBe(true);
    for(const text of ["Build the email","Make #123 a task","Link this draft to a project"])expect(requestsBoardLookup(text)).toBe(false);
  });
  it("requires a board in the user's own request and avoids other conversations",async()=>{
    const tool=boardRecapTool("Catch me up on #General");
    await expect(tool.run({board:"Projects"},ctx)).rejects.toThrow(/name one/);
    await expect(tool.run({board:"General"},{...ctx,direct:false})).rejects.toThrow(/private Sage/);
    expect(from).not.toHaveBeenCalled();
    const boards=table([]);
    from.mockReturnValueOnce(boards);
    await expect(tool.run({board:"General"},ctx)).rejects.toThrow(/match one/);
    expect(boards.eq).toHaveBeenCalledWith("kind","board");
  });
  it("returns grounded suggestions and existing task IDs without writing any work",async()=>{
    from.mockReturnValueOnce(table([{id:room,title:"General"}]))
      .mockReturnValueOnce(table({kind:"board",members:[],group_version:0}))
      .mockReturnValueOnce(messages()).mockReturnValueOnce(table([{id:other,first_name:"Sam"}]))
      .mockReturnValueOnce(table({kind:"board",members:[],group_version:0}));
    workspace.mockResolvedValueOnce({...w,tasks:[{id,name:task.name,completed:false}]});
    const output=await boardRecapTool("Catch me up on #General").run({board:"General"},ctx);
    expect(output.result).toMatchObject({saved:false,board_id:room,suggestions:[{existingTask:id,source:expect.stringContaining("message=12")}]});
    expect(rpc.mock.calls.map(row=>row[0])).toEqual(["fmg_sage_reserve_draft"]);
  });
});
