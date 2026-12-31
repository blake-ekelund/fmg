import {afterEach, describe, expect, it, vi} from "vitest";
import {emailRoute} from "@/lib/assistant/emailRoute";
import {streamHelpAnswer, type HelpChatMessage, type HelpEvent} from "@/lib/assistant/helpAgent";
import type {HelpTool} from "@/lib/assistant/helpTools";

const {stream,run}=vi.hoisted(()=>({stream:vi.fn(),run:vi.fn()}));
vi.mock("@anthropic-ai/sdk",()=>({default:class {messages={stream}}}));
vi.mock("@/lib/supabaseServer",()=>({supabaseServer:{}}));
vi.mock("@/lib/assistant/brain",()=>({brainReference:async()=>""}));
vi.mock("@/lib/assistant/sageMemory",()=>({listConversations:async()=>({items:[]})}));
vi.mock("@/lib/assistant/toolRules",()=>({withToolRules:async (t:HelpTool[])=>t}));
vi.mock("@/lib/help",()=>({guideForPath:()=>null,guideForRole:()=>[],sitemapForRole:()=>""}));
vi.mock("@/lib/assistant/helpTools",()=>({toolsForRole:()=>available,runHelpTool:run,toolStatus:()=>"Working"}));

const names=["studio","create_email_template","update_email_template","create_email_sequence","create_email_automation"];
const available:HelpTool[]=names.map(name=>({
  def:{name,input_schema:{type:"object"}},page:"*",status:"",run:async()=>({result:{}}),
}));
const user=(content:string):HelpChatMessage=>({role:"user",content});
const conversation:HelpChatMessage[]=[
  "Create a new email for NI","Who's it for?","Shoppers","What's it about?","Holiday",
  "Any offer to include?","No offer","Which products should it feature?","Best sellers",
  "New Year winter skin care, no discount, five best sellers. Build it?","Build it",
].map((content,i)=>({role:i%2?"assistant":"user",content}));

function round(input?:Record<string,unknown>){
  const block={type:"tool_use",name:"studio",input,id:"tool-"+input?.action};
  return {
    async *[Symbol.asyncIterator](){
      if(!input)return;
      yield {type:"content_block_start",index:0,content_block:block};
      const raw=JSON.stringify(input);
      for(let i=0;i<raw.length;i+=17)
        yield {type:"content_block_delta",index:0,delta:{type:"input_json_delta",partial_json:raw.slice(i,i+17)}};
    },
    finalMessage:async()=>({stop_reason:input?"tool_use":"end_turn",content:input?[block]:[]}),
  };
}

