import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { block, starter, parseDesign } from "@/lib/studio/design";
import { renderStudioEmail } from "@/lib/studio/reactEmail";
import { transfer } from "@/lib/studio/transfer";
import { renderRawHtmlEmail } from "@/lib/email/rawHtml";
import { emailBlocks } from "@/lib/studio/email";
import { isProductContextPhoto } from "@/lib/studio/products";

const {readVersion,insert}=vi.hoisted(()=>({readVersion:vi.fn(),insert:vi.fn()}));
vi.mock("@/lib/supabaseServer",()=>({supabaseServer:{from:()=>({insert})}}));
vi.mock("@/lib/studio/store",()=>({readVersion}));
const img="https://test.invalid/storage/v1/object/public/media-kit/inventory_products/120-00-01/front/a.jpg";
const email={...starter("email","NI"),name:"Travel edit",headline:"Something small",copy:"Preview only",blocks:[
  block("hero",{text:"Take it along",align:"center",detail:"Hello {{firstName}}",textRuns:[{value:"Take it",italic:true},{value:" along"}]}),
  block("spotlight",{image:img,alt:"Green tube",text:"Mint",kicker:"Mini hand crème",href:"/products/mini",label:"Shop the mini",tone:"tint"}),
  block("text",{text:"<script>bad()</script>"}),
  block("divider"),
]};
beforeEach(()=>{vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL","https://test.invalid");vi.resetAllMocks();});
afterEach(()=>vi.unstubAllEnvs());
it("keeps hand crème application photography and excludes back labels and infographics",()=>{
  expect(isProductContextPhoto({title:"Eucalyptus Mini Hand Creme Application",alt_text:"Hands applying a dollop of Natural Inspirations Eucalyptus Mini Hand Creme to the back of one hand."})).toBe(true);
  expect(isProductContextPhoto({title:"Eucalyptus Mini Hand Creme Back Label"})).toBe(false);
  expect(isProductContextPhoto({alt_text:"Back of a Natural Inspirations Eucalyptus Mini Hand Creme tube with green botanical label."})).toBe(false);
  expect(isProductContextPhoto({title:"Benefits infographic"})).toBe(false);
});
it.each(["NI","Sassy"] as const)("renders real %s React Email sections, responsive copy and safe merge fields",async brand=>{
  const raw=await renderStudioEmail({...email,brand});
  expect(raw).toContain("fmg-stack");
  expect(raw).toContain("@media");
  expect(raw).toContain("<em>Take it</em>");
  expect(raw).toContain("{{firstName}}");
  expect(raw).toContain(img);
  expect(raw).toContain(brand==="NI"?"ni-logo-cream":"sassy-logo-pink");
  expect(raw).toContain(brand==="NI"?"https://naturalinspirations.com/products/mini":"https://sassyandco.com/products/mini");
  expect(raw).not.toContain("<script>");
  expect(raw).toContain("&lt;script&gt;");
  expect(raw).not.toContain(email.copy);
  const ready=renderRawHtmlEmail(raw,{previewText:email.copy});
  expect(ready.match(/Preview only/g)).toHaveLength(1);
  expect(ready.match(/\{\{unsubscribeUrl\}\}/g)).toHaveLength(1);
});
it("renders the approved version on the server and preserves the legacy block path",async()=>{
  insert.mockResolvedValue({error:null});
  const saved={stage:"approved",revision:4,design:email,id:"id",output_id:"out"};
  readVersion.mockResolvedValue(saved);
  await expect(transfer("id",3,"user")).rejects.toThrow();
  expect(insert).not.toHaveBeenCalled();
  await expect(transfer("id",4,"user")).resolves.toBe("/templates?edit=out");
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({source:"html",raw_html:await renderStudioEmail(email),preview_text:email.copy,status:"draft"}));
  readVersion.mockResolvedValue({...saved,design:{...email,emailEngine:undefined}});
  await transfer("id",4,"user");
  expect(insert).toHaveBeenLastCalledWith(expect.objectContaining({source:"blocks",blocks:emailBlocks(email)}));
});
it("keeps emphasis through save, drops stale marks on rewrites and rejects untrusted images",async()=>{
  const parsed=parseDesign(email);
  expect(parsed.blocks[0].textRuns).toEqual(email.blocks[0].textRuns);
  expect(JSON.stringify(emailBlocks(parsed))).toContain("<em>Take it</em>");
  parsed.blocks[0].text="New title";
  expect(parseDesign(parsed).blocks[0].textRuns).toBeUndefined();
  await expect(renderStudioEmail({...email,blocks:[block("image",{image:"https://bad.invalid/x"})]})).rejects.toThrow();
});
