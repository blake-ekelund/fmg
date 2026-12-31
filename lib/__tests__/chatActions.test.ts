import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as act } from "@/app/api/chat/actions/route";
import { POST as chat } from "@/app/api/chat/route";
import { POST as task } from "@/app/api/chat/tasks/route";
import { GET as products } from "@/app/api/chat/products/route";
import { command, dateString, matchProducts, productUrl, cardPattern, scheduleFor } from "@/lib/chatActions";
import { fileInfo,folder,maxBytes,normalizedFile } from "@/lib/chatFiles";
import { verifiedFiles } from "@/lib/chatFilesServer";
import { typingTag,typingText } from "@/lib/chatTyping";
import { statusDetail,unreadChats } from "@/lib/chat";

const {auth,from,rpc,storage,info,upload}=vi.hoisted(()=>({
  auth:vi.fn(),from:vi.fn(),rpc:vi.fn(),storage:vi.fn(),info:vi.fn(),upload:vi.fn(),
}));
vi.mock("@/lib/email/server-auth",()=>({requireInternalUser:auth}));
vi.mock("@/lib/supabaseServer",()=>({supabaseServer:{from,rpc,storage:{from:storage}}}));
vi.mock("@/lib/assistant/brain",()=>({brainReference:async()=>""}));
const [me,other,room,id,key]=[1,2,3,4,5].map(n=>"127ece37-0b4d-4e2f-ae5b-2e189be486d"+n);
const req=(obj:object)=>new Request("https://test.example/api/chat",{method:"POST",body:JSON.stringify(obj)});
const action=(name:string,more:object={})=>act(req({room,message:1,action:name,...more}));
const direct={id:room,members:[me,other],kind:"direct"};
const original={id:1,author:me,sage:false,files:[]};
const cycle={frequency:"weekly" as const,weekday:1,day_rule:"first_business",month:1,due_days:2};
const one={id,name:"Review photos",description:"",priority:"Medium",mode:"once",due:"2029-09-04",owner:""};
function query(data:unknown,error:unknown=null) {
  const result={data,error};
  return {...result,select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),in:vi.fn().mockReturnThis(),
    range:vi.fn().mockReturnThis(),order:vi.fn().mockReturnThis(),gt:vi.fn().mockReturnThis(),
    insert:vi.fn().mockReturnThis(),delete:vi.fn().mockReturnThis(),update:vi.fn().mockReturnThis(),
    upsert:vi.fn().mockReturnThis(),maybeSingle:vi.fn().mockResolvedValue(result),single:vi.fn().mockResolvedValue(result)};
}
beforeEach(()=>{
  vi.resetAllMocks();
  auth.mockResolvedValue({id:me,access:"owner"});
  storage.mockReturnValue({info,createSignedUploadUrl:upload});
});
describe("quiet Chat and private availability",()=>{
  it("has no badge for read conversations and counts unread conversations once each",()=>{
    expect(unreadChats([])).toBe(0);
    expect(unreadChats([{unread:0}])).toBe(0);
    expect(unreadChats([{unread:4},{unread:0},{unread:2}])).toBe(2);
  });
  it("distinguishes disconnected staff from a persistent manual status",()=>{
    const p={id:me,name:"A",online:false};
    expect(statusDetail({...p,availability:"online"})).toBe("Offline");
    expect(statusDetail({...p,availability:"pto",note:"Travel"})).toBe("PTO · Travel");
  });
  it("changes only the caller's status and rejects invalid values",async()=>{
    const q=query(null);from.mockReturnValue(q);
    expect((await action("status",{person:other,availability:"busy",note:"Meeting",returnOn:""})).status).toBe(200);
    expect(q.upsert).toHaveBeenCalledWith(expect.objectContaining({person:me,availability:"busy"}),expect.anything());
    expect((await action("status",{availability:"invalid",note:""})).status).toBe(400);
    expect((await action("status",{availability:"away",note:"",returnOn:"2025-01-01"})).status).toBe(400);
  });
  it("keeps typing scoped to a single viewer, room and sender and never includes draft text",async()=>{
    const tag=await typingTag(key,room,me);
    expect(new Set([tag,await typingTag(id,room,me),await typingTag(key,other,me),await typingTag(key,room,other)]).size).toBe(4);
    expect(typingText(["A"])).toBe("A is typing…");
    const q=query([{signal:key}]);
    from.mockReturnValueOnce(query(direct)).mockReturnValueOnce(q);
    const send=vi.fn().mockResolvedValue({ok:true});
    vi.stubGlobal("fetch",send);
    try {
      expect((await chat(req({room,action:"typing",active:true,body:"private draft",actor:other}))).status).toBe(200);
      expect(q.in).toHaveBeenCalledWith("person",[other]);
      expect(JSON.parse(send.mock.calls[0][1].body).messages[0].payload).toEqual({tag,active:true,at:expect.any(Number)});
    } finally {vi.unstubAllGlobals();}
  });
});
describe("ownership, reactions and support boundaries",()=>{
  it("blocks all tools for nonstaff and isolates catalog access",async()=>{
    auth.mockResolvedValue({id:me,access:"rep"});
    expect((await action("upload")).status).toBe(403);
    expect((await task(req(one))).status).toBe(403);
    auth.mockResolvedValue({id:me,access:"marketing"});
    expect((await products(req({}))).status).toBe(403);
    expect(from).not.toHaveBeenCalled();
  });
  it("rejects another room across read signatures, reactions, uploads and edits",async()=>{
    from.mockImplementation(()=>query({...direct,members:[other,key]}));
    for(const name of ["react","open","upload","edit","delete"]) expect((await action(name)).status).toBe(403);
    expect((await chat(req({room,action:"typing",active:true}))).status).toBe(403);
    expect(storage).not.toHaveBeenCalled();expect(rpc).not.toHaveBeenCalled();
  });
  it("supports own reactions and only removes the caller’s reaction",async()=>{
    for(const active of [true,false]) {
      const q=query(null);
      from.mockReturnValueOnce(query(direct)).mockReturnValueOnce(query(original)).mockReturnValueOnce(q);
      expect((await action("react",{active,emoji:"👍",actor:other})).status).toBe(200);
      if(active) expect(q.insert).toHaveBeenCalledWith({message:1,actor:me,emoji:"👍"});
      else expect(q.eq).toHaveBeenCalledWith("actor",me);
    }
  });
  it("never edits another author or rewrites Sage as a person",async()=>{
    for(const [obj,name] of [[{author:other},"edit"],[{author:other},"delete"],[{author:me,sage:true},"edit"]] as const) {
      from.mockReturnValueOnce(query(direct)).mockReturnValueOnce(query(obj));
      expect((await action(name,{body:"text"})).status).toBe(403);
    }
    expect(rpc).not.toHaveBeenCalled();
  });
  it("sends only the caller's own deletion to the atomic procedure",async()=>{
    from.mockReturnValueOnce(query(direct)).mockReturnValueOnce(query(original));
    rpc.mockResolvedValue({data:true});
    expect((await action("delete",{actor:other})).status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("fmg_chat_delete",{p_actor:me,p_room:room,p_id:1});
  });
  it("keeps sent customer replies intact even for their author",async()=>{
    for(const name of ["edit","delete","open"]) {
      from.mockReturnValueOnce(query({status:"human"})).mockReturnValueOnce(query({role:"agent",author_id:me}));
      expect((await action(name,{room:null,ticket:room,message:id})).status).toBe(403);
    }
  });
});
describe("private attachments",()=>{
  const prefix=folder({room},me,id);
  const file={name:"sheet.pdf",size:42,path:prefix+key+".pdf",type:"application/pdf"};
  it("rejects unsupported files, bad sizes, double extensions and other messages",()=>{
    expect(fileInfo("movie.mov",maxBytes)?.type).toBe("video/quicktime");
    expect(fileInfo("photo.jpg",maxBytes+1)).toBeNull();
    expect(fileInfo("photo.jpg.html",10)).toBeNull();
    expect(normalizedFile(file,prefix)).toEqual(file);
    expect(normalizedFile(file,folder({ticket:room},me,id))).toBeNull();
    expect(normalizedFile(file,folder({room},other,id))).toBeNull();
    expect(normalizedFile({...file,path:prefix+key+".pdf.jpg"},prefix)).toBeNull();
  });
  it("only authorizes stored metadata and never trusts supplied MIME or size",async()=>{
    info.mockResolvedValue({data:{size:42,contentType:file.type}});
    expect(await verifiedFiles([{...file,type:"text/html"}],{room},me,id)).toEqual([file]);
    expect(await verifiedFiles([{...file,size:80}],{room},me,id)).toBeNull();
    expect(await verifiedFiles([file,file],{room},me,id)).toBeNull();
    expect(await verifiedFiles([file],{room},me,other)).toBeNull();
  });
  it("accepts an attachment without requiring a caption",async()=>{
    info.mockResolvedValue({data:{size:42,contentType:file.type}});
    const msg=query({id:1});
    from.mockReturnValueOnce(query(direct)).mockReturnValueOnce(msg);
    expect((await chat(req({room,action:"send",requestId:id,files:[file]}))).status).toBe(200);
    expect(msg.insert).toHaveBeenCalledWith(expect.objectContaining({body:"Shared a file",files:[file]}));
  });
});
describe("catalog and task commands",()=>{
  it("matches a SKU or description, recognizes only leading commands and exact FMG URLs",()=>{
    const p={name:"Wash",part:"102-00-07",fragrance:"Agave Pear",brand:"NI",size:"12 oz",description:"cleansing lather"};
    const list=[p,{...p,part:"101-00-07",description:""}];
    for (const search of ["sku/102-00-07/description","1020007","agave lather"]) expect(matchProducts(list,search)[0]).toEqual(p);
    expect(command("/product/102-00-07")?.text).toBe("102-00-07");
    expect(command("Review /task something")).toBeNull();
    expect(command("/schedule Review")?.type).toBe("schedule");
    expect(command("/task Review")?.text).toBe("Review");
    expect(("see "+productUrl(p.part)).match(cardPattern)).toHaveLength(1);
    expect(("https://fake.example/"+productUrl(p.part)).match(cardPattern)).toBeNull();
  });
  it("resolves the selected teammate and creates a one-time task once",async()=>{
    const tasks=query(null);
    from.mockReturnValueOnce(query({first_name:"Teammate",access:"admin"})).mockReturnValueOnce(tasks);
    expect((await task(req({...one,owner:other}))).status).toBe(200);
    expect(tasks.insert).toHaveBeenCalledWith(expect.objectContaining({owner:"Teammate",created_by:me,due_date:one.due,status:"todo"}));
    expect(tasks.insert).toHaveBeenCalledTimes(1);
  });
  it("rejects invalid dates and computes the first run inclusively",()=>{
    expect(dateString("2027-02-29")).toBe(false);
    expect(scheduleFor(cycle,"2027-01-04","2027-01-03")).toMatchObject({first:"2027-01-04",due:"2027-01-06"});
    expect(scheduleFor({...cycle,weekday:8},"2027-01-04","2027-01-03")).toBeNull();
    expect(scheduleFor(cycle,"2027-01-03","2027-01-03")).toBeNull();
  });
  it("leaves creation of the first task to the daily scheduler",async()=>{
    const q=query(null);from.mockReturnValue(q);
    const resp=await task(req({...one,mode:"repeat",rule:cycle,start:"2090-01-01"}));
    expect(resp.status).toBe(200);
    expect(from.mock.calls).toEqual([["recurring_tasks"]]);
    expect(q.insert).toHaveBeenCalledWith(expect.objectContaining({starts_on:"2090-01-01",frequency:"weekly",due_days:2,active:true}));
  });
});