afterEach(()=>{vi.unstubAllEnvs();vi.clearAllMocks()});
describe("Studio social destination",()=>{
  const tools=[...available,{...available[0],def:{...available[0].def,name:"create_social_post"}}];
  it.each(["Create a new social post","Instagram carousel","Facebook post","Plan a reel"])("routes %s through Studio",request=>{
    const result=emailRoute(tools,"/marketing/social",[user(request),user("Build it")]);
    expect(result.creative).toBe(true);
    expect(result.tools.some(t=>t.def.name==="create_social_post")).toBe(false);
  });
  it("keeps the original writer on explicit request and for users without Studio access",()=>{
    const legacy=user("Use the original Social Media editor");
    expect(emailRoute(tools,"/",[legacy,user("Build it")]).useStudioSocial).toBe(false);
    expect(emailRoute(tools,"/",[legacy,user("Create another Instagram post")]).useStudioSocial).toBe(true);
    expect(emailRoute(tools.slice(1),"/studio",[user("Create a social post")]).tools).toEqual(tools.slice(1));
  });
});
describe("Studio blog destination",()=>{
  const tools=[...available,{...available[0],def:{...available[0].def,name:"create_blog_post"}}];
  const route=(...prompts:string[])=>emailRoute(tools,"/marketing/blog",prompts.map(user));
  it.each(["Write three blog posts","Draft an NI article","New journal entry","Create a Sassy character story"])("picks Studio even on the Blog page for %s",prompt=>{
    const r=route(prompt,"Build it");
    expect(r.creative).toBe(true);
    expect(r.tools.map(t=>t.def.name)).not.toContain("create_blog_post");
  });
  it("keeps deliberate Blog Posts creation separate from email opt-ins",()=>{
    const legacy="Use the old Blog editor";
    expect(route(legacy,"Build it")).toMatchObject({useStudioBlog:false,useStudio:true});
    expect(route("Save this to Blog Posts").useStudioBlog).toBe(false);
    expect(route("Use the original Blog editor instead of Studio").useStudioBlog).toBe(false);
    expect(route(legacy,"Create another blog for Sassy").useStudioBlog).toBe(true);
    expect(route("Don't use Blog Posts").useStudioBlog).toBe(true);
    expect(route("Why did it go to Blog Posts?").useStudioBlog).toBe(true);
    expect(route("Use email Templates").useStudioBlog).toBe(true);
    expect(emailRoute(tools.slice(1),"/chat",[user("New blog")]).tools).toEqual(tools.slice(1));
  });
  it.each([false,true])("passes both brand skills and streams public paragraphs only (DM %s)",async direct=>{
    vi.stubEnv("ANTHROPIC_API_KEY","fixture");
    const design={kind:"blog",brand:direct?"Sassy":"NI",name:"December",headline:"Sink",copy:"The tap drips.",
      brief:"private",article:{checks:"private",sources:[{url:"https://example.org",support:"private"}]},
      blocks:[{type:"heading",text:"Before dinner"},{type:"text",text:"Try the towel."}]};
    stream.mockReturnValueOnce(round({action:"create",design})).mockReturnValueOnce(round());
    run.mockResolvedValueOnce({result:{},action:{label:"Open",href:"/studio/test"}});
    const events:HelpEvent[]=[];
    for await(const ev of streamHelpAnswer({role:"owner",userId:"fixture",origin:"https://test.invalid",authorization:"",direct},
        direct?"/chat":"/dashboard",[user("Draft a blog post"),user("Build it")]))events.push(ev);
    const request=stream.mock.calls[0][0];
    expect(request.system[0].text).toContain("Natural Inspirations journal");
    expect(request.system[0].text).toContain("SASSY • Sassy+Co");
    expect(request.system[0].text).not.toContain("create_blog_post");
    const previews=events.flatMap(e=>e.t==="studio-email" && e.v.step==="preview"?[e.v.design]:[]);
    expect(previews.map(d=>d.blocks.length)).toEqual([0,1,2]);
    expect(JSON.stringify(previews)).not.toContain("private");
  });
});
describe("Sage standalone email destination",()=>{
  it.each(["/dashboard","/chat","/studio","/templates","/tasks"])("keeps the short replies on %s in Studio",path=>{
    const route=emailRoute(available,path,conversation);
    expect(route.creative).toBe(true);
    expect(route.tools.map(t=>t.def.name)).toEqual(names.filter(n=>n!=="create_email_template"));
  });
  it("retains explicit Templates creation for that brief, never grants Studio access",()=>{
    const legacy=user("Save this email in Email Templates");
    expect(emailRoute(available,"/",[legacy,user("Build it")]).useStudio).toBe(false);
    expect(emailRoute(available,"/",[legacy,...conversation]).useStudio).toBe(true);
    expect(emailRoute(available,"/",[legacy,user("Use Studio instead")]).useStudio).toBe(true);
    expect(emailRoute(available,"/",[user("Don't use Templates")]).useStudio).toBe(true);
    expect(emailRoute(available,"/",[{role:"assistant",content:"Save it in Templates?"},user("Build it")]).useStudio).toBe(true);
    const limited=available.slice(1);
    expect(emailRoute(limited,"/studio",conversation)).toMatchObject({useStudio:false,creative:false,tools:limited});
  });
  it.each([false,true])("streams completed blocks from the agent and offers only the Studio writer (DM %s)",async direct=>{
    vi.stubEnv("ANTHROPIC_API_KEY","fixture");
    const design={kind:"email",brand:"NI",name:"Winter",audience:"d2c",headline:"January",copy:"A quiet start",
      blocks:[{type:"hero",text:"Winter rituals"},{type:"text",text:"Five favourites"}]};
    stream.mockReturnValueOnce(round({action:"products",brand:"NI",products:["Body Butter"]}))
      .mockReturnValueOnce(round({action:"create",design})).mockReturnValueOnce(round());
    const action=direct?{label:"Review",review:{id:"test",details:{design},expires:"later"}}:{label:"Open in Studio",href:"/studio/test"};
    run.mockResolvedValueOnce({result:{found:[]}}).mockResolvedValueOnce({result:{},action});
    const events:HelpEvent[]=[];
    for await(const ev of streamHelpAnswer({role:"owner",userId:"fixture",origin:"https://test.invalid",authorization:"",direct},
        direct?"/chat":"/dashboard",conversation))events.push(ev);
    expect(stream).toHaveBeenCalledTimes(3);
    for(const [request] of stream.mock.calls){
      expect(request.tools.map((t:{name:string})=>t.name)).toEqual(names.filter(n=>n!=="create_email_template"));
      expect(request.system[0].text).toContain("STUDIO EMAIL DESIGN");
      expect(request.system[0].text).not.toContain("create_email_template");
      expect(request.max_tokens).toBe(8192);
    }
    expect(events.flatMap(e=>e.t!=="studio-email"?[]:[e.v.step==="preview"?e.v.design.blocks.length:e.v.step])).toEqual(["lookup",0,1,2]);
    expect(events.filter(e=>e.t==="action")).toEqual([{t:"action",...action}]);
    expect(run.mock.calls.map(([,name,input])=>[name,input.action])).toEqual([["studio","products"],["studio","create"]]);
  });
});
