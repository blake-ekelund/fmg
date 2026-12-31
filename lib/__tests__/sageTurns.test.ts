import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/help/assistant/route";
import { beginTurn, TurnConflict } from "@/lib/assistant/turnStore";
import { recoverMessages, runningTurn, TURN_STALE, TurnReply } from "@/lib/assistant/turn";

const {from,log,generate,after}=vi.hoisted(()=>({from:vi.fn(),log:vi.fn(),generate:vi.fn(),after:vi.fn()}));
vi.mock("next/server",async original=>({...await original<typeof import("next/server")>(),after}));
vi.mock("@/lib/supabaseServer",()=>({supabaseServer:{from}}));
vi.mock("@/lib/email/server-auth",()=>({requireInternalUser:async()=>({id:userId,firstName:"Pat",access:"owner"})}));
vi.mock("@/lib/assistant/helpAgent",()=>({helpAssistantConfigured:()=>true,streamChatAnswer:generate}));
vi.mock("@/lib/assistant/sageUsage",()=>({newTally:()=>({tools:[]}),logSageUsage:log}));
vi.mock("@/lib/help",()=>({guideForPath:()=>null}));
const userId="f1fa5fe0-4cda-49c9-9013-624e7cf3a602";
const turnId="b11a807a-c309-49a0-acfe-e55800c6dec4";
const question="Shorten the headline";
const version="2026-12-31T01:00:00Z";
const start={userId,question,turnId,version:null,conversationId:null,direct:false};

function query(data:unknown,error:unknown=null) {
  const chain=()=>vi.fn().mockReturnThis();
  return {update:chain(),insert:chain(),select:chain(),eq:chain(),maybeSingle:vi.fn().mockResolvedValue({data,error})};
}
const req=(direct:boolean,signal?:AbortSignal,extra={})=>new Request("https://portal.test/api/help/assistant",{
  method:"POST",signal,body:JSON.stringify({turnId,viewer:userId,direct,pathname:"/studio",messages:[{role:"user",content:question}],
    attachments:[{name:"example",text:"PRIVATE CONTENT"}],...extra})});
