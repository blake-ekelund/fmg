import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {visibleInFeed} from "@/lib/chat";
import {POST as support} from "@/app/api/support/conversations/[id]/route";
import {POST as chat} from "@/app/api/chat/route";
import {draftStore,clearDrafts} from "@/components/chat/useDraft";

const {rpc,from,auth}=vi.hoisted(()=>({rpc:vi.fn(),from:vi.fn(),auth:vi.fn()}));
vi.mock("@/lib/supabaseServer",()=>({supabaseServer:{rpc,from}}));
vi.mock("@/lib/email/server-auth",()=>({requireInternalUser:auth}));
vi.mock("@/lib/assistant/brain",()=>({brainReference:async()=>""}));
const [me,other,room,id]=[1,2,3,4].map(i=>"06d1b63d-e487-4d75-ac92-cff98cca7b8"+i);
const send=(body:object)=>new Request("https://example.test/api",{method:"POST",body:JSON.stringify(body)});
const post=(body:object)=>support(send(body),{params:Promise.resolve({id:room})});
const reply={action:"reply",teamView:true,text:"Example",version:5,requestId:id};
beforeEach(()=>{
  vi.resetAllMocks();
  auth.mockResolvedValue({id:me,access:"owner"});
  from.mockImplementation((table:string)=>{
    if(table!=="profiles")throw Error("Unexpected direct write or query");
    return {select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),maybeSingle:async()=>({data:{first_name:"Pat"}})};
  });
  rpc.mockResolvedValue({data:{ok:true}});
});
afterEach(()=>{clearDrafts();vi.unstubAllGlobals();});

