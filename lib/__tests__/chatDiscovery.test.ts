import {beforeEach,describe,expect,it,vi} from "vitest";
import {GET as history,POST as chat} from "@/app/api/chat/route";
import {POST as find} from "@/app/api/chat/find/route";
import {POST as act} from "@/app/api/chat/actions/route";
import {POST as project} from "@/app/api/chat/projects/route";
import {canReadRoom,directPeer,roomTitle,type Room} from "@/lib/chat";
import {destination,permalink,mentionAt,mentionChoices} from "@/lib/chatDiscovery";
import {parseDesign,reviewProblem} from "@/lib/studio/design";
import {blankDraft,projectSearch,reviewText,studioDesign,suggestedCount,suggestedReviewer,
  suggestsProject,validDraft,type Source} from "@/lib/chatProject";

const {from,rpc,auth,sourceFor,buildProject}=vi.hoisted(()=>({
  from:vi.fn(),rpc:vi.fn(),auth:vi.fn(),sourceFor:vi.fn(),buildProject:vi.fn(),
}));
vi.mock("@/lib/email/server-auth",()=>({requireInternalUser:auth}));
vi.mock("@/lib/supabaseServer",()=>({supabaseServer:{from,rpc}}));
vi.mock("@/lib/assistant/brain",()=>({brainReference:async()=>""}));
vi.mock("@/lib/chatProjectServer",()=>({sourceFor,buildProject}));

const [me,other,room,id]=[1,2,3,4].map(n=>"aadd0469-812e-4d74-b340-06aa17923a8"+n);
const people=[{id:me,name:"Blake",online:true},{id:other,name:"Brooke",online:false}];
const self:Room={id:room,kind:"direct",members:[me],title:"",description:"",unread:0,last:null};
const req=(obj:object)=>new Request("https://example.test/api/chat",{method:"POST",body:JSON.stringify(obj)});
function query(data:unknown,error:unknown=null){
  const result={data,error};
  const chain=()=>vi.fn().mockReturnThis();
  return {...result,select:chain(),eq:chain(),insert:chain(),delete:chain(),update:chain(),order:chain(),limit:chain(),
    maybeSingle:vi.fn().mockResolvedValue(result),single:vi.fn().mockResolvedValue(result)};
}
beforeEach(()=>{
  vi.resetAllMocks();
  auth.mockResolvedValue({id:me,access:"owner"});
});

