import {beforeEach,describe,it,expect,vi} from "vitest";
import {GET,POST} from "@/app/api/products/copy-review/route";
import {copySkillsFor, draftProductCopy, getProductCopy} from "@/lib/assistant/copyTools";
import {projectCopyAudience} from "@/lib/assistant/productCopySkills";
import {referenceText} from "@/lib/assistant/brain";
import {sassyClaimProblem} from "@/lib/sassyClaims";
import {block, starter} from "@/lib/studio/design";
import {articleProblem, newArticle} from "@/lib/studio/blog";
import {sassyProblem} from "@/lib/studio/sassy";
import {socialProblem} from "@/lib/studio/social";
import {topics} from "@/lib/assistant/brainTopics";
import {audienceFor, checkCopy, parseFields, type Facts} from "@/lib/assistant/copyReview";
import {listingDescription, type Fmg} from "@/lib/marketplaceCompare";
import {canReview} from "@/lib/assistant/direct";

const {auth,from,insert,rpc}=vi.hoisted(()=>({auth:vi.fn(),from:vi.fn(),insert:vi.fn(),rpc:vi.fn()}));
vi.mock("@/lib/email/server-auth",()=>({requireInternalUser:auth}));
vi.mock("@/lib/supabaseServer",()=>({supabaseServer:{from,rpc}}));

const lotion:Facts={part:"110-00-09",brand:"NI",size:"12oz",product_name:null,display_name:"Hand + Body Lotion",product_form:"Lotion",
  fragrance:"Orange Ginger",msrp:25,case_pack:6,moq:1,barcode:null,collection:null,infused_with:null,
  notes:{top:"Orange"},storefront_in_stock:true,storefront_channel:"both",copy:{ingredients:"Shea butter",longDescription:"Old wording"}};
const kit:Facts={...lotion,brand:"Sassy",case_pack:4,part:"410-00-04",product_form:"GRWM gift set",copy:{ingredients:"beeswax"}};
const formats={Email:false,Blog:false,Social:false};
const ctx={role:"owner" as const,userId:"staff",origin:"https://test.invalid",authorization:"",pathname:"/products/110-00-09"};
const url=ctx.origin+"/api/products/copy-review";
const id="5be581a0-e8ba-4582-bdea-b06b098793b7";
const post=(v:object={})=>POST(new Request(url,{method:"POST",body:JSON.stringify({id,revision:2,channel:"shopper",confirm:true,action:"approve",...v})}));
const row={id,revision:2,basis:lotion,channel:"shopper",part:lotion.part,proposed:{longDescription:"Orange peel, then ginger."}};
const fake=(data:unknown)=>{
  const builder={select:()=>builder,eq:()=>builder,not:()=>builder,order:()=>builder,limit:()=>builder,abortSignal:()=>({data}),maybeSingle:()=>({data}),insert};
  return builder;
};
beforeEach(()=>{
  vi.resetAllMocks();
  auth.mockResolvedValue({id:"staff",access:"owner"});
  from.mockImplementation(name=>fake(name==="sage_copy_sources"?lotion:name==="sage_brain_current"?[]:null));
  insert.mockResolvedValue({error:null});
  rpc.mockResolvedValue({data:true});
});

