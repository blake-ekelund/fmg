import { describe, expect, it, vi, beforeEach } from "vitest";
import { GET, PUT } from "@/app/api/brain/route";
import { getNavForRole, canOpenPath } from "@/components/navConfig";
import { appDirectory } from "@/lib/appDirectory";
import { topics, type BrainRow } from "@/lib/assistant/brainTopics";
import { referenceText } from "@/lib/assistant/brain";
import { skillParts, skillText, skillLimit } from "@/lib/assistant/skillSections";
import { niBrandGuide } from "@/lib/assistant/niBrandGuide";
import { sassyBrandGuide } from "@/lib/assistant/sassyBrandGuide";
import { briefText, guideProblem } from "@/lib/assistant/brandBrief";
import { requestedBrand } from "@/lib/assistant/artworkSkills";

const { auth, from, insert } = vi.hoisted(() => ({
  auth: vi.fn(), from: vi.fn(), insert: vi.fn(),
}));
vi.mock("@/lib/email/server-auth", () => ({ requireInternalUser: auth }));
vi.mock("@/lib/supabaseServer", () => ({ supabaseServer: { from } }));

const url = "https://test.invalid/api/brain";
it("shows all six Studio skills from Sage with a separate approval scope per brand and format",()=>{
  const skills=topics.filter(t=>t.format);
  expect(skills.map(s=>s.id)).toEqual(["ni-email","ni-blog","ni-social","sassy-email","sassy-blog","sassy-social"]);
  expect(skills.every(s=>s.starter==="" && s.section==="Skills" && s.builtIn!.length>1800)).toBe(true);
  expect(skills[1].builtIn).not.toContain("Meet the characters");
  expect(skills[5].builtIn).not.toContain("Sea Salt Citrus");
  const rows=[{topic:"sassy-blog",approved:"A private brand note"},{topic:"ni-email",approved:null}];
  const prompt=referenceText(rows);
  expect(prompt).toContain("Sassy+Co · Blog");
  expect(prompt).toContain("A private brand note");
  expect(prompt).not.toContain("STUDIO BLOGS");
  expect(referenceText(rows,{brand:"Sassy + Co"})).toContain("Sassy+Co · Artwork");
  expect(referenceText(rows,{brand:"Sassy + Co"})).not.toContain("A private brand note");
});
const starter = topics[0].starter;
const noFormat={Email:false,Blog:false,Social:false};
const niOnly={...noFormat,Brand:"NI" as const};
const guideHeading="Natural Inspirations · Master brand guide";
const sassyHeading="Sassy+Co · Master brand guide";
const sassyOnly={...noFormat,Brand:"Sassy" as const};
describe("Sassy+Co master brand guide",()=>{
  it("keeps all 18 hand crème profiles in the editable guide and the short introduction in the handout",()=>{
    expect(topics.find(t=>t.id==="sassy")).toMatchObject({master:true,section:"Brands",builtIn:sassyBrandGuide});
    expect(topics.filter(t=>t.inherits==="sassy").map(t=>t.id)).toEqual([
      "sassy-email","sassy-blog","sassy-social","sassy-artwork","sassy-copy-shopper","sassy-copy-wholesale"]);
    const parts=skillParts(sassyBrandGuide);
    expect(skillText(parts)).toBe(sassyBrandGuide);
    expect(guideProblem(parts,sassyBrandGuide)).toBe("");
    expect(sassyBrandGuide.length).toBeLessThan(skillLimit);
    const cast=parts.find(p=>p.title==="Meet the Characters")!.body;
    expect(new Set(cast.match(/12[345]-00-\d\d/g)).size).toBe(18);
    expect(cast).toContain("Hot Mess · Coconut Vanilla · 123-00-06");
    expect(cast).toContain("CHAOS + EFFORTLESS CHARM");
    expect(cast).toContain("Crazy Plant Lady · Eucalyptus Moss Mint · 125-00-15");
    expect(cast).toContain("Sleigh All Day · Sugar Pear · 124-00-07");
    expect(briefText(parts)).toContain("Meet the Characters");
    expect(briefText(parts)).not.toMatch(/47,000|123-00|Brand decisions|Brooke/);
  });
  it.each(["email","blog","social","artwork","copy-shopper","copy-wholesale"])("inherits the current brand on %s, even with an approved specialist",kind=>{
    const id="sassy-"+kind;
    const formats={...sassyOnly,Email:kind==="email",Blog:kind==="blog",Social:kind==="social",
      Artwork:kind==="artwork"?"Sassy" as const:undefined};
    const ids=kind.startsWith("copy")?[id]:[];
    const run=(approved:string|null)=>referenceText([{topic:"sassy",approved},{topic:id,approved:"## Edit\nUse the saved format."},
      {topic:"sassy-example",approved:"An approved example."},{topic:"ni-example",approved:"Other example."}],
      undefined,formats,ids);
    expect(run(null)).toContain("Meet the Characters");
    const text=run(sassyBrandGuide.replace("forty minutes","a changed character"));
    expect(text.split(sassyHeading)).toHaveLength(2);
    expect(text).toContain("a changed character");
    expect(text).toContain("Use the saved format.");
    expect(text).toContain("An approved example.");
    expect(text).not.toContain("Other example.");
    expect(text).not.toContain("Natural Inspirations");
  });
  it("keeps mixed requests, product references and brand switches separate",()=>{
    const mixed=referenceText([],undefined,{Email:true,Blog:true,Social:true,Artwork:"both",Brand:"both"});
    expect(mixed.split(sassyHeading)).toHaveLength(2);
    expect(mixed.split(guideHeading)).toHaveLength(2);
    expect(requestedBrand([{role:"user",content:"NI"},{role:"user",content:"Try sassyandco.com"}])).toBe("Sassy");
    for(const brand of ["Sassy + Co","Sassy+Co","Sassy and Co","Sassy","Sassy & Co"]){
      const photo=referenceText([{topic:"ni",approved:"Unrelated."}],{brand});
      expect(photo).toContain(sassyHeading);
      expect(photo).toContain("Sassy+Co · Artwork");
      expect(photo).not.toMatch(/Unrelated|Natural Inspirations|Sassy\+Co · Email/);
    }
    const observe=vi.fn();
    expect(referenceText([],undefined,sassyOnly,[],observe,true)).toContain(sassyHeading);
    expect(observe).toHaveBeenCalledWith(expect.objectContaining({id:"sassy",source:"fallback"}));
  });
  it("includes insert, reaction and unsupported claim guidance on general Sassy requests",()=>{
    const text=referenceText([],undefined,sassyOnly);
    for(const phrase of ["Hot Mess example","one short, finished thought","no jokes","human at Sassy+Co",
      "Never guess at a cause","Start with unsupported claims","holiday mint lip butters","beeswax","47,000","Leave the founder unnamed"])
      expect(text).toContain(phrase);
    expect(text).not.toContain("Sassy+Co · Email");
  });
});
describe("Natural Inspirations master guide",()=>{
  it("belongs to Brands and has exactly six child skills",()=>{
    expect(topics.find(t=>t.id==="ni")).toMatchObject({master:true,section:"Brands",builtIn:niBrandGuide});
    expect(topics.filter(t=>t.inherits==="ni").map(t=>t.id)).toEqual([
      "ni-email","ni-blog","ni-social","ni-artwork","ni-copy-shopper","ni-copy-wholesale"]);
    expect(skillText(skillParts(niBrandGuide))).toBe(niBrandGuide);
    expect(niBrandGuide.length).toBeLessThan(skillLimit);
    expect(guideProblem(skillParts(niBrandGuide),niBrandGuide)).toBe("");
  });
  it.each(["email","blog","social","artwork","copy-shopper","copy-wholesale"])("loads the same live parent and the current %s skill",kind=>{
    const id="ni-"+kind;
    const formats={...niOnly,Email:kind==="email",Blog:kind==="blog",Social:kind==="social",
      Artwork:kind==="artwork"?"NI" as const:undefined};
    const run=(approved:string|null)=>referenceText([{topic:"ni",approved},{topic:id,approved:"## Edited\nSpecialist edit."},
      {topic:"ni-example",approved:"An approved example."},{topic:"sassy-example",approved:"Other example."}],
      undefined,formats,kind.startsWith("copy")?[id]:[]);
    expect(run(null)).toContain("quietly confident");
    const text=run(niBrandGuide.replace("quietly confident","a changed master"));
    expect(text.split(guideHeading)).toHaveLength(2);
    expect(text).toContain("a changed master");
    expect(text).toContain("Specialist edit.");
    expect(text).toContain("An approved example.");
    expect(text).not.toContain("Other example.");
    expect(text).not.toContain("Sassy+Co");
  });
  it("handles general requests, brand switches, mixed briefs and fallbacks",()=>{
    const history=[{role:"user",content:"An NI email"},{role:"user",content:"Now for Sassy+Co"},{role:"user",content:"Build it"}];
    const brand=requestedBrand(history);
    expect(brand).toBe("Sassy");
    const rows=[{topic:"ni",approved:"Private NI note."}];
    const other=referenceText(rows,undefined,{...noFormat,Email:true,Brand:brand});
    expect(other).toContain("Sassy+Co · Email");
    expect(other).not.toContain("Private NI note.");
    expect(other).not.toContain(guideHeading);
    expect(referenceText(rows,{brand:"Sassy"})).not.toContain(guideHeading);
    expect(referenceText(rows,undefined,noFormat,["sassy-copy-shopper"])).not.toContain(guideHeading);
    const both=referenceText(rows,undefined,{Email:true,Blog:true,Social:true,Artwork:"both",Brand:"both"});
    expect(both.split(guideHeading)).toHaveLength(2);
    expect(both).toContain("Private NI note.");
    expect(both).toContain("Sassy+Co · Blog");
    const observe=vi.fn();
    expect(referenceText([],undefined,niOnly,[],observe,true)).toContain(guideHeading);
    expect(observe).toHaveBeenCalledWith(expect.objectContaining({id:"ni",source:"fallback"}));
  });
  it("includes the three NI review scenarios on general NI tasks",()=>{
    const text=referenceText([],undefined,niOnly);
    for(const phrase of ["Orange Ginger order insert","kitchen smells of orange peel","one finished version",
      "reported reaction","Flag this immediately for a human","Never diagnose","not ready","unsupported claims","fight free radicals","selling fast"])
      expect(text).toContain(phrase);
    expect(text).not.toContain("Natural Inspirations · Email");
  });
});
const retired=["email-design","email-writing","social","copy"];
it("groups the fourteen skills and only reads active topics",()=>{
  const skills=topics.filter(t=>t.section==="Skills");
  expect(skills.map(t=>t.skillGroup)).toEqual([
    ...Array(6).fill("Natural Inspirations"),...Array(6).fill("Sassy+Co"),...Array(2).fill("Shared skills"),
  ]);
  expect(skills.filter(t=>!t.builtIn).map(t=>t.id)).toEqual(["photo","catalog"]);
  expect(referenceText(retired.map(topic=>({topic,approved:"Old approved guidance"})))).toBe("");
  for(const brand of ["ni","sassy"]){
    const email=skills.find(t=>t.id===brand+"-email")?.builtIn;
    expect(email).toContain("Photos, layout and shopping");
    expect(email).toContain("images turned off");
    const social=skills.find(t=>t.id===brand+"-social")?.builtIn;
    expect(social).toContain("one audience and one goal");
    expect(social).toContain("Check offer dates");
  }
});
it("round-trips every editable skill as readable sections and excludes tool syntax",()=>{
  for(const topic of topics.filter(t=>t.section==="Skills")){
    const text=topic.builtIn??topic.starter;
    const parts=skillParts(text);
    expect(parts.length).toBeGreaterThan(1);
    expect(skillText(parts)).toBe(text);
    expect(text.length).toBeLessThan(skillLimit);
    expect(text).not.toMatch(/design\.kind|shop\.href|sassyCampaign|niCampaign|input_schema|socialMode/);
  }
});
const send = (action: string, content = starter, revision = 0) => PUT(new Request(url, {
  method: "PUT", body: JSON.stringify({ action, content, revision, topic: topics[0].id, approved: "forged" }),
}));