describe("personal chat",()=>{
  const create={action:"create",kind:"personal",requestId:id,members:[],actor:other};
  it("opens only the signed-in person's notebook and shows it as My chat",async()=>{
    const q=query({id:room});
    from.mockReturnValue(q);rpc.mockResolvedValue({data:{people}});
    expect(await (await chat(req(create))).json()).toEqual({id:room});
    expect(q.insert).toHaveBeenCalledWith(expect.objectContaining({creator:me,members:[me],kind:"direct"}));
    expect(directPeer(self,me)).toBe(me);
    expect(roomTitle(self,{me,people,rooms:[self],signal:id})).toBe("My chat");
    expect(canReadRoom(self,other)).toBe(false);
  });
  it("resolves concurrent opens to one exact member set, never a two-person DM",async()=>{
    const prior=query({id:room});
    from.mockReturnValueOnce(query(null,{code:"23505"})).mockReturnValueOnce(prior);
    rpc.mockResolvedValue({data:{people}});
    expect(await (await chat(req(create))).json()).toEqual({id:room});
    expect(prior.eq).toHaveBeenCalledWith("members","{"+me+"}");
  });
  it("rejects extra members and read attempts by other staff",async()=>{
    expect((await chat(req({...create,members:[other]}))).status).toBe(403);
    expect(from).not.toHaveBeenCalled();
    auth.mockResolvedValue({id:other,access:"admin"});from.mockReturnValue(query(self));
    expect((await history(new Request("https://example.test/api/chat?room="+room+"&thread=4"))).status).toBe(403);
    for(const action of ["pin","save"])expect((await act(req({action,room,message:4,active:true}))).status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("finding messages",()=>{
  it("limits mention choices to participants and ignores email addresses",()=>{
    expect(mentionAt("hey @Bro",8)).toEqual({start:4,end:8,word:"bro"});
    expect(mentionAt("hello@Bro",9)).toBeNull();
    expect(mentionChoices(people,self,"bro")).toEqual([]);
    expect(mentionChoices(people,{...self,kind:"board"},"Bro")).toEqual([people[1]]);
  });
  it("accepts one valid conversation and its respective message format",()=>{
    for(const [scope,message] of [[{room},3],[{ticket:room},id]] as const){
      const link=new URL(permalink(scope,message),"https://example.test");
      expect(destination(link.searchParams)).toMatchObject({id:room,focus:message});
    }
    expect(destination(new URLSearchParams({ticket:room,room,message:"1"}))).toBeNull();
    expect(destination(new URLSearchParams({room,message:"-3"}))).toBeNull();
  });
  it("uses the real viewer and validates all filters before querying",async()=>{
    const body={view:"search",q:" 1020007 ",scope:room,author:other,actor:other};
    for(const patch of [{view:"constructor"},{before:"bad"},{scope:"x"},{q:"a".repeat(161)}])
      expect((await find(req({...body,...patch}))).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValue({data:Array.from({length:41},(_,key)=>({key}))});
    const response=await find(req(body));
    expect(rpc).toHaveBeenCalledWith("fmg_chat_find",expect.objectContaining({
      p_actor:me,p_scope:room,p_query:"1020007",p_author:other,p_view:"search",
    }));
    const data=await response.json();
    expect(data.more).toBe(true);expect(data.hits).toHaveLength(40);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
  });
  it("only removes the viewer's save and permits a shared pin within the room",async()=>{
    for(const action of ["save","pin"]){
      const marks=query(null);
      from.mockReturnValueOnce(query(self)).mockReturnValueOnce(query({id:9})).mockReturnValueOnce(marks);
      expect((await act(req({room,message:9,action,active:false,actor:other}))).status).toBe(200);
      expect(marks.eq).toHaveBeenCalledWith("kind",action);
      expect(marks.eq).not.toHaveBeenCalledWith("actor",other);
      if(action==="save")expect(marks.eq).toHaveBeenCalledWith("actor",me);
    }
  });
  it("looks up the requested discussion only after checking membership",async()=>{
    from.mockReturnValue(query(self));rpc.mockResolvedValue({data:[]});
    expect((await history(new Request("https://example.test/api/chat?room="+room+"&thread=6"))).status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("fmg_chat_thread",{p_actor:me,p_room:room,p_message:6});
  });
});

describe("Sage product projects",()=>{
  const part="102-00-07";
  const source:Source={part,brand:"NI",name:"Agave Pear wash",size:"12 oz",current:"",guidance:[],
    refs:[{path:"front.jpg",label:"front",url:"https://example.test/front.jpg"}]};
  const draft={...blankDraft,title:"Pear",copy:"New copy",photos:["front.jpg"],prompt:"Morning light",count:5,reviewer:other};
  const save={room,actor:other,part,action:"save",draft,id,revision:0};
  it("hands Studio a valid draft with an editable image count and the selected product reference",()=>{
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL","https://example.test");
    try{
      const url="https://example.test/storage/v1/object/public/media-kit/front.jpg";
      const design=studioDesign(draft,{...source,refs:[{...source.refs[0],url}]});
      const result=parseDesign(design);
      expect(result).toMatchObject({imageCount:5,ratio:draft.ratio,blocks:[{image:url}]});
      expect(result.brief).toContain(draft.copy);
      expect(reviewProblem(result)).toBe("");
      expect(()=>parseDesign({...design,imageCount:11})).toThrow();
    }finally{vi.unstubAllEnvs();}
  });
  it("interprets the Agave Pear request and carries the brief through to review",()=>{
    const text="@Sage, take the Agave Pear hand wash, generate five lifestyle images using our approved brand direction, rewrite the product description, and prepare a review task for Brooke.";
    expect(suggestsProject(text)).toBe(true);
    expect(suggestedCount(text)).toBe(5);
    expect(suggestedReviewer(text,people)).toBe(other);
    expect(suggestedReviewer("Blake and Brooke",people)).toBe("");
    expect(projectSearch(text,[{...source,description:"",fragrance:"Agave Pear"}])).toBe("Agave Pear wash");
    expect(studioDesign(draft,source)).toMatchObject({brand:"NI",copy:draft.prompt,blocks:[{image:source.refs[0].url}]});
    const task=reviewText(draft,source,id);
    for(const part of ["102-00-07","/studio/"+id,"5 requested",draft.copy,draft.prompt])expect(task).toContain(part);
  });
  it("rejects invalid batches, unlinked references and duplicate selections",()=>{
    expect(validDraft(draft,source)).toBe(true);
    for(const patch of [{count:11},{count:0},{photos:["another.jpg"]},{photos:["front.jpg","front.jpg"]}])
      expect(validDraft({...draft,...patch},source)).toBe(false);
  });
  it("blocks nonstaff, missing product permissions, and private rooms",async()=>{
    for(const access of ["rep","marketing","user"]){
      auth.mockResolvedValue({id:me,access});
      expect((await project(req(save))).status).toBe(403);
    }
    expect(from).not.toHaveBeenCalled();
    auth.mockResolvedValue({id:me,access:"owner"});const q=query(null);from.mockReturnValue(q);
    expect((await project(req(save))).status).toBe(403);
    expect(q.eq).toHaveBeenCalledWith("kind","board");expect(sourceFor).not.toHaveBeenCalled();
  });
  it("saves only a private draft without calling a model, posting, or assigning work",async()=>{
    const drafts=query({id,revision:1,draft});
    from.mockReturnValueOnce(query({id:room})).mockReturnValueOnce(drafts);sourceFor.mockResolvedValue({source});
    expect((await project(req(save))).status).toBe(200);
    expect(from.mock.calls).toEqual([["fmg_chat_rooms"],["fmg_chat_projects"]]);
    expect(drafts.insert).toHaveBeenCalledWith(expect.objectContaining({id,room_id:room,actor:me,draft,revision:1}));
    expect(rpc).not.toHaveBeenCalled();expect(buildProject).not.toHaveBeenCalled();
  });
  it("rejects stale edits before reserving or generating another draft",async()=>{
    const prior=query({revision:2});from.mockReturnValueOnce(query({id:room})).mockReturnValueOnce(prior);
    sourceFor.mockResolvedValue({source});
    expect((await project(req({...save,action:"draft",revision:1}))).status).toBe(409);
    expect(prior.eq).toHaveBeenCalledWith("actor",me);
    expect(rpc).not.toHaveBeenCalled();expect(buildProject).not.toHaveBeenCalled();
  });
});