describe("Product copy skills",()=>{
  it("uses the exact SKU brand for one or both audiences, including approved replacements",()=>{
    const ids=topics.filter(t=>t.copyAudience).map(t=>t.id);
    expect(ids).toEqual(["ni-copy-shopper","ni-copy-wholesale","sassy-copy-shopper","sassy-copy-wholesale"]);
    expect(copySkillsFor(lotion,"both")).toEqual(ids.slice(0,2));
    expect(copySkillsFor(kit,"both")).toEqual(ids.slice(2));
    expect(audienceFor("search")).toBe("shopper");
    expect(audienceFor("faire")).toBe("wholesale");
    for(const topic of ids){
      const rows=ids.map(id=>({topic:id,approved:"## Custom\nOnly "+id+"."}));
      const prompt=referenceText(rows,undefined,formats,[topic]);
      for(const id of ids)expect(prompt.includes("Only "+id+".")).toBe(topic===id);
      expect(prompt).not.toContain("Check the product first");
      expect(referenceText([],undefined,formats,[topic])).toContain("Check the product first");
      expect(referenceText(rows,undefined,formats)).toBe("");
      const photo=referenceText(rows,{brand:"Natural Inspirations"});
      expect(photo).toContain("Natural Inspirations · Master brand guide");
      expect(photo).toContain("Natural Inspirations · Artwork");
      for(const id of ids)expect(photo).not.toContain("Only "+id+".");
    }
  });
  it.each(["rich in antioxidants","all-natural","no added fragrance","women-owned"])("requests evidence for NI wording %s",claim=>{
    expect(checkCopy(lotion,"shopper",{shortDescription:claim}).checks.join(" ")).toContain("Give the source");
  });
  it.each(["224-00-01","411-00-07"])("holds holiday SPF for %s in both destinations",part=>{
    for(const channel of ["shopper","wholesale"] as const){
      const product={...kit,part,copy:{},display_name:"SPF 30 Lip Butter"};
      expect(checkCopy(product,channel,{shortDescription:"SPF 30"}).errors.join(" ")).toContain("holiday");
      expect(checkCopy(product,channel,{shortDescription:"Mint lip butter"}).errors).toEqual([]);
    }
  });
  it("distinguishes everyday names from unsupported claims and holiday links",()=>{
    expect(sassyClaimProblem("Bestie SPF 30 Lip Butter","223-00-04")).toBe("");
    expect(sassyClaimProblem("SPF 30 Lip Butter","https://sassyandco.com/products/224-00-01")).toMatch(/holiday/);
    expect(sassyClaimProblem("Holiday mint lip butter with SPF 30")).toMatch(/holiday/);
    expect(sassyClaimProblem("Vegan Hot Mess lip butter")).toMatch(/vegan/);
    expect(sassyClaimProblem("She blocks 97% of rays")).toMatch(/verified/);
    expect(sassyClaimProblem("She lifts your mood")).toMatch(/verified/);
  });
  it("holds unconfirmed holiday SPF wording at all three Studio reviews",()=>{
    const copy="Ho Ho Glow mint lip butter SPF 30";
    expect(sassyProblem({...starter("email","Sassy"),copy,emailEngine:"react",sassyCampaign:"gifting"})).toMatch(/holiday/);
    expect(socialProblem({...starter("social","Sassy"),socialMode:"feed",copy,facebook:"Find your favorite."})).toMatch(/holiday/);
    expect(articleProblem({...starter("blog","Sassy"),copy,blocks:[block("text",{text:"The gift list."})],
      article:{...newArticle(),slug:"holidays",description:"Gift guide",excerpt:"A list",tags:["Gifts","Winter"],image:"box.jpg",alt:"Box"}})).toMatch(/holiday/);
  });
  it("keeps buyer projects and shopper projects distinct",()=>{
    expect(projectCopyAudience("Place it on a wholesale line sheet")).toBe("wholesale");
    expect(projectCopyAudience("Write a retail shopper description")).toBe("shopper");
    expect(referenceText([{topic:"sassy",approved:"Other brand"}],undefined,formats,["ni-copy-shopper"])).not.toContain("Other brand");
  });
  it("gets the SKU and both guides from FMG when no part was typed",async()=>{
    const output=await getProductCopy.run({audience:"both"},ctx);
    expect(output.result).toMatchObject({case_pack:6,msrp:25,skills:["ni-copy-shopper","ni-copy-wholesale"]});
    expect(JSON.stringify(output.result)).toContain("Orange peel first");
    expect(JSON.stringify(output.result)).not.toContain("Hot Mess");
  });
  it("creates separate, linked drafts and never writes storefront fields",async()=>{
    const output=await draftProductCopy.run({versions:{shopper:{shortDescription:"Bright citrus"},wholesale:{headline:"Beside the towels"}}},ctx);
    expect(output.action).toMatchObject({href:expect.stringContaining("/products/copy-review/")});
    const rows=insert.mock.calls[0][0];
    expect(rows).toHaveLength(2);
    expect(rows[0].group_id).toBe(rows[1].group_id);
    expect(rows[0].original.longDescription).toBe("Old wording");
    expect(rows[1].original).toEqual({});
    expect(rpc).not.toHaveBeenCalled();
    expect(canReview("draft_product_copy",{})).toBe(true);
    expect(canReview("update_product_copy",{})).toBe(false);
  });
  it("rejects mismatched, unsafe or empty fields across destinations",()=>{
    expect(parseFields("shopper",{description:"Wrong field"})).toBeNull();
    expect(parseFields("shopper",{benefits:"<img>"})).toBeNull();
    expect(parseFields("shopper",{howToUse:"  "})).toBeNull();
    expect(parseFields("markettime",{description:"Good"})).toEqual({description:"Good"});
  });
  it.each(["Under $25","Case packs of 12 or 24.","6 oz","ExSeed®","Heals eczema","Wholesale price $10"])("catches %s",async headline=>{
    const output=await draftProductCopy.run({versions:{wholesale:{headline}}},ctx);
    expect(output.result).toHaveProperty("error");
    expect(insert).not.toHaveBeenCalled();
  });
  it("checks gift sets, SPF and missing ingredients even if the copy leaves them out",()=>{
    const bad=checkCopy(kit,"wholesale",{description:"Vegan. Case pack of 12. Shields lips from the sun."});
    expect(bad.errors.length).toBeGreaterThanOrEqual(3);
    expect(bad.checks.join(" ")).toMatch(/SPF/);
    expect(bad.checks.join(" ")).toMatch(/quantit/);
    expect(checkCopy({...lotion,copy:{}},"shopper",{benefits:"Softens hands"}).checks.length).toBeGreaterThan(0);
    expect(checkCopy(lotion,"shelf",{text:"Orange peel and warm ginger. A light lotion to keep by the sink."})).toEqual({errors:[],checks:[]});
  });
  it("uses only the separate description for the selected marketplace",()=>{
    const f={long:"Shopper",siteCopy:{faire:"Buyer"}} as Fmg;
    expect(listingDescription(f,"faire")).toBe("Buyer");
    expect(listingDescription(f,"markettime")).toBe("Shopper");
    expect(listingDescription({...f,siteCopy:{faire:""}},"faire")).toBe("");
  });
});

describe("Approval boundary",()=>{
  it("denies unauthorized reviews and view-only writes",async()=>{
    auth.mockResolvedValueOnce(null).mockResolvedValueOnce({access:"operations"});
    expect((await GET(new Request(url))).status).toBe(403);
    expect((await post()).status).toBe(403);
    expect(from).not.toHaveBeenCalled();
  });
  it("blocks wrong destinations, unconfirmed changes and stale drafts",async()=>{
    from.mockImplementation(()=>fake(row));
    expect((await post({channel:"faire"})).status).toBe(400);
    expect((await post({confirm:false})).status).toBe(400);
    expect((await post({revision:1})).status).toBe(409);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("uses the signed-in reviewer and server version after checking every flagged fact",async()=>{
    from.mockImplementation(()=>fake({...row,proposed:{benefits:"Best seller"}}));
    expect((await post()).status).toBe(400);
    const evidence="Retail units report, January";
    expect((await post({evidence,actor:"forged",proposed:{benefits:"Different text"}})).status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("approve_sage_copy",{p_id:id,p_revision:2,p_actor:"staff",p_evidence:evidence});
    rpc.mockResolvedValue({data:false});
    expect((await post({evidence})).status).toBe(409);
  });
});