describe("parallel navigation", () => {
  it.each(["owner", "admin", "user", "sales", "operations", "marketing"] as const)("keeps %s navigation and access aligned", role => {
    for (const payments of [true, false]) {
      const sections = getNavForRole(role, payments);
      const roots = sections[0].items.map(i => i.href);
      const studio = ["owner", "admin", "marketing"].includes(role);
      expect(roots).toEqual([
        ...(role === "sales" ? [] : ["/dashboard"]), "/task-list", "/chat",
        ...(studio ? ["/studio"] : []), "/projects", "/brain",
      ]);
      expect(sections[0].items.map(i => i.label)).toEqual([
        ...(role === "sales" ? [] : ["Dashboard"]), "Tasks", "Chat",
        ...(studio ? ["Studio"] : []), "Project", "Brain",
      ]);
      expect(sections.flatMap(s => s.items).some(item => item.href === "/apps")).toBe(false);
      expect(canOpenPath(role, "/studio")).toBe(studio);
      expect(canOpenPath(role, "/apps")).toBe(true);
      const paths = appDirectory(sections).flatMap(g => g.items.map(i => i.href));
      expect(paths).toEqual(sections.flatMap(s => s.items.map(i => i.href)).filter(p => p !== "/apps"));
      expect(paths.every(p => canOpenPath(role, p, payments))).toBe(true);
      expect(paths.includes("/accounting/amazon-payments")).toBe(payments && ["owner", "admin"].includes(role));
    }
  });
  it("does not surface hidden pages or roles", () => {
    for (const role of [null, "rep", "investor"] as const) {
      expect(canOpenPath(role, "/brain")).toBe(false);
      expect(canOpenPath(role, "/apps")).toBe(false);
    }
    expect(appDirectory(getNavForRole("operations"), "", "Higgsfield")).toEqual([]);
    expect(appDirectory(getNavForRole("marketing"), "Marketing", "higgsfield AI")[0].items[0].href).toBe("/marketing/ai-images");
    expect(appDirectory(getNavForRole("owner"), "", "reports")).toEqual([]);
    expect(appDirectory(getNavForRole("marketing"), "", "integrations")[0].items[0].href).toBe("/brain");
  });
});

