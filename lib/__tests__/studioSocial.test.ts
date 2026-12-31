import { describe, expect, it, vi, afterEach, beforeEach } from "vitest";
import { parseDesign, reviewProblem } from "@/lib/studio/design";
import { socialHandoff, disclosure, socialTips } from "@/lib/studio/social";
import { destination } from "@/lib/studio/transfer";
import { normalizeDesign } from "@/lib/social/design";
import { EmailStream } from "@/lib/studio/emailStream";
import { POST } from "@/app/api/studio/route";

const {auth}=vi.hoisted(()=>({auth:vi.fn()}));
vi.mock("@/lib/supabaseServer",()=>({supabaseServer:{}}));
vi.mock("@/lib/email/server-auth",()=>({requireInternalUser:auth}));
const photo="https://test.invalid/storage/v1/object/public/email-assets/";
const source={kind:"social",name:"Nightstand",brand:"Sassy",brief:"Private creative note",socialMode:"feed",
  copy:"First line. #one #two #three",facebook:"Facebook words. A second sentence.",
  blocks:[{type:"slide",layout:"text",text:"Out the door."},{type:"slide",layout:"text",text:"Almost."}]};
beforeEach(()=>vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL","https://test.invalid"));
afterEach(()=>{vi.unstubAllEnvs();vi.resetAllMocks()});

describe("Studio paired social drafts",()=>{
  it.each(["Sassy","NI"])("preserves platform-specific captions on %s handoff, edits and live preview",brand=>{
    const d=parseDesign({...source,brand});
    expect(reviewProblem(d)).toBe("");
    expect(socialHandoff(d)).toBe("");
    const out=destination(d,"x","user");
    expect(out.row).toMatchObject({status:"draft",caption:d.copy,platforms:["instagram","facebook"],post_type:"carousel"});
    if(!("design" in out.row))throw new Error();
    expect(normalizeDesign(out.row.design)).toMatchObject({caption:{body:d.copy},facebookCaption:d.facebook,slideAlt:["Out the door.","Almost."]});
    expect(JSON.stringify(out)).not.toContain("Private creative note");
    const frames=new EmailStream().push(JSON.stringify({action:"create",design:d}));
    expect(frames.map(f=>f.blocks.length)).toEqual([0,1,2]);
    expect(frames[2].facebook).toBe(d.facebook);
    expect(JSON.stringify(frames)).not.toContain("Private creative note");
  });
  it("leaves existing shared captions alone",()=>{
    const d=parseDesign({...source,socialMode:undefined});
    expect(d.facebook).toBeUndefined();
    const out=destination(d,"x","user");
    expect(JSON.stringify(out)).not.toContain("facebookCaption");
  });
  it("streams valid slides and refreshes the final captions if they arrive last",()=>{
    const design={kind:source.kind,brand:source.brand,name:source.name,blocks:source.blocks,
      socialMode:source.socialMode,facebook:source.facebook,copy:source.copy};
    const frames=new EmailStream().push(JSON.stringify({action:"create",design}));
    expect(frames[0].blocks.length).toBe(1);
    expect(frames.at(-1)?.facebook).toBe(source.facebook);
  });
  it("requires disclosure for Higgsfield even if an original was selected",()=>{
    const slide={type:"slide",layout:"photo",image:photo+"higgsfield/test.jpg",alt:"A desk",origin:"original"};
    const d=parseDesign({...source,blocks:[slide]});
    expect(disclosure(d)).toMatch(/AI disclosure/);
    expect(()=>destination(d,"x","user")).toThrow(/manually/);
    expect(reviewProblem(parseDesign({...source,blocks:[{...slide,image:photo+"test.jpg",origin:undefined}]}))).toMatch(/origin/);
    expect(reviewProblem(parseDesign({...source,blocks:[{...slide,alt:""}]}))).toMatch(/Describe/);
  });
  it("does not publish a storyboard as a photo carousel",()=>{
    const d=parseDesign({...source,socialMode:"reel"});
    expect(socialHandoff(d)).toContain("storyboard");
    expect(()=>destination(d,"x","user")).toThrow(/storyboard/);
  });
  it("catches claims, cross-brand links, pasted URLs, duplicated copy and hashtag overload",()=>{
    const d=parseDesign(source);
    expect(reviewProblem({...d,facebook:d.copy})).toContain("own caption");
    expect(reviewProblem({...d,copy:"Vegan lip butter"})).toContain("vegan");
    expect(reviewProblem({...d,facebook:"See https://www.naturalinspirations.com/shop"})).toContain("matching brand");
    expect(reviewProblem({...d,copy:"See https://www.sassyandco.com/"})).toContain("link");
    expect(reviewProblem({...d,copy:d.copy+" #four #five #six"})).toContain("five");
    expect(socialTips(d).join(" ")).toContain("Sassy+Co");
  });
  it("renders the requested JPG with authentication and an allowlisted design",async()=>{
    const render=(design:unknown)=>POST(new Request("https://test.invalid/api/studio",{method:"POST",
      body:JSON.stringify({action:"renderSlide",design,index:1})}));
    expect((await render(source)).status).toBe(401);
    auth.mockResolvedValue({access:"marketing",id:"test"});
    expect((await render({...source,blocks:[source.blocks[0],{type:"slide",layout:"photo",image:"https://example.com/photo"}]})).status).toBe(400);
    const body=await (await render(source)).json();
    expect(body.image).toMatch(/^data:image\/jpeg;base64,/);
  });
});
