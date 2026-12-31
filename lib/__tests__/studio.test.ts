import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canOpenPath, getNavForRole } from "@/components/navConfig";
import { appDirectory } from "@/lib/appDirectory";
import { block, nextStage, parseDesign, reviewProblem, starter, type Design, type Version } from "@/lib/studio/design";
import { destination, emailBlocks } from "@/lib/studio/transfer";
import { writeDesign } from "@/lib/studio/store";
import { studioTool } from "@/lib/studio/tool";
import { mergeSection, pages } from "@/lib/studio/website";
import { siteDefaults } from "@/lib/site/registry";
import { GET, POST } from "@/app/api/studio/route";

const { auth, from } = vi.hoisted(() => ({auth: vi.fn(), from: vi.fn()}));
vi.mock("@/lib/supabaseServer", () => ({supabaseServer:{from}}));
vi.mock("@/lib/email/server-auth", () => ({requireInternalUser:auth}));

const userId = "837fbbc2-49f4-4cbb-b942-ac5730029e47";
const ctx = { userId, role: "marketing" as const, origin: "https://example.invalid", authorization:"Bearer test" };
const person = { ...ctx, sage:false };
const admin = { ...person, role:"admin" as const };
const url = "https://test.invalid/api/studio";
const api = (body: object) => POST(new Request(url, {method:"POST",body:JSON.stringify(body)}));
const photo = "https://test.invalid/storage/v1/object/public/email-assets/hero.jpg";
const email: Design = { ...starter("email","NI"), name:"A short welcome", headline:"Hello", blocks:[block("heading",{text:"Welcome"})] };
let latest: Version | undefined;
afterEach(() => { vi.unstubAllEnvs();vi.unstubAllGlobals(); });

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL","https://test.invalid");
  vi.resetAllMocks();
  latest = undefined;
  auth.mockResolvedValue({id:userId,access:"marketing"});
  from.mockImplementation((name: string) => {
    const result = {
      select:vi.fn().mockReturnThis(), eq:vi.fn().mockReturnThis(), order:vi.fn().mockReturnThis(),
      limit:vi.fn().mockReturnThis(), maybeSingle:async () => ({data:name==="profiles" ? {first_name:"Brooke"} : latest}),
      insert:(row:Version) => {
        latest = row;
        return { select:() => ({ single:async () => ({data:row}) }) };
      },
    };
    return result;
  });
});

describe("Studio in parallel with existing tools", () => {
  it.each(["owner","admin","marketing"] as const)("places Studio immediately below Chat for %s",role=>{
    const sections = getNavForRole(role);
    const paths = sections[0].items.map(i => i.href);
    expect(paths[paths.indexOf("/chat")+1]).toBe("/studio");
    expect(appDirectory(sections,"","studio sage")[0].items[0].href).toBe("/studio");
    for(const path of ["/studio/new","/marketing/blog","/marketing/social","/templates","/marketing/ai-images","/storefronts/website"])
      expect(canOpenPath(role,path)).toBe(true);
  });
  it("blocks outside roles before reading the service database",async()=>{
    for (const access of ["rep","investor","sales","operations","user",null]) {
      auth.mockResolvedValue(access ? {access,id:userId} : null);
      expect((await GET(new Request(url))).status).toBe(access ? 403 : 401);
      expect((await api({action:"approve"})).status).toBe(access ? 403 : 401);
    }
    await expect(studioTool.run({action:"list"},{...ctx,role:"sales"})).rejects.toThrow();
    expect(from).not.toHaveBeenCalled();
  });
});