describe("shared draft lifecycle", () => {
  let row: BrainRow | null;
  beforeEach(() => {
    vi.resetAllMocks();
    row = null;
    auth.mockResolvedValue({ access: "owner", id: "real-staff-id" });
    from.mockImplementation((name: string) => name === "sage_brain_current" ? {
      select: () => ({ data: row ? [row] : [], eq: () => ({ maybeSingle: () => ({ data: row }) }) }),
    } : { insert });
    insert.mockImplementation((next: BrainRow) => ({ select: () => ({ single: () => {
      row = next;
      return { data: row };
    } }) }));
  });

  it("uses only the active master for skills and the brief through draft, approval and reset",async()=>{
    const save=(action:string,content:string,revision=0)=>PUT(new Request(url,{method:"PUT",body:JSON.stringify({topic:"ni",action,content,revision})}));
    const get=()=>referenceText(row?[row]:[],undefined,{...niOnly,Email:true});
    const edited=niBrandGuide.replace("quietly confident","a distinct new tone")+"\n\n## Brand notes\nFor internal use.";
    expect((await save("draft","## Old\nShort text")).status).toBe(400);
    expect((await save("draft",edited.replace("a distinct new tone","a".repeat(2000)))).status).toBe(400);
    expect((await save("draft",edited)).status).toBe(200);
    expect(get()).not.toContain("a distinct new tone");
    auth.mockResolvedValueOnce({access:"marketing",id:"staff"});
    expect((await save("approve",edited,1)).status).toBe(403);
    expect((await save("approve",edited,1)).status).toBe(200);
    expect(get()).toContain("a distinct new tone");
    const brief=briefText(skillParts(row!.approved!));
    expect(brief).toContain("a distinct new tone");
    expect(brief).not.toMatch(/For internal use|Brand decisions|Still open|reported reaction/);
    expect((await save("draft",niBrandGuide,2)).status).toBe(200);
    expect(get()).toContain("a distinct new tone");
    expect((await save("pause",niBrandGuide,3)).status).toBe(200);
    expect(get()).toContain("quietly confident");
    expect(get()).not.toContain("a distinct new tone");
  });
  it("shares Sassy changes only after approval and restores the original without touching NI",async()=>{
    const save=(action:string,content:string,revision=0)=>PUT(new Request(url,{method:"PUT",body:JSON.stringify({topic:"sassy",action,content,revision})}));
    const get=()=>referenceText(row?[row]:[],undefined,{...sassyOnly,Social:true});
    const draft=sassyBrandGuide.replace("Playful, confident and fond","Changed brand voice").replace("forty minutes","new example");
    expect((await save("draft",draft.replace("## Meet the Characters","## Other"))).status).toBe(400);
    expect((await save("draft",draft)).status).toBe(200);
    expect(get()).not.toContain("Changed brand voice");
    auth.mockResolvedValueOnce({access:"marketing",id:"staff"});
    expect((await save("approve",draft,1)).status).toBe(403);
    expect((await save("approve",draft,1)).status).toBe(200);
    expect(get()).toContain("new example");
    expect(briefText(skillParts(row!.approved!))).toContain("Changed brand voice");
    expect(referenceText([row!],undefined,niOnly)).not.toContain("Changed brand voice");
    expect((await save("pause",draft,2)).status).toBe(200);
    expect(get()).toContain("forty minutes");
  });
  it.each(retired)("removes %s from Brain and rejects edits from stale clients", async topic=>{
    const result=await (await GET(new Request(url))).json();
    expect(result.pages.map((p:{id:string})=>p.id)).not.toContain(topic);
    expect((await PUT(new Request(url,{method:"PUT",body:JSON.stringify({
      topic,action:"draft",revision:0,content:"Old open tab",
    })}))).status).toBe(400);
    expect(insert).not.toHaveBeenCalled();
  });
  it("replaces only the approved skill, preserves the previous version while editing and restores the default",async()=>{
    const topic="ni-email";
    const formats={Email:true,Blog:false,Social:false};
    const text="## Writing style\nA new custom instruction.\n"+("A short line. ".repeat(185)).trim();
    const save=(action:string,content:string,revision:number)=>PUT(new Request(url,{method:"PUT",body:JSON.stringify({topic,action,content,revision})}));
    const loaded=()=>referenceText(row?[row]:[],undefined,formats);
    expect(loaded()).toContain("After the last dish is dry");
    expect((await save("draft",text,0)).status).toBe(200);
    expect(loaded()).not.toContain("A new custom instruction");
    auth.mockResolvedValueOnce({access:"marketing",id:"staff"});
    expect((await save("approve",text,1)).status).toBe(403);
    expect((await save("approve",text,1)).status).toBe(200);
    expect(loaded()).toContain("A new custom instruction");
    expect(loaded()).not.toContain("After the last dish is dry");
    expect(loaded()).toContain("Sassy+Co · Email");
    expect(loaded()).not.toContain("Sassy+Co · Social");
    expect((await save("draft",text+" updated",2)).status).toBe(200);
    expect(loaded()).not.toContain("updated");
    expect((await save("pause",text+" updated",3)).status).toBe(200);
    expect(loaded()).toContain("After the last dish is dry");
    expect(loaded()).not.toContain("A new custom instruction");
    expect((await save("draft","## Title\n"+"x".repeat(skillLimit),4)).status).toBe(400);
    expect((await save("draft","## Title",4)).status).toBe(400);
    expect((await save("draft","a stale brand notes editor",4)).status).toBe(400);
  });
  it("uses only the relevant integration guide and keeps approvals independent from connection settings",async()=>{
    const topic="integration-faire";
    const formats={Email:false,Blog:false,Social:false,Integrations:[topic]};
    const text="## What Sage should check\nMatch deposits to the retailer invoice.";
    const save=(action:string,revision:number,content=text)=>PUT(new Request(url,{method:"PUT",body:JSON.stringify({topic,action,revision,content})}));
    const read=()=>referenceText(row?[row]:[],undefined,formats);
    const original=read();
    expect(original).toContain("Match the Faire order");
    expect(original).not.toContain("Match the seller SKU");
    expect((await save("draft",0,"plain text")).status).toBe(400);
    expect((await save("draft",0,text.repeat(40))).status).toBe(400);
    auth.mockResolvedValueOnce({access:"marketing",id:"staff"});
    expect((await save("draft",0)).status).toBe(200);
    expect(read()).toBe(original);
    auth.mockResolvedValueOnce({access:"admin",id:"admin"});
    expect((await save("approve",1)).status).toBe(403);
    expect((await save("approve",1)).status).toBe(200);
    expect(read()).toContain("Match deposits");
    expect(read()).not.toContain("Match the Faire order");
    expect(referenceText([row!])).not.toContain("Match deposits");
    expect(referenceText([row!],undefined,{...formats,Integrations:[]})).not.toContain("Match deposits");
    expect(referenceText([row!],{},formats)).not.toContain("Match deposits");
    expect(referenceText([row!],undefined,formats,["ni-copy-shopper"])).not.toContain("Match deposits");
    expect((await save("draft",2,text+" Verify dates.")).status).toBe(200);
    expect(read()).not.toContain("Verify dates");
    expect((await save("pause",3,text+" Verify dates.")).status).toBe(200);
    expect(read()).toBe(original);
  });
  it("starts with reviewable, inactive topics and never trusts client approval fields", async () => {
    const result = await (await GET(new Request(url))).json();
    expect(result.pages).toHaveLength(topics.length);
    expect(result.pages.every((page: { current: unknown }) => !page.current)).toBe(true);
    auth.mockResolvedValue({ access: "marketing", id: "staff" });
    expect((await send("draft", "My edit")).status).toBe(200);
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ approved: null, actor: "staff" }));
    expect((await send("approve", "My edit", 1)).status).toBe(403);
    expect((await send("pause", "My edit", 1)).status).toBe(403);
  });
  it("keeps the owner-approved version through a staff edit and allows pausing", async () => {
    expect((await send("approve", "unseen text")).status).toBe(409);
    expect((await send("approve")).status).toBe(200);
    auth.mockResolvedValueOnce({ access: "admin", id: "admin" });
    expect((await send("draft", "New wording", 1)).status).toBe(200);
    expect(row).toMatchObject({ approved: starter, content: "New wording", revision: 2 });
    expect((await send("pause", "New wording", 2)).status).toBe(200);
    expect(row).toMatchObject({ approved: null, content: "New wording" });
  });
  it("rejects stale saves and conflicting simultaneous writes", async () => {
    expect((await send("draft", "Changed", 1)).status).toBe(409);
    expect(insert).not.toHaveBeenCalled();
    insert.mockReturnValueOnce({ select: () => ({ single: () => ({ error: { code: "23505" } }) }) });
    expect((await send("draft")).status).toBe(409);
  });
  it("denies non-staff and rejects malformed changes", async () => {
    auth.mockResolvedValueOnce(null).mockResolvedValueOnce({ access: "rep" });
    expect((await GET(new Request(url))).status).toBe(403);
    expect((await send("draft")).status).toBe(403);
    expect((await send("draft", "  ")).status).toBe(400);
    expect((await send("draft", "x".repeat(1801))).status).toBe(400);
    expect((await send("activate")).status).toBe(400);
    expect(from).not.toHaveBeenCalled();
  });
});

it("keeps drafts, other brands and unrelated skills out of a photo brief", () => {
  const rows = topics.map(t => ({ topic: t.id, approved: "approved-" + t.id + "." }));
  expect(referenceText([])).toBe("");
  expect(referenceText([{topic: "company", approved: null}])).toBe("");
  expect(referenceText(rows)).toContain("approved-ni-social.");
  expect(referenceText(rows)).toContain("approved-sassy-social.");
  const ni = referenceText(rows, { brand: "Natural Inspirations" });
  expect(ni).toContain("approved-ni.");
  expect(ni).toContain("approved-photo.");
  expect(ni).not.toContain("approved-sassy");
  expect(ni).not.toContain("approved-ni-social.");
  expect(referenceText(rows, { brand: "Sassy + Co" })).not.toContain("approved-ni.");
  expect(referenceText(rows, {})).not.toContain("approved-ni.");
});
