import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { streamChatAnswer, streamHelpAnswer, type HelpEvent } from "@/lib/assistant/helpAgent";
import { updateWork, watchSocial, type WorkState } from "@/lib/assistant/work";
import { SocialWork } from "@/lib/studio/socialWork";
import { referenceText } from "@/lib/assistant/brain";
import { artworkFor } from "@/lib/assistant/artworkSkills";
import type { HelpTool } from "@/lib/assistant/helpTools";

const {stream,run,select}=vi.hoisted(()=>({stream:vi.fn(),run:vi.fn(),select:vi.fn()}));
vi.mock("@anthropic-ai/sdk",()=>({default:class {messages={stream}}}));
vi.mock("@/lib/supabaseServer",()=>({supabaseServer:{from:()=>({select})}}));
vi.mock("@/lib/assistant/sageMemory",()=>({listConversations:async()=>({items:[]})}));
vi.mock("@/lib/assistant/toolRules",()=>({withToolRules:async(t:HelpTool[])=>t}));
vi.mock("@/lib/help",()=>({guideForPath:()=>null,guideForRole:()=>[],sitemapForRole:()=>""}));
vi.mock("@/lib/assistant/helpTools",()=>({toolsForRole:()=>available,runHelpTool:run,toolStatus:()=>"Working"}));
const available:HelpTool[]=["studio","find_images"].map(name=>({
  def:{name,input_schema:{type:"object"}},page:"*",status:"",run:async()=>({result:{}})
}));
const call=(input:Record<string,unknown>,name="studio")=>({type:"tool_use",name,input,id:name});
function round(...blocks:ReturnType<typeof call>[]){
  return {
    async *[Symbol.asyncIterator](){
      for(const [index,content_block] of blocks.entries()){
        yield {type:"content_block_start",index,content_block};
        const raw=JSON.stringify(content_block.input);
        for(let i=0;i<raw.length;i+=13)yield {type:"content_block_delta",index,delta:{type:"input_json_delta",partial_json:raw.slice(i,i+13)}};
      }
    },
    finalMessage:async()=>({stop_reason:blocks.length?"tool_use":"end_turn",content:blocks})
  };
}
const photo="https://test.invalid/storage/v1/object/public/media-kit/pear.jpg";
const post={kind:"social",brand:"NI",name:"Sink",socialMode:"feed",brief:"PRIVATE BRIEF",
  copy:"A quiet moment. #sink #pear #handwash",facebook:"A quiet moment by the kitchen sink.",
  blocks:[{type:"slide",layout:"photo",image:photo,alt:"Bottle",origin:"original"}]};
