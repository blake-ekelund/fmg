import {beforeEach,describe,expect,it,vi} from "vitest";
import {GET,POST} from "@/app/api/projects/route";
import {progress,validateChange,waiting,type Task} from "@/lib/projects/model";
import {projectRead,projectWrite} from "@/lib/projects/tools";
import {directTools} from "@/lib/assistant/direct";
import {canOpenPath} from "@/components/navConfig";
import {destination} from "@/lib/chatDiscovery";

const {auth,from,rpc}=vi.hoisted(()=>({auth:vi.fn(),from:vi.fn(),rpc:vi.fn()}));
vi.mock("@/lib/email/server-auth",()=>({requireInternalUser:auth}));
vi.mock("@/lib/supabaseServer",()=>({supabaseServer:{from,rpc}}));
const [viewer,pid,tid,other]=[1,2,3,4].map(i=>"a671ec98-3947-448e-99ef-51dd0000000"+i);
const ctx={userId:viewer,role:"owner" as const,origin:"https://example.test",authorization:""};
const req=(body?:object,query="")=>new Request(ctx.origin+"/api/projects"+query,{method:body?"POST":"GET",body:body?JSON.stringify(body):undefined});
const read=(id=pid)=>GET(req(undefined,"?id="+id));
function query(data:unknown){
  const next=()=>vi.fn().mockReturnThis();
  return {data,error:null,select:next(),not:next(),order:next(),limit:next(),eq:next(),delete:next(),lt:next(),insert:next(),
    single:vi.fn().mockResolvedValue({data:{id:other,expires_at:"2031-01-01"}})};
}
beforeEach(()=>{
  vi.resetAllMocks();auth.mockResolvedValue({id:viewer,access:"owner"});rpc.mockResolvedValue({data:pid});
  const tables:Record<string,unknown>={
    profiles:[{id:viewer,first_name:"Alex",access:"owner"},{id:other,first_name:"Pat",access:"rep"}],
    fmg_projects:[{id:pid,name:"Launch",brief:"New scent",revision:1}],
    fmg_project_tasks:[{task_id:tid,project_id:pid}],tasks:[{id:tid,name:"Packaging",completed:true,owner:"Alex"}],
    fmg_project_designs:[{design_id:other,project_id:pid}],fmg_studio_cards:[{id:other,stage:"review",revision:3}],
  };
  from.mockImplementation(name=>query(tables[name]??[]));
});
describe("shared Projects",()=>{
  it("requires staff for reads and writes",async()=>{
    auth.mockResolvedValueOnce(null).mockResolvedValueOnce({id:viewer,access:"rep"});
    expect((await read()).status).toBe(401);
    expect((await POST(req({action:"create",name:"Hello"}))).status).toBe(403);
    expect(from).not.toHaveBeenCalled();
    expect(canOpenPath("rep","/projects/"+pid)).toBe(false);
  });
  it("resolves the same task and latest Studio revision",async()=>{
    const w=await (await read()).json();
    expect(w.tasks[0]).toMatchObject({id:tid,status:"done",project_id:pid});
    expect(w.designs[0]).toMatchObject({id:other,stage:"review",revision:3,project_id:pid});
    expect(w.owners).toEqual(["Alex"]);
    const report=await projectRead.run({project_id:pid},ctx);
    expect(report.result).toMatchObject({projects:[{id:pid,progress:{percent:100},inReview:1}]});
  });
  it("does not query or allow linking Studio designs for operations",async()=>{
    auth.mockResolvedValue({id:viewer,access:"operations"});
    const w=await (await read()).json();
    expect(w.studio).toBe(false);expect(w.designs).toEqual([]);
    expect(from).not.toHaveBeenCalledWith("fmg_studio_cards");
    expect((await POST(req({action:"link_design",project_id:pid,design_id:other}))).status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("uses session attribution and an atomic task bundle",async()=>{
    const r=await POST(req({action:"create",name:" Launch ",actor:other,sage:true,tasks:[{name:"Draft",owner:"alex",completed:true}]}));
    expect(r.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("fmg_project_change",{p_actor:viewer,p_sage:false,p_data:{action:"create",name:"Launch",
      tasks:[{name:"Draft",owner:"Alex",description:null,priority:"Medium",due_date:null}]}});
  });
  it.each([{action:"create",name:"  "},{action:"edit",project_id:pid,status:"done"},
    {action:"create",name:"A",tasks:[{name:"One",owner:"Pat"}]},
    {action:"create",name:"A",due_date:"2027-02-30"},{action:"delete",project_id:pid},
    {action:"task_status",project_id:pid,task_id:tid,task_status:"approved"}])("rejects invalid fields %#",input=>{
    expect(()=>validateChange(input,["Alex"],true)).toThrow();
  });
  it("keeps project writes in private Chat pending human review",async()=>{
    const tools=directTools([projectRead,projectWrite]);
    expect(tools[0]).toBe(projectRead);
    const proposal=await tools[1].run({action:"create",name:"Review me"},{...ctx,direct:true});
    expect(proposal.result).toMatchObject({pending:true});
    expect(rpc).not.toHaveBeenCalled();
    const saved=await projectWrite.run({action:"create",name:"Review me"},ctx);
    expect(saved.action).toMatchObject({href:"/projects/"+pid});
    expect(rpc).toHaveBeenCalledWith("fmg_project_change",expect.objectContaining({p_sage:true,p_actor:viewer}));
  });
  it("tracks dependencies as the original task changes and resolves board deep links",()=>{
    const tasks=[{id:tid,completed:false},{id:other,blocked_by:tid,completed:false}] as Task[];
    expect(waiting(tasks[1],tasks)).toBe(true);
    tasks[0].completed=true;
    expect(waiting(tasks[1],tasks)).toBe(false);
    expect(progress(tasks)).toEqual({done:1,total:2,percent:50});
    expect(destination(new URLSearchParams({room:pid}))).toEqual({type:"room",id:pid});
  });
});