describe("Versioned Studio review", () => {
  it("archives and trashes through versioned actions, restores as draft and never resurrects approval",async()=>{
    const saved = await writeDesign({action:"save",design:email},person);
    const {id} = saved;
    await writeDesign({id,revision:1,action:"submit"},person);
    await writeDesign({id,revision:2,action:"approve"},admin);
    await writeDesign({id,revision:3,action:"archive",design:{name:"forged"}},person);
    expect(latest).toMatchObject({stage:"archived",revision:4,design:email});
    expect((await api({id,revision:4,action:"transfer"})).status).toBe(409);
    expect((await api({id,revision:3,action:"trash"})).status).toBe(409);
    expect((await api({id,revision:4,action:"save",design:email})).status).toBe(409);
    await writeDesign({id,revision:4,action:"trash"},person);
    expect(latest!.stage).toBe("trash");
    expect((await api({id,revision:5,action:"submit"})).status).toBe(409);
    await writeDesign({id,revision:5,action:"restore"},person);
    expect(latest).toMatchObject({stage:"draft",revision:6,design:email});
    for(const a of ["archive","trash","restore"] as const)
      expect(()=>nextStage("draft",a,"owner",true,"")).toThrow();
  });
  it.each(["Sassy","NI"])("keeps %s blog metadata across Sage revisions and review",async brand=>{
    const fetch=vi.fn(async()=>new Response(null,{headers:{"Content-Type":"image/png"}}));
    vi.stubGlobal("fetch",fetch);
    const article={purpose:"ritual_howto",image:photo,alt:"A towel",excerpt:"A new idea.",
      description:"A small change on the shelf by the kitchen sink makes it easier to remember the last step in your evening routine.",
      tags:["Home","Routines"],checks:"Private to Studio"};
    const result=await studioTool.run({action:"create",design:{kind:"blog",brand,name:"Kitchen sink",article,
      headline:"A change by the sink",copy:"The kettle whistles.",blocks:[{type:"text",text:"Try a second towel."}]}},ctx);
    const id=latest!.id;
    expect(result.action).toMatchObject({href:"/studio/"+id});
    expect(latest).toMatchObject({stage:"draft",sage:true});
    await studioTool.run({action:"revise",id,revision:1,design:{article:{slug:"new-title"}}},ctx);
    expect(latest!.design.article).toMatchObject({...article,slug:"new-title"});
    await writeDesign({id,revision:2,action:"submit"},person);
    await expect(writeDesign({id,revision:3,action:"approve"},{...admin,sage:true})).rejects.toThrow();
    const approved=await writeDesign({id,revision:3,action:"approve"},admin);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(destination(approved.design,id,userId).row).toMatchObject({status:"draft",slug:"new-title",hero_image_url:photo});
  });
  it("keeps the same draft between Sage and the person, rejects stale revisions, and records the real user", async()=>{
    vi.stubGlobal("fetch",vi.fn(async()=>new Response(null,{headers:{"Content-Type":"image/png"}})));
    const result = await studioTool.run({action:"create",design:{...email,copy:"Welcome to NI."}},ctx);
    expect(latest!.design.niCampaign).toBe("seasonal");
    const id = latest!.id;
    expect(result.action).toMatchObject({href:"/studio/"+id});
    expect(latest).toMatchObject({sage:true,revision:1,stage:"draft",actor_id:userId});
    await studioTool.run({action:"revise",id,revision:1,design:{headline:"A gentler hello"}},ctx);
    expect(latest!.design.blocks).toEqual(email.blocks);
    expect((await api({id, action:"save", revision:1,design:email})).status).toBe(409);
    const submitted = await api({id,action:"submit",revision:2,design:{headline:"forged"},sage:true});
    expect(submitted.status).toBe(200);
    expect(latest).toMatchObject({stage:"review",sage:false,design:{headline:"A gentler hello"}});
    expect((await api({id,action:"approve",revision:3,role:"owner"})).status).toBe(403);
    await expect(studioTool.run({action:"revise",id,revision:3,design:email},ctx)).rejects.toThrow();
    await expect(studioTool.run({action:"approve",id,revision:3},ctx)).rejects.toThrow();
    await expect(writeDesign({action:"changes",id,revision:3},admin)).rejects.toThrow();
    await writeDesign({action:"changes",id,revision:3,note:"Shorten the headline"},admin);
    await studioTool.run({action:"revise",id,revision:4,design:{headline:"Hi"}},ctx);
    await writeDesign({action:"submit",id,revision:5},person);
    await writeDesign({action:"approve",id,revision:6},admin);
    expect(latest).toMatchObject({revision:7,stage:"approved",design:{headline:"Hi"}});
    expect((await api({action:"save",id,revision:7,design:email})).status).toBe(409);
    await writeDesign({action:"reopen",id,revision:7},person);
    expect(latest!.stage).toBe("draft");
    expect((await api({action:"transfer",id,revision:7})).status).toBe(409);
  });
  it("rejects unreviewed changes, including ones sent as an owner by Sage",()=>{
    for(const action of ["submit","approve","changes","reopen"] as const)
      expect(()=>nextStage("review",action,"owner",true,"OK")).toThrow();
    expect(()=>nextStage("draft","approve","owner",false,"")).toThrow();
    expect(()=>nextStage("approved","save","owner",false,"")).toThrow();
  });
  it("handles two simultaneous writes at the unique constraint",async()=>{
    from.mockImplementation((table: string)=>table==="profiles" ? {select:()=>({eq:()=>({maybeSingle:async()=>({data:null})})})} :
      {insert:()=>({select:()=>({single:async()=>({error:{code:"23505"}})})})});
    await expect(writeDesign({action:"save",design:email},person)).rejects.toMatchObject({status:409});
  });
});

