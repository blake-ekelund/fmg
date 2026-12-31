import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { articleStats, articleSlug } from "@/lib/studio/blog";
import { blogHtml, blogMarkdown } from "@/lib/studio/blogOutput";
import { blogPreflight } from "@/lib/studio/blogReview";
import { readSources, reading } from "@/lib/studio/blogSources";
import { block, parseDesign, reviewProblem, type Brand } from "@/lib/studio/design";
import { destination } from "@/lib/studio/transfer";

const {from}=vi.hoisted(()=>({from:vi.fn()}));
vi.mock("@/lib/supabaseServer",()=>({supabaseServer:{from}}));
const photo="https://test.invalid/storage/v1/object/public/media-kit/towel.jpg";
const meta="A small change on the shelf by the kitchen sink makes it easier to remember the last step in your evening routine.";
function draft(brand:Brand="NI"){
  return parseDesign({kind:"blog",brand,name:"Sink",brief:"Private planning",headline:"A change with crème",copy:"The kettle whistles.",
    alternates:["Private option","Another title"],article:{purpose:"ritual_howto",tags:["At home","Evenings"],description:meta,
      excerpt:"A small change.",image:photo,alt:"A towel",checks:"Private question",sources:[{url:reading.hands,support:"Private note"}]},
    blocks:[{type:"text",text:"Read the hand guide. <script>bad()</script>",label:"hand guide",href:reading.hands}]});
}
beforeEach(()=>vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL","https://test.invalid"));
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.resetAllMocks()});

describe("Blog publishing boundary",()=>{
  it.each(["NI","Sassy"] as const)("passes editable %s blocks and public metadata only",brand=>{
    const d=draft(brand);
    expect(reviewProblem(d)).toBe("");
    const output=destination(d,"id","actor");
    expect(output.href).toBe("/marketing/blog/id");
    expect(output.row).toMatchObject({slug:"a-change-with-creme",status:"draft",brand,title:d.headline,
      hero_image_url:photo,seo_meta:meta,description:"A small change.",purpose:"ritual_howto",audience:"d2c",
      tags:brand==="NI"?["Rituals","At home","Evenings"]:["At home","Evenings"]});
    const html=blogHtml(d);
    expect(html).toContain(reading.hands);
    expect(html).not.toContain("<script>");
    expect(html.match(/Shop the story/g)?.length??0).toBe(brand==="NI"?0:1);
    expect(blogMarkdown(d)).toContain("[hand guide](<"+reading.hands+">)");
    expect(JSON.stringify([output,html,blogMarkdown(d)])).not.toContain("Private");
    expect(articleSlug(d)).toBe("a-change-with-creme");
  });
  it("preserves old blog drafts and never carries article notes into another format",()=>{
    const d=draft();
    expect(reviewProblem({...d,article:undefined})).toBe("");
    expect(parseDesign({...d,kind:"email"}).article).toBeUndefined();
    expect(articleStats(d).warnings.join(" ")).toContain("600–900");
    expect(articleStats(draft("Sassy")).warnings.join(" ")).toContain("400–700");
  });
  it.each(["/blogs/archives","https://redek.io/blog/old","https://sassyandco.com/products/123-00-02","/bl%6fg/old"])("rejects previous posts or crossed products %s",href=>{
    const d=draft();
    d.blocks[0].href=href;
    expect(reviewProblem(d)).toBeTruthy();
  });
  it("rejects unsafe paths and medical claims and checks metadata before review",()=>{
    const d=draft();
    expect(()=>parseDesign({...d,article:{image:"https://example.org/photo"}})).toThrow();
    expect(()=>parseDesign({...d,article:{sources:[{url:"javascript:bad()"}]}})).toThrow();
    expect(reviewProblem({...d,copy:"This cures eczema."})).toMatch(/claim/);
    expect(reviewProblem({...draft("Sassy"),copy:"A vegan lip butter"})).toMatch(/vegan/);
    expect(reviewProblem({...d,blocks:[block("text",{text:"More",label:"Gone",href:"/quiz"})]})).toMatch(/exactly/);
    expect(reviewProblem({...d,article:{...d.article!,description:""}})).toMatch(/description/);
    expect(articleStats({...d,article:{...d.article!,description:"Short"}}).warnings.join(" ")).toMatch(/110/);
    expect(reviewProblem({...d,copy:"TODO"})).toMatch(/placeholder/);
    expect(reviewProblem({...d,copy:"Dermatologists recommend it."})).toMatch(/two relevant sources/);
    expect(reviewProblem({...d,article:{...d.article!,alt:""}})).toMatch(/cover/);
  });
  it("blocks unverified NI product links and checks prices beside matched products",async()=>{
    const d=draft();
    const fetch=vi.fn(async(url:string)=>url===photo?new Response(null,{headers:{"content-type":"image/jpeg"}}):
      Response.json({products:[{handle:"cream",title:"Cream",variants:[{sku:"123",available:true,price:"15.00"}]}]}));
    vi.stubGlobal("fetch",fetch);
    from.mockReturnValue({select:()=>({eq:()=>({in:async()=>({data:[{part:"123",msrp:15,storefront_in_stock:true}]})})})});
    d.blocks=[block("text",{text:"Cream $28",label:"Cream",href:"/products/wrong"})];
    await expect(blogPreflight(d)).rejects.toThrow(/availability/);
    d.blocks[0].href="/products/cream";
    await expect(blogPreflight(d)).rejects.toThrow(/price/);
    d.blocks[0].text="Cream $15";
    await blogPreflight(d);
    expect(fetch.mock.calls.every(([url])=>url===photo || url.startsWith("https://www.naturalinspirations.com/products.json"))).toBe(true);
  });
  it("rejects unavailable Sassy SKUs",async()=>{
    vi.stubGlobal("fetch",vi.fn(async()=>new Response(null,{headers:{"content-type":"image/jpeg"}})));
    from.mockReturnValue({select:()=>({eq:()=>({in:async()=>({data:[{part:"123-00-02",storefront_channel:"both",storefront_in_stock:false}]})})})});
    const d=draft("Sassy");
    d.blocks=[block("text",{text:"Queen",label:"Queen",href:"/products/123-00-02"})];
    await expect(blogPreflight(d)).rejects.toThrow(/stock/);
  });
  it("limits research to fixed pages and flags missing evidence",async()=>{
    const fetch=vi.fn().mockResolvedValueOnce(new Response("<main><script>hidden</script>"+("skin ".repeat(130))+"</main>",{headers:{"content-type":"text/html"}}))
      .mockResolvedValueOnce(new Response("",{status:404}));
    vi.stubGlobal("fetch",fetch);
    await expect(readSources(["https://example.org"])).rejects.toThrow();
    await expect(readSources(["constructor"])).rejects.toThrow();
    const pages=await readSources(["hands","hands","testing"]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(pages[0].text).toContain("skin");
    expect(pages[0].text).not.toContain("hidden");
    expect(pages[1].unavailable).toBe(true);
  });
});
