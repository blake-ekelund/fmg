import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {block,parseDesign,reviewProblem,starter} from "@/lib/studio/design";
import {renderStudioEmail} from "@/lib/studio/reactEmail";
import {isSassy,sassyProduct,sassyWarnings} from "@/lib/studio/sassy";
import {sassyPreflight} from "@/lib/studio/niReview";

const {from}=vi.hoisted(()=>({from:vi.fn()}));
vi.mock("@/lib/supabaseServer",()=>({supabaseServer:{from}}));
const skus=["123-00-06","123-00-02","123-00-04"];
const d=parseDesign({...starter("email","Sassy"),sassyCampaign:"quiz",name:"At dinner",headline:"The bill just landed",copy:"Three hand crèmes for three kinds of friend.",
  blocks:[block("hero",{text:"Who grabbed the bill?"}),...skus.map((sku,i)=>block("button",{treatment:"pick",text:["Left my bag at home","Paid it already","Added a tip"][i],href:"/products/"+sku}))]});
beforeEach(()=>{
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL","https://test.invalid");
  vi.stubGlobal("fetch",vi.fn(async()=>new Response(null,{headers:{"Content-Type":"image/png"}})));
  from.mockImplementation(()=>({select(){return this},eq(){return this},in(){return this},
    data:skus.map(part=>({part,storefront_channel:"both",storefront_in_stock:true,msrp:15}))}));
});
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs()});
it("gives Sassy its own logo, shout, quiz answers and FMG unsubscribe link",async()=>{
  expect(isSassy(d)).toBe(true);
  expect(reviewProblem(d)).toBe("");
  const html=await renderStudioEmail(d);
  expect(html).toContain("sassy-logo-pink");
  expect(html).toContain("https://sassyandco.com/products/123-00-06");
  expect(html).toContain("{{unsubscribeUrl}}");
  expect(html.match(/<h1\b/g)).toHaveLength(1);
  expect(html).not.toContain("naturalinspirations");
  await expect(sassyPreflight(d)).resolves.toBeUndefined();
});
it("uses the correct channel and blocks inaccurate lip butter and quiz claims",()=>{
  expect(sassyProduct("123-00-06","wholesale")).toBeNull();
  expect(sassyProduct("123-00-06","both")).toBe("https://sassyandco.com/products/123-00-06");
  expect(reviewProblem({...d,copy:"Vegan lip butter"})).toMatch(/vegan/);
  expect(reviewProblem({...d,blocks:d.blocks.slice(0,3)})).toMatch(/quiz/);
  expect(reviewProblem({...d,copy:"Natural Inspirations"})).toMatch(/brand/);
  expect(sassyWarnings({...d,copy:"Indulge in a ritual"}).length).toBeGreaterThan(0);
  expect(()=>parseDesign({...d,blocks:[block("text",{treatment:"scent"})]})).toThrow();
});
it("keeps the printed price bound to the product",async()=>{
  const incorrect={...d,blocks:d.blocks.map((b,i)=>i===1?{...b,text:"Hand crème $7"}:b)};
  await expect(sassyPreflight(incorrect)).rejects.toThrow("123-00-06");
});