describe("customer handoff",()=>{
  it("both chat and the support inbox send the same stable id and version on retry",async()=>{
    for(const teamView of [true,false]){
      const r=await post({...reply,teamView,actor:other});
      expect(r.ok).toBe(true);
      expect(rpc).toHaveBeenLastCalledWith("fmg_ticket_action",expect.objectContaining({
        p_action:"reply",p_ticket:room,p_actor:me,p_request:id,p_version:5,p_text:"Example",
      }));
    }
  });
  it.each(["changed","closed","assigned"])("reports %s without falling through to an insert",async error=>{
    rpc.mockResolvedValue({data:{error}});
    expect((await post(reply)).status).toBe(409);
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it("never reports success on a failed transaction or silently posts a resolution prompt twice",async()=>{
    rpc.mockResolvedValue({error:{message:"failure"}});
    expect((await post({...reply,action:"check_resolved"})).status).toBe(503);
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it("explains why another resolution question was blocked",async()=>{
    rpc.mockResolvedValue({data:{error:"pending"}});
    const result=await post({...reply,action:"check_resolved",text:""});
    expect(result.status).toBe(409);
    expect((await result.json()).error).toContain("waiting for the customer");
  });
  it("requires current versions, safe actions, access and unique reply identifiers",async()=>{
    for(const input of [{...reply,version:undefined},{...reply,requestId:null},{...reply,action:"unknown"},
      {...reply,files:[]},{...reply,version:-1},{...reply,takeFrom:other},{...reply,text:"a".repeat(4001)}]){
      expect((await post(input)).ok).toBe(false);
    }
    auth.mockResolvedValueOnce({id:me,access:"rep"});
    expect((await post(reply)).status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("takeover is an explicit versioned claim naming the prior owner",async()=>{
    await post({action:"claim",version:3,takeFrom:other});
    expect(rpc).toHaveBeenCalledWith("fmg_ticket_action",expect.objectContaining({
      p_actor:me,p_version:3,p_take_from:other,p_action:"claim",
    }));
  });
});
describe("group membership and read receipts",()=>{
  it("skips clipped, offscreen and hidden bubbles and counts visible oversized ones",()=>{
    const feed={top:100,bottom:500,left:100,right:600};
    const visible=(row:Partial<typeof feed>)=>visibleInFeed({...feed,...row},feed,600,450);
    expect(visible({top:415,bottom:500})).toBe(false);
    expect(visible({top:400,bottom:500})).toBe(true);
    expect(visible({top:30,bottom:140})).toBe(false);
    expect(visible({left:610,right:1110})).toBe(false);
    expect(visible({top:350,bottom:350})).toBe(false);
    expect(visible({bottom:1400})).toBe(true);
  });
  it("acknowledges only the explicit message ids as the authenticated viewer",async()=>{
    const input={action:"inbox",actor:other,readRoom:room,readIds:[22,25]};
    expect((await chat(send(input))).ok).toBe(true);
    expect(rpc).toHaveBeenCalledWith("fmg_chat_ack",{p_actor:me,p_room:room,p_ids:[22,25]});
    for(const readIds of [[1,-1],["1"],Array(101).fill(1)])
      expect((await chat(send({...input,readIds}))).status).toBe(400);
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it("guards membership changes and provides a separate leave operation",async()=>{
    const update={action:"group",room,title:" Launch ",members:[me,other],owner:me,version:4,actor:other};
    expect((await chat(send(update))).ok).toBe(true);
    expect(rpc).toHaveBeenCalledWith("fmg_chat_group",expect.objectContaining({p_actor:me,p_name:"Launch",p_version:4}));
    rpc.mockResolvedValueOnce({data:{error:"changed"}}).mockResolvedValueOnce({data:{error:"denied"}});
    expect((await chat(send(update))).status).toBe(409);
    expect((await chat(send(update))).status).toBe(403);
    expect((await chat(send({...update,owner:id}))).status).toBe(400);
    await chat(send({...update,leave:true}));
    expect(rpc).toHaveBeenLastCalledWith("fmg_chat_group",expect.objectContaining({p_actor:me,p_leave:true,p_members:[]}));
  });
});
describe("private draft recovery",()=>{
  it("preserves separate notes, replies, groups and thread targets across a tab reload",async()=>{
    const data=new Map<string,string>();
    vi.stubGlobal("sessionStorage",{getItem:(key:string)=>data.get(key),setItem:(key:string,s:string)=>data.set(key,s),removeItem:(key:string)=>data.delete(key)});
    const key="ticket:"+room+":reply";
    draftStore(me,key).edit("Customer text",3);
    const first=draftStore(me,key).read();
    draftStore(me,key+":note").edit("Team only");
    expect(draftStore(other,key).read().text).toBe("");
    expect(draftStore(me,key).read().text).toBe("Customer text");
    expect(draftStore(me,key).read().version).toBe(3);
    draftStore(me,key).review(4);
    expect(draftStore(me,key).read().id).toBe(first.id);
    vi.resetModules();
    const fresh=await import("@/components/chat/useDraft");
    expect(fresh.draftStore(me,key).read()).toEqual({...first,version:4});
    const thread=draftStore(me,"room:"+room+":19");
    thread.target(28,1);thread.edit("One",2);
    expect(thread.read()).toMatchObject({replyTo:28,text:"One",version:1});
    expect(draftStore(me,"room:"+room+":main").read().text).toBe("");
  });
  it("does not erase a newer draft if an earlier send finishes late",()=>{
    const store=draftStore(me,"sage:dm:"+id);
    store.edit("A");const sent=store.read().id;
    store.edit("B");store.clear(sent);
    expect(store.read().text).toBe("B");
    store.clear(store.read().id);expect(store.read().text).toBe("");
  });
  it("keeps unsent file objects in memory only until removal or sign out",()=>{
    const store=draftStore(me,"room:"+id);
    const file=new File(["unused"],"private.txt");
    store.attach([file]);
    expect(store.snapshot()).not.toContain(file.name);
    expect(draftStore(me,"room:"+id).files()).toEqual([file]);
    clearDrafts();
    expect(store.files()).toEqual([]);
  });
});
