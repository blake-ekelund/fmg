import {blockEditSchema} from "./edits";
import type { HelpTool } from "@/lib/assistant/helpTools";
import { change as projectChange, projectOptions } from "@/lib/projects/server";
import { BLOG_PURPOSES } from "@/lib/blog/meta";
import { reading, readSources } from "./blogSources";
import { articleProblem, articleStats } from "./blog";
import { campaigns,treatments } from "./ni";
import { sassyCampaigns, sassyTreatments, sassyProblem } from "./sassy";
import { checkNiDraft,niInspiration } from "./niReview";
import { blocksFor, brands, choice, field, kinds, layouts, object, parseDesign, stages, stored, tones, aligns, StudioError, type Brand } from "./design";
import { checkAccess, listDesigns, recordView, validId, writeDesign } from "./store";
import { pages, websiteSource } from "./website";
import { checkProductEmail, studioProducts, type ProductMatch } from "./products";

// Keys are distinct per assistant request. Never reuse one user's lookup in another turn.
const lookups = new WeakMap<object, Map<Brand,ProductMatch[]>>();

const string = { type: "string" };
const brandNames = Object.keys(brands) as Brand[];
const brand = { type: "string", enum: brandNames };
const schema = {
  type: "object",
  properties: {
    kind: { type: "string", enum: kinds }, brand, name: string, brief: string, headline: string, copy: string, ratio: string,
    niCampaign:{type:"string",enum:campaigns,description:"NI email playbook and editorial theme. Include on new NI emails and rebuilds."},
    sassyCampaign:{type:"string",enum:sassyCampaigns,description:"Sassy+Co playbook. Include on new Sassy emails and rebuilds."},
    alternates:{type:"array",items:string,maxItems:2,description:"Two alternate subjects or article titles"},
    audience: { type: "string", enum: ["d2c", "wholesale", "both"], description: "Email, blog or social audience" },
    facebook:{type:"string",description:"Distinct Facebook message. copy holds the full Instagram caption."},
    socialMode:{type:"string",enum:["feed","reel"]},
    article:{type:"object",description:"Studio blog details. checks and source notes stay private.",properties:{
      purpose:{type:"string",enum:BLOG_PURPOSES.map(p=>p.value)},slug:string,description:string,excerpt:string,
      tags:{type:"array",items:string,maxItems:3},image:string,alt:string,checks:string,
      sources:{type:"array",maxItems:8,items:{type:"object",properties:{url:string,support:string}}},
    }},
    page: string, base: string, target: string,
    blocks: { type: "array", items: { type: "object", required: ["type"], properties: {
      type: { type: "string", enum: [...new Set(Object.values(blocksFor).flat())] },
      treatment:{type:"string",enum:[...new Set([...treatments,...sassyTreatments])],description:"Pair on adjacent spotlights. NI scent, step, ingredient or signoff on text. Sassy chat or fact on text, pick on buttons."},
      origin:{type:"string",enum:["original","ai","unknown"]},
      text: string, detail: string, label: string, kicker: string, image: string, alt: string, href: string,
      align: { type: "string", enum: aligns }, tone: { type: "string", enum: tones }, layout: { type: "string", enum: layouts },
    } } },
  },
};

