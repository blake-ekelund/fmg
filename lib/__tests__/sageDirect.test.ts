import {beforeEach,describe,it,expect,vi} from "vitest";
import {POST as ask} from "@/app/api/help/assistant/route";
import {GET as history,POST as save,DELETE as remove} from "@/app/api/chat/sage/history/route";
import {POST as review} from "@/app/api/chat/sage/review/route";
import {POST as project} from "@/app/api/chat/projects/route";
import {blankDraft} from "@/lib/chatProject";
import {directTools,directIdentity} from "@/lib/assistant/direct";
import type {HelpTool,ToolContext} from "@/lib/assistant/helpTools";

const {from,auth,log,stream,allowed,runner,sourceFor}=vi.hoisted(()=>({
  from:vi.fn(),auth:vi.fn(),log:vi.fn(),stream:vi.fn(),allowed:vi.fn(),runner:vi.fn(),sourceFor:vi.fn(),
}));
vi.mock("@/lib/email/server-auth",()=>({requireInternalUser:auth}));
vi.mock("@/lib/supabaseServer",()=>({supabaseServer:{from}}));
vi.mock("@/lib/assistant/helpAgent",()=>({helpAssistantConfigured:()=>true,streamChatAnswer:stream}));
vi.mock("@/lib/assistant/helpTools",()=>({toolsForRole:allowed,runHelpTool:runner}));
vi.mock("@/lib/chatProjectServer",()=>({sourceFor}));
vi.mock("@/lib/assistant/sageUsage",()=>({newTally:()=>({tools:[]}),logSageUsage:log}));
vi.mock("@/lib/help",()=>({guideForPath:()=>({title:"Test"})}));
const [me,other,id]=[1,2,3].map(n=>"1d16be61-8af0-418b-b4d7-bb3a0e17c63"+n);
const req=(data?:object,query="",viewer=me,method=data?"POST":"GET")=>new Request("https://example.test/api/chat"+query,{
  method,headers:{"x-fmg-viewer":viewer},body:data?JSON.stringify(data):undefined,
});
function query(data:unknown){
  const result={data,error:null};
  const chain=()=>vi.fn().mockReturnThis();
  return {...result,select:chain(),eq:chain(),gt:chain(),lt:chain(),is:chain(),insert:chain(),delete:chain(),update:chain(),
    order:chain(),limit:chain(),maybeSingle:vi.fn().mockResolvedValue(result),single:vi.fn().mockResolvedValue(result)};
}
const ctx:ToolContext={role:"owner",direct:true,userId:me,origin:"https://example.test",authorization:""};
const tool=(name:string):HelpTool=>({def:{name,input_schema:{type:"object"}},page:"*",status:"",run:vi.fn().mockResolvedValue({result:{}})});
const messages=[{role:"user",content:"private question"}];
beforeEach(()=>{
  vi.resetAllMocks();
  auth.mockResolvedValue({id:me,access:"owner"});
  log.mockResolvedValue("usage-id");
  stream.mockImplementation(async function*(){
    yield {t:"text",v:"private answer"};
    yield {t:"action",label:"private document",download:{filename:"private.xlsx",spec:{private:true}}};
  });
});
describe("private Sage DM",()=>{
  it("uses each verified profile on every turn, even with a forged name or stale history",async()=>{
    for(const [id,firstName] of [[me,"Alex"],[other,"Sam"]]){
      auth.mockResolvedValueOnce({id,firstName,access:"admin"});
      await (await ask(req({direct:true,viewer:id,firstName:"Impostor",messages:[
        ...messages,{role:"assistant",content:"You are someone else."},{role:"user",content:"Who am I?"}
      ]}))).text();
      const context=stream.mock.calls.at(-1)![0];
      expect(context).toMatchObject({userId:id,firstName});
      const identity=directIdentity(context.firstName);
      expect(identity).toContain(JSON.stringify(firstName));
      expect(identity).not.toContain("Impostor");
      expect(identity).not.toContain(id===me?"Sam":"Alex");
    }
    expect(directIdentity("  ")).toContain("Do not guess");
  });
  it("keeps the transcript, file recipes and chat key out of usage logs",async()=>{
    const res=await ask(req({direct:true,viewer:me,messages,pathname:"/studio",chatId:"private-chat"}));
    const data=await res.text();
    expect(data).toContain("private answer");
    expect(data).not.toContain("usage-id");
    expect(stream.mock.calls[0][0]).toMatchObject({userId:me,direct:true,pathname:"/chat"});
    expect(log).toHaveBeenCalledWith(expect.objectContaining({answer:"",chatId:null,files:[],question:"Private Sage message"}));
    expect(JSON.stringify(log.mock.calls)).not.toContain("private");
  });
  it("leaves the regular Ask Sage panel's audit trail intact",async()=>{
    const res=await ask(req({messages,pathname:"/products",chatId:"ordinary-chat"}));await res.text();
    expect(log).toHaveBeenCalledWith(expect.objectContaining({answer:"private answer",question:"private question",chatId:"ordinary-chat"}));
  });
  it("blocks other accounts and reps from DM routes",async()=>{
    expect((await history(req(undefined,"",other))).status).toBe(403);
    expect((await ask(req({direct:true,viewer:other,messages}))).status).toBe(403);
    auth.mockResolvedValue({id:me,access:"rep"});
    expect((await history(req())).status).toBe(403);
    expect((await review(req({id,viewer:me,action:"confirm"}))).status).toBe(403);
    expect((await ask(req({direct:true,viewer:me,messages}))).status).toBe(403);
    expect(from).not.toHaveBeenCalled();expect(stream).not.toHaveBeenCalled();
  });
  it("scopes every history lookup and deletion to the current user",async()=>{
    for(const method of ["GET","DELETE"]){
      const q=query(null);from.mockReturnValue(q);
      await (method==="GET"?history:remove)(req(undefined,"?id="+id,me,method));
      expect(q.eq).toHaveBeenCalledWith("user_id",me);expect(q.eq).toHaveBeenCalledWith("id",id);
      expect(from).toHaveBeenCalledWith("fmg_sage_direct");
    }
  });
  it("never overwrites a newer chat or accepts a supplied owner",async()=>{
    const q=query(null);from.mockReturnValue(q);
    await save(req({messages,user_id:other}));
    expect(q.insert).toHaveBeenCalledWith(expect.objectContaining({user_id:me}));
    const stale=await save(req({id,messages,version:"2026-10-01T00:00:00Z"}));
    expect(stale.status).toBe(409);
    expect(q.eq).toHaveBeenCalledWith("user_id",me);expect(q.eq).toHaveBeenCalledWith("updated_at","2026-10-01T00:00:00Z");
  });
  it("lists and saves product projects without any board or personal room",async()=>{
    const q=query({id});from.mockReturnValue(q);
    sourceFor.mockResolvedValue({source:{refs:[]}});
    expect((await project(req({action:"list",room:"sage"}))).status).toBe(200);
    expect(q.eq).toHaveBeenCalledWith("actor",me);expect(q.is).toHaveBeenCalledWith("room_id",null);
    expect((await project(req({action:"save",draft:blankDraft,id,room:"sage",part:"102-00-07",revision:0}))).status).toBe(200);
    expect(q.insert).toHaveBeenCalledWith(expect.objectContaining({room_id:null,actor:me}));
    expect(from.mock.calls).toEqual([["fmg_chat_projects"],["fmg_chat_projects"]]);
  });
});
describe("Sage cross-app reviews",()=>{
  it("keeps permitted lookups but excludes recall, unrecognized tools and unavailable features",()=>{
    const selection=directTools(["query_data","find_images","recall_conversations","future_action","get_product_copy","create_task"].map(tool));
    expect(selection.map(t=>t.def.name)).toEqual(["query_data","find_images","get_product_copy","create_task"]);
  });
  it("executes allowed edits immediately and passes the actual result to dependent tools",async()=>{
    for(const [name,input] of [["studio",{action:"revise"}],["create_task",{name:"Review"}],["manage_project",{action:"create"}],
      ["update_task",{id}],["draft_product_copy",{}],["update_report",{id,title:"Products"}]] as const){
      const original=tool(name);
      const [wrapped]=directTools([original]);
      await expect(wrapped.run(input,ctx)).resolves.toEqual({result:{}});
      expect(original.run).toHaveBeenCalledTimes(1);
      expect(original.run).toHaveBeenCalledWith(input,ctx);
    }
    expect(from).not.toHaveBeenCalled();
  });
  it("still stages live changes and report delivery schedules for confirmation",async()=>{
    for(const [name,input] of [["set_fragrance_notes",{name:"Pear"}],["update_report",{id,schedule_enabled:true}]] as const){
      const original=tool(name);
      const q=query({id,expires_at:"later"});from.mockReturnValue(q);
      const [wrapped]=directTools([original]);
      const pending=await wrapped.run(input,ctx);
      expect(original.run).not.toHaveBeenCalled();
      expect(pending.action).toMatchObject({review:{id,details:input}});
      expect(q.insert).toHaveBeenCalledWith({actor:me,tool:name,payload:input});
    }
  });
  it("executes only the stored proposal once and rechecks current roles",async()=>{
    const q=query({tool:"create_task",payload:{name:"Original"}});from.mockReturnValueOnce(q).mockReturnValue(query(null));
    allowed.mockReturnValue([tool("create_task")]);runner.mockResolvedValue({result:{done:true}});
    const body={action:"confirm",viewer:me,id,payload:{name:"forged"}};
    expect((await review(req(body))).status).toBe(200);
    expect(q.delete).toHaveBeenCalled();expect(q.eq).toHaveBeenCalledWith("actor",me);expect(q.gt).toHaveBeenCalledWith("expires_at",expect.any(String));
    expect(runner).toHaveBeenCalledWith(expect.any(Array),"create_task",{name:"Original"},expect.objectContaining({userId:me}));
    expect((await review(req(body))).status).toBe(409);
    expect(runner).toHaveBeenCalledOnce();
  });
  it("never writes after cancellation, expiry, or loss of permissions",async()=>{
    from.mockReturnValue(query({tool:"studio",payload:{action:"create"}}));allowed.mockReturnValue([]);
    expect((await review(req({action:"cancel",viewer:me,id}))).status).toBe(200);
    expect((await review(req({action:"confirm",viewer:me,id}))).status).toBe(403);
    expect(runner).not.toHaveBeenCalled();
  });
});