describe("Design inputs and draft copies",()=>{
  it("keeps private images and non-web links out of shared designs",()=>{
    for (const image of ["https://test.invalid/storage/v1/object/sign/higgsfield-images/secret.jpg?token=X","https://elsewhere.invalid/img.jpg","data:text/html,x"])
      expect(()=>parseDesign({...email,blocks:[{type:"image",image}]})).toThrow();
    for (const href of ["javascript:alert(1)","//other.example","/\\bad"]) expect(()=>parseDesign({...email,blocks:[{type:"button",href}]})).toThrow();
    expect(()=>parseDesign({...email,blocks:[{type:"slide"}]})).toThrow();
    expect(()=>parseDesign({...email,blocks:new Array(61).fill({type:"heading"})})).toThrow();
  });
  it("creates native blocks and escapes plain copy",()=>{
    const d = parseDesign({...email,blocks:[{type:"text",text:"<script>x</script>"},{type:"button",text:"Shop",href:"/shop"}]});
    expect(emailBlocks(d)[1]).toMatchObject({html:"<p>&lt;script&gt;x&lt;/script&gt;</p>"});
    expect(emailBlocks(d)[2]).toMatchObject({url:"https://naturalinspirations.com/shop"});
    expect(destination(d,userId,userId).row).toMatchObject({status:"draft",brand:"ni",source:"blocks"});
    const blog = destination({...d,kind:"blog",copy:"Hello, reader"},userId,userId);
    expect(blog.row).toMatchObject({title:"Hello",brand:"NI",status:"draft"});
    expect(JSON.stringify(blog.row)).not.toContain("<script>");
  });
  it("uses the same slide design as the social builder",()=>{
    const social = parseDesign({brand:"Sassy",kind:"social",name:"Launch",copy:"New!",blocks:[{type:"slide",text:"Hello",layout:"product",image:photo}]});
    expect(reviewProblem(social)).toBe("");
    expect(destination(social,userId,userId).row).toMatchObject({status:"draft",post_type:"image",caption:"New!",design:{slides:[{image:photo,headline:"Hello"}]}});
  });
  it("validates image briefs without creating or moving a paid image",()=>{
    const d = parseDesign({brand:"NI",kind:"image",name:"Brief",copy:"Daylight",blocks:[{type:"reference",image:photo}]});
    expect(reviewProblem(d)).toBe("");
    expect(reviewProblem({...d,blocks:[]})).toMatch(/reference/);
    expect(()=>destination(d,userId,userId)).toThrow();
    expect(from).not.toHaveBeenCalled();
  });
  it.each(["NI","Sassy"] as const)("adds a banner without replacing the %s page and detects a stale page",brand=>{
    const page = pages(brand).find(p=>p.slug==="home")!;
    const site = {page,base:"original",sections:[],rows:siteDefaults(brand,"home")};
    const d = {...starter("website",brand),name:"Offer",base:"original",blocks:[block(brand === "NI" ? "statement" : "banner",{text:"Sale"})]};
    const rows = mergeSection(d,site,userId);
    expect(rows.length).toBe(site.rows.length+1);
    expect(rows.find(r=>r.id==="studio-"+userId)).toMatchObject(brand==="NI" ? {heading:"Sale"} : {text:"Sale"});
    expect(()=>mergeSection(d,{...site,base:"newer"},userId)).toThrow(/changed/);
    expect(()=>mergeSection({...d,target:"unknown"},site,userId)).toThrow();
  });
});