beforeEach(()=>{
  vi.resetAllMocks();
  log.mockResolvedValue("usage");
});
describe("Sage jobs survive navigation",()=>{
  it.each([true,false])("finishes on the server after abort and stream cancellation, direct=%s",async direct=>{
    const claim=query({updated_at:version}), finish=query({updated_at:"later"});
    from.mockReturnValueOnce(claim).mockReturnValueOnce(finish);
    let release!:()=>void;
    const wait=new Promise<void>(r=>{release=r;});
    generate.mockImplementation(async function*(){
      yield {t:"status",v:"Reading"};
      await wait;
      yield {t:"action",label:"Open",href:"/studio/a"};
      yield {t:"text",v:"Saved. [[next: Edit | Done]]"};
    });
    const abort=new AbortController();
    const response=await POST(req(direct,abort.signal));
    const reader=response.body!.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toContain("accepted");
    expect(after).toHaveBeenCalledTimes(1);
    const row=claim.insert.mock.calls[0][0];
    expect(row.user_id).toBe(userId);
    expect(runningTurn(row.messages)?.id).toBe(turnId);
    expect(JSON.stringify(row)).not.toContain("PRIVATE CONTENT");
    abort.abort();
    const closed=reader.cancel();
    release();
    await after.mock.calls[0][0];
    await closed;
    expect(generate.mock.calls[0][0].signal.aborted).toBe(false);
    expect(generate).toHaveBeenCalledOnce();
    expect(finish.eq.mock.calls).toEqual([["id",turnId],["user_id",userId],["updated_at",version]]);
    expect(finish.update).toHaveBeenCalledOnce();
    const final=finish.update.mock.calls[0][0];
    expect(runningTurn(final.messages)).toBeNull();
    expect(final.messages[1]).toMatchObject({content:"Saved.",next:["Edit","Done"],actions:[{label:"Open",href:"/studio/a"}]});
    expect(from.mock.calls.every(([name])=>name===(direct?"fmg_sage_direct":"sage_conversations"))).toBe(true);
    if(direct){
      expect(final).not.toHaveProperty("search_text");
      expect(final.messages[1]).not.toHaveProperty("usageId");
      expect(JSON.stringify(log.mock.calls)).not.toContain(question);
    }else{
      expect(final.search_text).toContain("saved.");
      expect(final.messages[1].usageId).toBe("usage");
    }
  });
  it("rejects duplicate, stale or cross-account work before running the agent",async()=>{
    from.mockReturnValueOnce(query(null,{code:"23505"}));
    expect((await POST(req(true))).status).toBe(409);
    expect((await POST(req(false,undefined,{viewer:"other"}))).status).toBe(400);
    for(const data of [null,{messages:[],updated_at:"different"},{messages:[{running:{id:turnId,since:Date.now()}}],updated_at:version}]){
      from.mockReturnValueOnce(query(data));
      expect((await POST(req(true,undefined,{conversationId:turnId,version}))).status).toBe(409);
    }
    expect(generate).not.toHaveBeenCalled();
  });
  it("claims an existing version once, and doesn't resurrect a deleted conversation",async()=>{
    const prior=query({messages:[{role:"assistant",content:"Prior"}],updated_at:version});
    const update=query({updated_at:"2026-12-31T01:01:00Z"}),deleted=query(null);
    from.mockReturnValueOnce(prior).mockReturnValueOnce(update).mockReturnValueOnce(deleted);
    const run=await beginTurn({...start,conversationId:turnId,version});
    expect(update.eq).toHaveBeenCalledWith("updated_at",version);
    expect(update.update.mock.calls[0][0].messages[0].content).toBe("Prior");
    await expect(run.finish({role:"assistant",content:"Saved."})).resolves.toBeNull();
    expect(deleted.insert).not.toHaveBeenCalled();
    from.mockReturnValueOnce(prior).mockReturnValueOnce(query(null));
    await expect(beginTurn({...start,conversationId:turnId,version})).rejects.toThrow(TurnConflict);
  });
  it("keeps saved actions when the model or usage log fails instead of repeating work",async()=>{
    const finish=query({updated_at:"later"});
    from.mockReturnValueOnce(query({updated_at:version})).mockReturnValueOnce(finish);
    generate.mockImplementation(async function*(){
      yield {t:"action",label:"Draft",href:"/studio/a"};
      throw new Error("private");
    });
    log.mockRejectedValueOnce(new Error("offline"));
    const events=await (await POST(req(true))).text();
    expect(events).toContain('"t":"saved"');
    expect(events).not.toContain("private");
    const final=finish.update.mock.calls[0][0].messages[1];
    expect(final.content).toContain("before retrying");
    expect(final.actions[0].href).toBe("/studio/a");
    expect(generate).toHaveBeenCalledOnce();
  });
  it("restores only valid action links, photo briefs and the newest copy of a draft link",()=>{
    const reply=new TurnReply();
    for(const href of ["/studio/a?v=1","/api/write","//other","/studio/a?v=2"])
      reply.add({t:"action",label:"Open",href},false);
    const plan={title:"Pear",prompt:"Sink",ratio:"4:5" as const,refs:["pear"]};
    reply.add({t:"photo",plan},false);
    expect(reply.message()).toMatchObject({actions:[{href:"/studio/a?v=2"}],photo:plan});
  });
  it("explains timeouts without suggesting another automatic write",()=>{
    const messages=[{role:"assistant" as const,content:"",running:{id:turnId,since:100}}];
    expect(recoverMessages(messages,150)).toBe(messages);
    const result=recoverMessages(messages,100+TURN_STALE);
    expect(result[0].content).toContain("before retrying");
    expect(runningTurn(result)).toBeNull();
  });
});