const write=call({action:"create",socialRule:"Skip exclamation marks.",socialEdit:"The opener uses a period.",design:post});
const brief="Make me a new social media post for D2C for NI";
async function collect(direct=true,content=brief){
  const events:HelpEvent[]=[];
  let state:WorkState|undefined;
  for await(const e of streamHelpAnswer({role:"owner",userId:"user",direct,origin:"https://test.invalid",authorization:"secret"},
    direct?"/chat":"/studio",[{role:"user",content}])){
    events.push(e);
    if(e.t==="work")state=updateWork(state,e.v);
  }
  return {events,state,updates:events.flatMap(e=>e.t==="work"?[e.v]:[])};
}
beforeEach(()=>{
  vi.stubEnv("ANTHROPIC_API_KEY","fixture");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL","https://test.invalid");
  select.mockImplementation(()=>({not:()=>({abortSignal:async()=>({data:[]})})}));
});
afterEach(()=>{vi.unstubAllEnvs();vi.resetAllMocks()});
describe("Social drafting",()=>{
  it.each([true,false])("works without a viewer, sends only the result and performs one write (direct %s)",async direct=>{
    stream.mockReturnValueOnce(round(call({action:"products",brand:"NI",products:["Pear"]})))
      .mockReturnValueOnce(round(write,write));
    const action=direct?{label:"Review",review:{id:"proposal",details:{design:post},expires:"later"}}:{label:"Open",href:"/studio/test"};
    run.mockResolvedValueOnce({result:{found:[{name:"Pear",url:photo}]}}).mockResolvedValueOnce({result:{},action});
    const events=[];
    for await(const event of streamChatAnswer({role:"owner",userId:"fixture",direct,origin:"https://test.invalid",authorization:""},
      direct?"/chat":"/studio",[{role:"user",content:brief}]))events.push(event);
    expect(run).toHaveBeenCalledTimes(2);
    expect(events.every(e=>["action","text","status"].includes(e.t))).toBe(true);
    expect(events.filter(e=>e.t==="action")).toEqual([{t:"action",...action}]);
    expect(events.at(-1)).toMatchObject({t:"text",v:expect.stringContaining(direct?"private draft":"Saved")});
  });
  it("reopens a private Chat follow-up, selects the saved brand and edits in place without a proposal",async()=>{
    const id="b11a807a-c309-49a0-acfe-e55800c6dec4";
    stream.mockReturnValueOnce(round(call({action:"revise",blockEdits:[{number:1,alt:"Agave Pear hand wash"}]})));
    run.mockResolvedValueOnce({result:{id,revision:3,design:post}})
      .mockResolvedValueOnce({result:{id,revision:4},action:{label:"Open",href:"/studio/"+id}});
    const events=[];
    for await(const e of streamChatAnswer({role:"owner",userId:"user",direct:true,origin:"https://test.invalid",authorization:""},
      "/chat",[{role:"user",content:"Earlier Sassy task"},{role:"assistant",content:"Saved.\n\n[Shown: Open → /studio/"+id+"]"},
      {role:"user",content:"Update the alt text on slide 1"}]))events.push(e);
    expect(run.mock.calls.map(c=>c[2])).toEqual([{action:"read",id},{action:"revise",id,revision:3,
      design:{blocks:[{...post.blocks[0],alt:"Agave Pear hand wash"}]}}]);
    const system=JSON.stringify(stream.mock.calls[0][0].system);
    expect(system).toContain("Natural Inspirations · Social");
    expect(system).not.toContain("Sassy+Co · Social");
    expect(system).not.toContain("PRIVATE BRIEF");
    expect(events.at(-1)).toMatchObject({t:"text",v:expect.stringContaining("Saved")});
  });
  it("retains paid image review without a walkthrough or a write",async()=>{
    const plan={title:"Pear",prompt:"Morning light",refs:[photo],ratio:"4:5"};
    stream.mockReturnValueOnce(round(call({action:"products",brand:"NI",products:["Pear"]})))
      .mockReturnValueOnce(round(write,call(plan,"prepare_higgsfield")));
    run.mockResolvedValueOnce({result:{found:[{name:"Pear",url:photo}]}});
    const events=[];
    for await(const event of streamChatAnswer({role:"owner",userId:"fixture",direct:true,origin:"https://test.invalid",authorization:""},
      "/chat",[{role:"user",content:brief}]))events.push(event);
    expect(run).toHaveBeenCalledTimes(1);
    expect(events.filter(e=>e.t!=="status")).toEqual([{t:"photo",plan},{t:"text",v:expect.stringContaining("review")}]);
  });
  it.each([true,false])("streams verified lookups, captions then slides, checks and the real outcome (direct %s)",async direct=>{
    stream.mockReturnValueOnce(round(call({action:"products",brand:"NI"}),call({query:"pear"},"find_images")))
      .mockReturnValueOnce(round(write)).mockReturnValueOnce(round());
    const action=direct?{label:"Review",review:{id:"proposal",details:{design:post},expires:"later"}}:{label:"Open",href:"/studio/draft"};
    run.mockResolvedValueOnce({result:{found:[{part:"102-00-07",name:"Agave Pear",url:photo,extra:"confidential"}]}})
      .mockResolvedValueOnce({result:{images:[{url:photo,title:"Pear still life"}]}})
      .mockResolvedValueOnce({result:{},action});
    const {state,events,updates}=await collect(direct);
    expect(events[0].t).toBe("work");
    expect(state?.result).toBe(direct?"review":"saved");
    expect(state?.steps.some(s=>s.rule==="Skip exclamation marks.")).toBe(true);
    const frames=updates.flatMap(e=>e.kind==="preview"?[e.preview.design]:[]);
    expect(frames[0].copy).toBe(post.copy);
    expect(frames[0].blocks).toHaveLength(0);
    expect(frames.at(-1)?.blocks).toHaveLength(1);
    const json=JSON.stringify(updates);
    expect(json).toContain("102-00-07");
    expect(json).toContain("Pear still life");
    expect(json).not.toMatch(/PRIVATE BRIEF|confidential|secret/);
    expect(events.some(e=>e.t==="studio-email")).toBe(false);
    expect(stream.mock.calls[0][0].tools.some((t:{name:string})=>t.name==="ask_for_input")).toBe(true);
  });
  it("stops the entire tool batch at a question even after a proposed write",async()=>{
    stream.mockReturnValueOnce(round(write,call({question:"Which brand?",choices:["NI","Sassy"]},"ask_for_input")));
    const {state,events}=await collect(true,"Create a social post");
    expect(state?.result).toBe("input");
    expect(run).not.toHaveBeenCalled();
    expect(events).toContainEqual({t:"text",v:"Which brand?\n[[next: NI | Sassy]]"});
    expect(stream).toHaveBeenCalledTimes(1);
    expect(watchSocial([{role:"user",content:"Create a social post"},{role:"assistant",content:"Which brand?"},{role:"user",content:"NI"}])).toBe(true);
  });
  it("rechecks rejected copy before any write and shows the revision",async()=>{
    stream.mockReturnValueOnce(round(call({action:"create",design:{...post,copy:"Buy now!"}})))
      .mockReturnValueOnce(round(write)).mockReturnValueOnce(round());
    run.mockResolvedValueOnce({result:{},action:{label:"Open",href:"/studio/draft"}});
    const {state}=await collect(false);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][2].design.copy).toBe(post.copy);
    expect(JSON.stringify(state)).toContain("Previous opening");
    expect(state?.result).toBe("saved");
  });
  it("does not attribute a made-up quote or replaced defaults to the approved skill",()=>{
    const session=new SocialWork();
    referenceText([{topic:"ni-social",approved:"## Tone\nUse a question."}],undefined,
      {Email:false,Blog:false,Social:true},[],session.observe);
    const updates=[...session.check("studio",write.input)];
    // The master brand guide independently discusses exclamation marks.
    // Verify the actual approved Social text and the rule attributed to it.
    const steps=updates.flatMap(({v})=>v.kind==="step"?[v.step]:[]);
    const skill=steps.find(s=>s.key==="skill");
    expect(skill?.detail).toContain("approved guidance");
    expect(skill?.view).toMatchObject({app:"Brain",id:"ni-social",text:"## Tone\nUse a question."});
    expect(steps.some(s=>s.rule?.includes("Skip exclamation"))).toBe(false);
  });
  it("uses matching built-in guidance after a Brain outage and does not claim success on tool failure",async()=>{
    select.mockImplementation(()=>{throw new Error("unavailable")});
    stream.mockReturnValueOnce(round(write)).mockReturnValueOnce(round());
    run.mockResolvedValueOnce({result:{error:"internal error details"}});
    const {state}=await collect();
    expect(JSON.stringify(state)).toContain("Brain unavailable");
    expect(JSON.stringify(state)).not.toContain("internal error details");
    expect(state?.result).toBe("failed");
  });
  it("merges partial edits with the read version, removing private fields",()=>{
    const session=new SocialWork();
    const read={action:"read",id:"x"};
    const original=[...session.after("studio",read,{design:post,id:"x"})];
    const edited=[...session.check("studio",{action:"revise",id:"x",design:{copy:"Another day."}})];
    expect(JSON.stringify([...original,...edited])).not.toContain("PRIVATE BRIEF");
    expect(JSON.stringify(edited)).toContain(post.facebook);
    expect(JSON.stringify(edited)).toContain("Another day.");
  });
  it("leaves email, explicit legacy and unrelated work alone",async()=>{
    expect(watchSocial([{role:"user",content:brief},{role:"user",content:"Create a task for Brooke"}])).toBe(false);
    for(const q of ["Create an email","Use the original social editor to make a post","What is Facebook?"]){
      stream.mockReturnValueOnce(round());
      expect((await collect(false,q)).updates).toHaveLength(0);
    }
  });
  it("keeps the Sassy guide and evidence separate from NI and shows an actual check without a model quote",()=>{
    const session=new SocialWork();
    referenceText([],undefined,{Email:false,Blog:false,Social:true},[],session.observe);
    const frames=[...session.check("studio",{action:"create",design:{...post,brand:"Sassy"}})];
    const json=JSON.stringify(frames);
    expect(json).toContain("Sassy+Co · Social");
    expect(json).toContain("Keep the first Instagram line under 125 characters.");
    expect(json).not.toContain("Natural Inspirations · Social");
  });
  it("starts on a confirmed social artifact even for a terse instruction",async()=>{
    stream.mockReturnValueOnce(round(write)).mockReturnValueOnce(round());
    run.mockResolvedValueOnce({result:{},action:{label:"Open",href:"/studio/draft"}});
    const {state}=await collect(false,"Rework it please");
    expect(state?.preview?.app).toBe("social");
    expect(state?.result).toBe("saved");
  });
  it.each(["NI","Sassy"] as const)("keeps %s artwork separate in Brain, Higgsfield and social drafts",brand=>{
    const ni=brand==="NI";
    const subject=ni?"Natural Inspirations":"Sassy+Co";
    const other=ni?"Sassy+Co":"Natural Inspirations";
    const quote=ni?"Use soft window light from one side.":"Use hard light, loud color and one crisp shadow.";
    const session=new SocialWork();
    const format={Social:true,Email:false,Blog:false,Artwork:artworkFor([{role:"user",content:"Create a social post for "+brand}],true)};
    const guide=referenceText([],undefined,format,[],session.observe);
    const loaded=JSON.stringify([...session.loaded("Create a social post for "+brand)]);
    expect(loaded).toContain(subject+" · Master brand guide");
    expect(loaded).not.toContain(other+" · Master brand guide");
    expect(loaded).toContain(subject+" · Social");
    expect(loaded).toContain(subject+" · Artwork");
    expect(guide).toContain(subject+" · Artwork");
    expect(guide).not.toContain(other+" · Artwork");
    expect(guide).not.toContain(other+" · Social");
    expect(guide).toContain(quote);
    expect(referenceText([],{brand:subject})).toContain(quote);
    expect(referenceText([],{brand:subject})).not.toContain(other+" · Artwork");
    expect(referenceText([],{brand:"unknown"})).not.toContain("Artwork");
    const checked=[...session.check("studio",{action:"create",design:{...post,brand},artworkRule:quote,artworkEdit:"Light from the left."})];
    expect(JSON.stringify(checked)).toContain(quote);
    expect(JSON.stringify(checked)).not.toContain(other+" · Artwork");
  });
  it("uses only approved replacements and keeps artwork out of unrelated copy and general chats",()=>{
    const rows=[{topic:"ni-artwork",approved:"## Scene\nOnly the approved direction."}];
    expect(referenceText(rows,{brand:"NI"})).toContain("Only the approved direction");
    expect(referenceText(rows,{brand:"NI"})).not.toContain("one pear");
    expect(referenceText(rows,{brand:"Sassy"})).not.toContain("Only the approved direction");
    expect(referenceText(rows,undefined,{Social:false,Email:false,Blog:false},["ni-copy-shopper"])).not.toContain("Artwork");
    expect(referenceText(rows)).not.toContain("Artwork");
  });
  it("leaves an incomplete confirmation in Chat and never treats a pending review as saved",()=>{
    let state=updateWork(undefined,{kind:"start",title:"Social post"});
    state=updateWork(state,{kind:"end",result:"review",reviewId:"pending"});
    expect(updateWork(state,{kind:"end",result:"saved"})).toEqual(state);
    expect(state?.result).toBe("review");
  });
  it("continues the same social request after an answer and drafts without a second start prompt",async()=>{
    stream.mockReturnValueOnce(round(write)).mockReturnValueOnce(round());
    run.mockResolvedValueOnce({result:{},action:{label:"Open",href:"/studio/draft"}});
    const events:HelpEvent[]=[];
    for await(const ev of streamHelpAnswer({role:"owner",userId:"fixture",origin:"https://test.invalid",authorization:""},
      "/studio",[{role:"user",content:"Create a social post"},{role:"assistant",content:"Which brand?"},{role:"user",content:"NI"}]))events.push(ev);
    expect(events[0].t).toBe("work");
    expect(run).toHaveBeenCalledTimes(1);
    expect(events.at(-1)).toMatchObject({t:"work",v:{kind:"end",result:"saved"}});
  });
  it("validates the draft against the loaded skills and FMG image sources",async()=>{
    const design={...post,blocks:[{...post.blocks[0],layout:"cover",text:"A quiet sink."}]};
    stream.mockReturnValueOnce(round(call({action:"products",brand:"NI",products:["Agave Pear"]}),call({query:"Agave Pear"},"find_images")))
      .mockReturnValueOnce(round(call({action:"create",design}))).mockReturnValueOnce(round());
    run.mockResolvedValueOnce({result:{found:[{part:"102-00-07",name:"Agave Pear",url:photo}]}})
      .mockResolvedValueOnce({result:{images:[{title:"By the sink",url:photo},{title:"Blocked",url:"https://other.invalid/test.jpg"}]}})
      .mockResolvedValueOnce({result:{},action:{href:"/studio/example",label:"Open"}});
    const {updates}=await collect(false);
    const views=updates.flatMap(u=>u.kind==="step" && u.step.view?[u.step.view]:[]);
    expect(views.slice(0,5).map(v=>v.app==="Brain"?v.id:v.app)).toEqual(["ni","ni-social","ni-artwork","Products","Image Library"]);
    expect(JSON.stringify(views)).toContain("By the sink");
    expect(JSON.stringify(views)).not.toMatch(/other.invalid|PRIVATE BRIEF/);
    expect(run).toHaveBeenCalledTimes(3);
  });
  it("opens only a reviewed Higgsfield plan with a real source and halts before a bundled save",async()=>{
    const plan={title:"Pear",prompt:"Soft light at a stone sink.",refs:[photo],ratio:"4:5"};
    stream.mockReturnValueOnce(round(call({action:"products",brand:"NI"})))
      .mockReturnValueOnce(round(write,call(plan,"prepare_higgsfield")));
    run.mockResolvedValueOnce({result:{found:[{name:"Pear",url:photo}]}});
    const {state,updates}=await collect();
    expect(state).toMatchObject({result:"input",plan});
    expect(updates.some(u=>u.kind==="photo")).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
    expect(new SocialWork().photoPlan(plan)).toBeUndefined();
  });
});
