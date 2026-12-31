import { describe, expect, it, vi, afterEach, beforeEach } from "vitest";
import { block, parseDesign, reviewProblem, starter } from "@/lib/studio/design";
import { checkProductEmail, productLinks, shopperPrice } from "@/lib/studio/products";
import { EmailStream } from "@/lib/studio/emailStream";
import { emailBlocks } from "@/lib/studio/email";
import { renderBlocksToEmailHtml } from "@/lib/email/renderBlocks";
import { topics } from "@/lib/assistant/brainTopics";

vi.mock("@/lib/supabaseServer",()=>({supabaseServer:{}}));
const image = "https://test.invalid/storage/v1/object/public/media-kit/inventory_products/120-00-01/front/a.jpg";
const design = {...starter("email","NI"),name:"Test",headline:"A subject",copy:"Preview",
  blocks:[block("hero",{text:'One small "tube" } ] \\',detail:"<script>bad</script>",tone:"tint"}),
    block("spotlight",{image,text:"Hand crème",kicker:"2 oz",alt:"Green tube",label:"Shop mini",href:"/products/mini"})]};
beforeEach(()=>{vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL","https://test.invalid");});
afterEach(()=>vi.unstubAllEnvs());

describe("Studio email",()=>{
  it("withholds a conflicting shopper price for review without treating it as a discount",()=>{
    const shop = productLinks("NI",[{handle:"gel",variants:[{sku:"150-00-04",price:"22.00"}]}]);
    const price=shop.get("150-00-04")?.price;
    expect(shopperPrice("$24",price)).toMatchObject({price:null,priceWarning:expect.stringContaining("review")});
    expect(shopperPrice("$22",price)).toEqual({price:"$22"});
    expect(shopperPrice(null,price)).toEqual({price:null});
  });
  it("streams real completed sections across arbitrary splits and escaped strings, leaving out private notes",()=>{
    const raw = JSON.stringify({action:"create",design:{...design,brief:"private notes"},note:"edit"});
    for (const size of [1,7,133,raw.length]) {
      const stream = new EmailStream();
      const all = [];
      for (let i=0;i<raw.length;i+=size) all.push(...stream.push(raw.slice(i,i+size)));
      expect(all.map(d=>d.blocks.length)).toEqual([0,1,2]);
      expect(all.at(-1)?.blocks).toEqual(design.blocks);
      expect(JSON.stringify(all)).not.toContain("private notes");
    }
  });
  it("skips non-email and read/list calls, untrusted URLs, invalid blocks and unfinished content",()=>{
    for (const request of [{action:"read",design},{action:"create",design:{...design,kind:"social"}}])
      expect(new EmailStream().push(JSON.stringify(request))).toEqual([]);
    const bad = {...design,blocks:[{...design.blocks[1],image:"https://external.test/ad.jpg"}]};
    expect(new EmailStream().push(JSON.stringify({action:"revise",design:bad})).some(d=>d.blocks.length)).toBe(false);
    expect(new EmailStream().push('{"action":"create","design":{"kind":"email","brand":"NI","blocks":[{"text":"hi').map(d=>d.blocks)).toEqual([[]]);
  });
  it.each(["NI","Sassy"] as const)("makes editable branded %s sections and a real footer",brand=>{
    const d = parseDesign({...design,brand});
    expect(reviewProblem(d)).toBe("");
    const blocks = emailBlocks(d);
    expect(blocks[0]).toMatchObject({type:"header",logoUrl:expect.stringContaining(brand==="NI"?"ni-logo-cream":"sassy-logo-pink")});
    expect(blocks[2]).toMatchObject({type:"section",stackOnMobile:true,columns:[{blocks:[{type:"image",src:image}]},{blocks:expect.any(Array)}]});
    const html = renderBlocksToEmailHtml(blocks,{previewText:d.copy});
    expect(html).toContain("{{unsubscribeUrl}}");
    expect(html).toContain("Green tube");
    expect(html).toContain("Shop mini");
    expect(html).toContain("/products/mini");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });
  it("catches incomplete product panels before requesting review",()=>{
    for(const patch of [{alt:""},{href:""},{image:""},{href:"https://www.naturalinspirations.com/"},{label:""}]) {
      expect(reviewProblem({...design,blocks:[{...design.blocks[1],...patch}]})).toBeTruthy();
    }
  });
  it("asks Sage to fix missing front photos, mismatched products and homepage buttons before saving",()=>{
    const found = [{url:image,shop:{href:"https://www.naturalinspirations.com/products/mini",title:"Mint"},additional:[]}];
    expect(()=>checkProductEmail(design,found)).not.toThrow();
    for (const patch of [{image:""},{href:"/"},{href:"/products/other"},{alt:""}])
      expect(()=>checkProductEmail({...design, blocks:[{...design.blocks[1],...patch}]},found)).toThrow();
    expect(()=>checkProductEmail({...design,blocks:[...design.blocks,block("text",{text:"word ".repeat(90)})]},found)).toThrow();
  });
  it("matches shop URLs by exact SKU, discards ambiguous and unsafe results",()=>{
    const item = {handle:"mint-mini",title:"Mint",variants:[{sku:"120-00-01"}]};
    expect(productLinks("NI",[item]).get("120-00-01")?.href).toBe("https://www.naturalinspirations.com/products/mint-mini");
    expect(productLinks("NI",[item]).get("120-00-02")).toBeUndefined();
    expect(productLinks("NI",[item,{...item,handle:"gift-set"}]).get("120-00-01")).toBeNull();
    expect(productLinks("NI",[{...item,handle:"../other"}]).size).toBe(0);
  });
  it("keeps one email skill for each brand in Brain",()=>{
    const entries=topics.filter(t=>t.section==="Skills" && t.format==="Email");
    expect(entries.map(t=>t.id)).toEqual(["ni-email","sassy-email"]);
    expect(entries.every(t=>t.builtIn?.includes("## Check the finished email"))).toBe(true);
  });
});
