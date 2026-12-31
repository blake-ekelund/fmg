import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {block,parseDesign,reviewProblem,starter,type Design} from "@/lib/studio/design";
import {renderStudioEmail} from "@/lib/studio/reactEmail";
import {isNi,niLogo,niSku,niWarnings,pairStart} from "@/lib/studio/ni";
import {niPriceIssue,niPreflight,niInspiration} from "@/lib/studio/niReview";
import {EmailStream} from "@/lib/studio/emailStream";
import {studioTool} from "@/lib/studio/tool";
import {directTools} from "@/lib/assistant/direct";
const {from}=vi.hoisted(()=>({from:vi.fn()}));
vi.mock("@/lib/supabaseServer",()=>({supabaseServer:{from}}));
const origin="https://test.invalid";
const photo=(sku:string)=>origin+"/storage/v1/object/public/media-kit/inventory_products/"+sku+"/front/shot.jpg";
const products=[["110-00-08","lotion","25"],["130-00-02","butter","28"]];
const draft:Design={...starter("email","NI"),niCampaign:"bestsellers",headline:"Five minutes after the bath",copy:"Two ways to soften winter skin.",
  name:"Winter",alternates:["Keep one by the sink","An evening in January"],blocks:[
    block("hero",{text:"After the bath",detail:"A winter ritual."}),
    block("text",{text:"A little lavender.",treatment:"scent"}),
    ...products.map(([sku,name,price])=>block("spotlight",{treatment:"pair",text:name,detail:"$"+price,image:photo(sku),alt:name,label:"Shop "+name,href:"/products/"+name})),
    block("text",{treatment:"step",kicker:"At the sink",text:"Pat hands dry."}),
    block("text",{treatment:"step",text:"Warm the lotion."}),
    block("text",{treatment:"ingredient",kicker:"Shea butter",text:"A rich finish."}),
  ]};
const ctx={userId:"staff",origin,role:"admin" as const,authorization:"Bearer test"};
beforeEach(()=>{
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL",origin);
  from.mockReset().mockImplementation((name:string)=>({
    select(){return this},eq(){return this},order(){return this},limit(){return this},in(){return this},
    data:name==="inventory_products"?products.map(([part,,msrp])=>({part,msrp,storefront_in_stock:true})):[]
  }));
  vi.stubGlobal("fetch",vi.fn(async(url:string)=>url.includes("products.json")?
    Response.json({products:products.map(([sku,handle,price])=>({handle,variants:[{sku,price,available:true}]}))}):
    new Response(null,{headers:{"Content-Type":"image/png"}})));
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()});
describe("NI skill in Studio",()=>{
  it("renders an editable NI email with paired products, steps and only one unsubscribe token",async()=>{
    const d=parseDesign(draft);
    expect(d.alternates).toEqual(draft.alternates);
    expect(reviewProblem(d)).toBe("");
    expect(niSku(d.blocks[2].image)).toBe("110-00-08");
    expect(pairStart(d.blocks,2)).toBe(true);
    expect(pairStart(d.blocks,3)).toBe(false);
    const html=await renderStudioEmail(d);
    expect(html).toContain("Figtree");
    expect(html).toContain("At the sink");
    expect(html).toContain("Shea butter");
    expect(html).toContain("data-studio-block=\"6\"");
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html.match(/{{unsubscribeUrl}}/g)).toHaveLength(1);
    expect(html).not.toContain("RESEND_");
    expect(html).not.toContain("Keep one by the sink");
    expect(html).not.toContain(d.copy);
    expect(html).toContain("7925 Stone Creek");
    expect(html).toContain(niLogo.split("?")[0]);
    await expect(niPreflight(d)).resolves.toBeUndefined();
  });
  it("streams NI rebuilds as block boundaries arrive",()=>{
    const frames=new EmailStream().push(JSON.stringify({action:"revise",id:"existing",revision:1,
      design:{kind:"email",brand:"NI",name:draft.name,niCampaign:draft.niCampaign,headline:draft.headline,copy:draft.copy,blocks:draft.blocks}}));
    expect(frames.map(d=>d.blocks.length)).toEqual([0,1,2,3,4,5,6,7]);
    expect(frames.every(isNi)).toBe(true);
  });
  it("keeps other brands and classic designs isolated",()=>{
    expect(isNi(parseDesign({...draft,brand:"Sassy"}))).toBe(false);
    expect(parseDesign({...draft,niCampaign:undefined}).blocks[2].treatment).toBeUndefined();
    expect(isNi(parseDesign({...draft,emailEngine:"blocks"}))).toBe(false);
    expect(()=>parseDesign({...draft,blocks:[block("hero",{treatment:"pair"})]})).toThrow();
  });
  it("catches prices swapped between products, missing prices and mismatched SKU links",async()=>{
    expect(niPriceIssue("$25.00","25")).toBe("");
    expect(niPriceIssue("$28","25")).not.toBe("");
    expect(niPriceIssue("$25",null)).not.toBe("");
    for(const patch of [{detail:"$28"},{href:"/products/butter"}]){
      await expect(niPreflight({...draft,blocks:draft.blocks.map((b,i)=>i===2?{...b,...patch}:b)})).rejects.toThrow("110-00-08");
    }
  });
  it("keeps approval on hold for uncertain stock, unsupported claims, or missing photos",async()=>{
    expect(reviewProblem({...draft,audience:"both"})).toMatch(/separate/i);
    expect(reviewProblem({...draft,audience:"wholesale"})).toMatch(/pricing/i);
    expect(reviewProblem({...draft,copy:"Heals eczema"})).toMatch(/claim/);
    expect(reviewProblem({...draft,blocks:[block("spotlight",{text:"Dry oil"})]})).toMatch(/photo/);
    expect(reviewProblem({...draft,blocks:[block("button",{text:"Shop",href:"https://elsewhere.invalid"})]})).toMatch(/NI shop/);
    expect(niWarnings({...draft,headline:"Elevate your routine!"}).length).toBeGreaterThan(0);
    vi.stubGlobal("fetch",vi.fn(async()=>new Response(null,{status:429})));
    await expect(niPreflight(draft)).rejects.toThrow(/verify stock/);
  });
  it("allows read-only inspiration in private Chat and returns no invented examples",async()=>{
    const req={action:"inspiration",brand:"NI",audience:"d2c"};
    const response=await directTools([studioTool])[0].run(req,ctx);
    expect(response.result).toMatchObject({examples:[],campaigns:[]});
    expect(response.action).toBeUndefined();
    await expect(niInspiration(ctx,"d2c")).resolves.toMatchObject({examples:[]});
    expect(fetch).not.toHaveBeenCalled();
  });
});