export const studioTool: HelpTool = {
  page: "/studio",
  status: "Working in Studio…",
  def: {
    name: "studio",
    description: [
      "Default for every new social post, blog, article, standalone email and newsletter, including Dashboard, Chat and follow-up confirmations like Build it. Create an editable React Email draft in Studio. Also use for other Studio creative work. Never approve, submit, send, generate paid images or publish.",
      "list for recent designs (optional query and stage). read by id for full design, revision and feedback. create one design per format with name, kind, brand, brief, content and blocks. revise requires id, latest revision and only changed design fields. For existing block copy use blockEdits, omitting design.blocks. Only send the full ordered list for structural, photo or layout changes. Keep the rest intact. Locked designs need a person to reopen. On conflict read again and ask before overwriting.",
      "Email headline=subject copy=preheader. Call products with brand, audience, products (1-5 product names or part numbers) for existing front photos in url, optional same-SKU additional photos and shop.href verified by SKU when available. For product emails pair a short hero with a spotlight containing the matching front photo. Both accept kicker, text (headline), detail, label (button), href, image, alt, tone and align. Hero photo optional. Spotlight image required, align sets photo side. Brand logo and unsubscribe footer are automatic. Blog kind=blog headline=title copy=intro. Include article, two alternates, then blocks. For an inline link use an exact phrase from text as label and add href. Use sources with topics to read relevant dermatology pages before making skin claims. Both also use heading/text/button/image/divider blocks, plain text in text, href for buttons. Use only public FMG photos from products or find_images.",
      "Social copy=Instagram caption, facebook=separate Facebook message, socialMode=feed or reel storyboard. Include origin and alt for each photo. 1–10 slide blocks with layout, tone, kicker, text=headline (140 chars), detail=body, label=price/CTA/attribution. Use cover, product or photo for an image. Image copy=Higgsfield scene prompt, ratio e.g. 4:5, 1–10 reference blocks with image URLs.",
      "Website: call pages with brand then page with brand and page slug for current sections. Set design.page, base from result and target section id (empty for new). One block: NI statement (kicker, text, detail), Sassy banner (kicker, text, label, href, tone), or either brand feature (banner fields plus detail, image, alt and align left/right). Never change page version on an old design without review.",
    ].join(" "),
    input_schema: {
      type: "object", required: ["action"],
      properties: { action: { type: "string", enum: ["list", "read", "create", "revise", "pages", "page", "products", "inspiration", "sources"] },
        topics:{type:"array",items:{type:"string",enum:Object.keys(reading)},minItems:1,maxItems:3},
        products: {type:"array", items:string, minItems:1, maxItems:5},
        audience: {type:"string",enum:["d2c","wholesale","both"]},
        socialRule:{type:"string",description:"For social, quote a short exact excerpt from the applicable brand’s Social skill. No other source."},
        socialEdit:{type:"string",description:"One short, public description of a visible creative choice in the draft illustrating that rule. No internal notes."},
        artworkRule:{type:"string",description:"Exact short quote from the matching brand’s Artwork skill, if loaded."},
        artworkEdit:{type:"string",description:"One public line about the visual choice. No unverified inspection claims."},
        project_id: {type:"string",description:"For create only, link the new draft to this verified shared FMG project."},
        id: string, revision: { type: "integer" }, query: string, stage: { type: "string", enum: Object.keys(stages) },
        blockEdits:blockEditSchema, design: schema, brand, page: string, note: { type: "string", description: "Short summary of your edit for version history." } },
    },
  },
  async run(input, ctx) {
    checkAccess(ctx.role);
    if(input.action==="sources")return {result:await readSources(input.topics)};
    if(input.action==="inspiration"){
      return {result:await niInspiration(ctx,choice(input.audience??"d2c",["d2c","wholesale"] as const),choice(input.brand,brandNames))};
    }
    if (input.action === "products") {
      if (!Array.isArray(input.products) || !input.products.length || input.products.length > 5)
        throw new StudioError("Give one to five product names or SKUs.");
      const selected = choice(input.brand,brandNames);
      const result = await studioProducts(input.products.map(n=>field(n,120,"Product")),selected,
        choice(input.audience ?? "d2c", ["d2c","wholesale","both"] as const));
      const matches = lookups.get(ctx) ?? new Map<Brand,ProductMatch[]>();
      matches.set(selected,[...(matches.get(selected) ?? []),...result.found]);
      lookups.set(ctx,matches);
      return {result};
    }
    if (input.action === "list") {
      const query = field(input.query, 120, "Search").toLowerCase();
      return { result: (await listDesigns()).filter(d => (input.stage ? input.stage === d.stage : !stored(d.stage)) &&
        [d.name, d.kind, d.brand, d.excerpt].join(" ").toLowerCase().includes(query)).slice(0, 30)
        .map(({ id, name, kind, brand, stage, revision }) => ({ id, name, kind, brand, stage, revision })) };
    }
    if (input.action === "page" || input.action === "pages") {
      const b = choice(input.brand, brandNames);
      return { result: input.action === "pages" ? pages(b) : await websiteSource(b, field(input.page, 80, "Page")) };
    }
    const id = input.id || ctx.pathname?.match(/^\/studio\/([a-f0-9-]{36})$/i)?.[1];
    if (input.action === "read") {
      const { current, history } = await recordView(validId(id));
      return { result: { ...current, notes: history.filter(h => h.note).slice(0, 5).map(h => ({ revision: h.revision, actor: h.actor, note: h.note })) } };
    }
    if (input.action !== "create" && input.action !== "revise") throw new StudioError("Choose a Studio action.");
    if(input.blockEdits!==undefined)throw new StudioError("Read this design with Sage before editing blocks.");
    const design={...object(input.design)};
    if(input.action==="create" && design.kind==="email" && design.brand==="NI" && !design.niCampaign)
      design.niCampaign=design.audience==="wholesale"?"wholesale":"seasonal";
    if(input.action==="create" && design.kind==="email" && design.brand==="Sassy" && !design.sassyCampaign)
      design.sassyCampaign=design.audience==="wholesale"?"wholesale":"character";
    if(design.niCampaign||design.sassyCampaign)design.emailEngine="react";
    if (design.kind==="email" && (input.action==="create" || (design.sassyCampaign||design.niCampaign) && design.blocks && design.brand && design.name)) {
      const d=parseDesign(design);
      const items=lookups.get(ctx)?.get(d.brand) ?? [];
      if(input.action==="create")checkProductEmail(d,items);
      checkNiDraft(d,items);
      const problem=sassyProblem(d);
      if(problem)throw new StudioError(problem);
    }
    const projectId = input.action==="create" && input.project_id ? validId(input.project_id) : null;
    if(projectId && !(await projectOptions(ctx,"project",projectId)).some(p=>p.id===projectId))
      throw new StudioError("Choose an available project before saving.");
    const version = await writeDesign({
      action: "save", id: input.action === "create" ? undefined : validId(id),
      revision: input.revision, design, note: input.note,
    }, { userId: ctx.userId, role: ctx.role, sage: true });
    const href = "/studio/" + version.id;
    if(projectId){
      try { await projectChange(ctx,{action:"link_design",project_id:projectId,design_id:version.id},true); }
      catch { return {result:{id:version.id,href,saved:true,warning:"Draft saved, project link failed. Link this existing design only."},
        action:{label:"Draft saved · link to project in Studio",href}}; }
    }
    return { result: { id: version.id, revision: version.revision, name: version.design.name, stage: version.stage, href,
      ...(version.design.article && {editorial:{...articleStats(version.design),beforeReview:articleProblem(version.design)}}) },
      action: { label: "Open “" + version.design.name + "” in Studio", href } };
  },
};
