import { MAX_VARIATIONS, ratios } from "@/lib/images/higgsfield";
import { articleProblem, newArticle, type Article } from "./blog";
import { isBlogPurpose } from "@/lib/blog/meta";
import { photoOrigins, photoSource, socialProblem } from "./social";
import type { Slide } from "@/lib/social/design";
import { campaigns, treatments, niProblem } from "./ni";
import { sassyCampaigns, sassyTreatments, sassyProblem } from "./sassy";

export const formats = {
  email: "Email", social: "Social post", image: "AI image", blog: "Blog post", website: "Website",
};
export type Kind = keyof typeof formats;
export const kinds = Object.keys(formats) as Kind[];
export const brands = { NI: "Natural Inspirations", Sassy: "Sassy+Co" };
export type Brand = keyof typeof brands;
export const stages = { draft: "Draft", review: "In review", changes: "Changes requested", approved: "Approved", archived: "Archived", trash: "Trash" };
export type Stage = keyof typeof stages;
export const stored = (stage: Stage) => stage === "archived" || stage === "trash";
export const actions = { save: "Saved draft", submit: "Requested review", approve: "Approved", changes: "Requested changes", reopen: "Reopened draft", archive: "Archived", trash: "Moved to Trash", restore: "Restored as draft" };
export type Action = keyof typeof actions;
export const blockNames = {
  hero: "Hero", spotlight: "Product spotlight",
  heading: "Heading", text: "Text", image: "Photo", button: "Button", divider: "Divider",
  slide: "Slide", reference: "Reference", banner: "Banner", statement: "Statement", feature: "Image + text",
};
export type BlockType = keyof typeof blockNames;
export const blocksFor: Record<Kind, BlockType[]> = {
  email: ["hero", "spotlight", "heading", "text", "image", "button", "divider"],
  blog: ["heading", "text", "image", "button", "divider"],
  image: ["reference"], social: ["slide"], website: ["banner", "statement", "feature"],
};
export const limits = { email: 60, blog: 60, social: 10, image: 10, website: 1 };
export const layouts = ["cover", "product", "text", "cta", "photo", "quote"] as const;
export const tones = ["light", "tint", "dark"] as const;
export const aligns = ["left", "center", "right"] as const;
export type Run = { value:string; bold?:boolean; italic?:boolean; underline?:boolean };
export type Block = {
  origin?:typeof photoOrigins[number];
  treatment?: typeof treatments[number] | typeof sassyTreatments[number];
  textRuns?: Run[];
  detailRuns?: Run[];
  type: BlockType;
  text: string;
  detail: string;
  image: string;
  alt: string;
  label: string;
  href: string;
  kicker: string;
  layout: typeof layouts[number];
  tone: typeof tones[number];
  align: typeof aligns[number];
};
export type Design = {
  socialMode?:"feed"|"reel";
  facebook?:string;
  article?: Article;
  niCampaign?: typeof campaigns[number];
  sassyCampaign?: typeof sassyCampaigns[number];
  alternates?: string[];
  emailEngine?: "react" | "blocks";
  kind: Kind;
  brand: Brand;
  audience: "d2c" | "wholesale" | "both";
  name: string;
  brief: string;
  // Subject/preview text, caption, photo prompt, or article title/intro.
  headline: string;
  copy: string;
  ratio: string;
  imageCount?: number;
  page: string;
  target: string;
  base: string;
  blocks: Block[];
};
export type Entry = {
  id: string; revision: number; stage: Stage; action: Action; note: string;
  actor: string; sage: boolean; at: string;
};
export type Card = Entry & Pick<Design, "brand" | "kind" | "name"> & { cover: string; excerpt: string };
export type Version = Entry & { design: Design };
export type RecordView = { current: Version; history: Entry[] };
export type SiteOption = { slug: string; label: string; types: BlockType[] };
export type SiteContent = { base: string; sections: { id: string; block: Block }[] };

export function block(type: BlockType, fields: Partial<Block> = {}): Block {
  return { text: "", detail: "", image: "", alt: "", href: "", label: "", kicker: "",
    layout: "cover", align: "left", tone: "light", ...fields, type };
}

export function starter(kind: Kind, brand: Brand): Design {
  const start: Record<Kind, Block[]> = {
    email: [block("heading", { align: "center" }), block("text", { align: "center" }), block("button", { align: "center" })],
    social: [block("slide", { tone: "tint" })],
    blog: [block("text")], image: [], website: [brand === "NI" ? block("statement") : block("banner", { tone: "tint" })],
  };
  return { kind, brand, ...(kind==="email" ? {emailEngine:"react" as const} : {}), audience: "d2c", name: "", brief: "", headline: "", copy: "", ratio: "4:5", page: "home", target: "", base: "", blocks: start[kind] };
}

export class StudioError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export function object(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  throw new StudioError("Expected a design object.");
}
export function choice<T extends string>(value: unknown, options: readonly T[]): T {
  if (!options.includes(value as T)) throw new StudioError("Choose one of " + options.join(", ") + ".");
  return value as T;
}
export function field(value: unknown, max: number, name: string) {
  if (value === undefined) return "";
  if (typeof value !== "string" || value.length > max || value.includes("\0")) throw new StudioError(name + " must be text up to " + max + " characters.");
  return value;
}
export function publicStudioPhoto(raw:unknown){
  try{return link(raw,true)||undefined}catch{return undefined}
}
function link(raw: unknown, photo: boolean) {
  const s = field(raw, photo ? 2000 : 500, photo ? "Photo" : "Link").trim();
  if (!s) return "";
  try {
    if (/[\\\s<>"']/.test(s)) throw new Error();
    if (!photo && /^\/(?!\/)/.test(s)) return s;
    const url = new URL(s);
    if (url.protocol !== "https:" || url.username || url.password) throw new Error();
    if (photo) {
      const host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).origin;
      if (url.origin !== host || !/^\/storage\/v1\/object\/public\/(email-assets|media-kit)\/.+/.test(url.pathname) || url.search || url.hash) throw new Error();
    }
    return s;
  } catch {
    throw new StudioError(photo ? "Choose a public FMG Image Library or product photo." : "Use an https link or a site path starting with /.");
  }
}
// Store a small allowlist of formatting on plain text. A rewrite in the
// inspector or by Sage invalidates only the runs whose source text changed.
function readRuns(value:unknown, source:unknown) {
  if (value===undefined) return;
  if (!Array.isArray(value) || value.length>300) throw new StudioError("Simplify the formatting in this block.");
  const runs:Run[] = value.map(item=>{
    const r = object(item);
    return {value:field(r.value,6000,"Formatted copy"), ...(r.bold===true ? {bold:true}:{}),
      ...(r.italic===true ? {italic:true}:{}), ...(r.underline===true ? {underline:true}:{})};
  });
  if (runs.some(r=>r.bold || r.italic || r.underline) && runs.map(r=>r.value).join("")===source) return runs;
}
function parseArticle(raw:unknown):Article {
  const a={...newArticle(),...object(raw)};
  if(!isBlogPurpose(a.purpose))throw new StudioError("Choose a blog purpose.");
  if(!Array.isArray(a.tags)||a.tags.length>3)throw new StudioError("Choose up to three blog tags.");
  if(!Array.isArray(a.sources)||a.sources.length>8)throw new StudioError("Keep up to eight editorial sources.");
  return {purpose:a.purpose,slug:field(a.slug,100,"Slug").trim(),description:field(a.description,300,"Search description"),
    excerpt:field(a.excerpt,400,"Excerpt"),tags:a.tags.map(t=>field(t,60,"Tag").trim()).filter(Boolean),
    image:link(a.image,true),alt:field(a.alt,200,"Cover alt text"),checks:field(a.checks,1500,"Review notes"),
    sources:a.sources.map(v=>{
      const s=object(v);
      return {url:link(s.url,false),support:field(s.support,600,"Source note")};
    })};
}

export function parseDesign(input: unknown): Design {
  const d = object(input);
  const kind = choice(d.kind, kinds);
  const brand = choice(d.brand, ["NI", "Sassy"] as const);
  const init = starter(kind, brand);
  const ni = kind==="email" && brand==="NI" && d.emailEngine!=="blocks" && d.niCampaign
    ? choice(d.niCampaign,campaigns) : undefined;
  const sassy=kind==="email" && brand==="Sassy" && d.emailEngine!=="blocks" && d.sassyCampaign
    ? choice(d.sassyCampaign,sassyCampaigns):undefined;
  const alternates = (ni||sassy||kind==="blog") && Array.isArray(d.alternates)
    ? d.alternates.slice(0,2).map(v=>field(v,120,"Alternate title or subject")) : undefined;
  const count = d.imageCount;
  if (kind === "image" && count !== undefined &&
      (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > MAX_VARIATIONS))
    throw new StudioError("Choose between 1 and " + MAX_VARIATIONS + " images.");
  const rows = d.blocks ?? init.blocks;
  if (!Array.isArray(rows) || rows.length > limits[kind] || (kind === "website" && rows.length !== 1))
    throw new StudioError("Check the number of blocks for " + formats[kind] + ". Maximum " + limits[kind] + ".");
  const blocks = rows.map(value => {
    const b = object(value);
    const type = choice(b.type, blocksFor[kind]);
    const web = kind === "website";
    const treatment=ni && b.treatment ? choice(b.treatment,treatments) : sassy && b.treatment?choice(b.treatment,sassyTreatments):undefined;
    const panel = type === "hero" || type === "spotlight";
    if(treatment && treatment!=="standard" && (treatment==="pair" ? type!=="spotlight" : treatment==="pick"?type!=="button":type!=="text"))
      throw new StudioError("Use pair on spotlights, pick on buttons and the other styles on text blocks.");
    const textRuns = kind==="email" && (panel || type==="text" || type==="heading") ? readRuns(b.textRuns,b.text) : undefined;
    const detailRuns = kind==="email" && panel ? readRuns(b.detailRuns,b.detail) : undefined;
    return block(type, {
      ...(kind==="social" && !!b.image && !!d.socialMode && {origin:photoSource({
        image:field(b.image,2000,"Photo"),origin:choice(b.origin??"unknown",photoOrigins)})}),
      ...(treatment && {treatment}),
      ...(textRuns && {textRuns}), ...(detailRuns && {detailRuns}),
      text: field(b.text, panel ? 100 : type === "slide" ? 140 : type === "button" ? 80 : type === "heading" ? 300 : type === "banner" || type === "statement" ? 160 : web ? 100 : 6000, "Block text"),
      detail: field(b.detail, type === "statement" ? 600 : web ? 1200 : 400, "Supporting text"),
      label: field(b.label, web ? 40 : 80, "Label"),
      kicker: field(b.kicker, web && type !== "statement" ? 40 : 60, "Eyebrow"),
      href: link(b.href, false), image: link(b.image, true), alt: field(b.alt, 200, "Alt text"),
      layout: choice(b.layout ?? "cover", layouts), tone: choice(b.tone ?? "light", tones),
      align: choice(b.align ?? "left", aligns),
    });
  });
  const name = field(d.name, 120, "Design name").trim();
  if (!name) throw new StudioError("Name this design first.");
  return {
    kind, brand, name, brief: field(d.brief, 4000, "Brief"),
    ...(kind==="social" && d.socialMode!==undefined && {
      socialMode:choice(d.socialMode,["feed","reel"] as const),facebook:field(d.facebook,2200,"Facebook caption"),
    }),
    ...(kind==="blog" && d.article!==undefined && {article:parseArticle(d.article),alternates}),
    ...(ni && {niCampaign:ni,alternates}),
    ...(sassy && {sassyCampaign:sassy,alternates}),
    ...(kind==="email" && {emailEngine:choice(d.emailEngine ?? "react",["react","blocks"] as const)}),
    ...(kind === "image" && typeof count === "number" ? { imageCount: count } : {}),
    audience: choice(d.audience ?? "d2c", ["d2c", "wholesale", "both"] as const),
    headline: field(d.headline, 240, "Headline"),
    copy: field(d.copy, kind === "social" ? 1800 : 2000, "Copy"),
    ratio: choice(d.ratio ?? init.ratio, ratios), page: field(d.page ?? "home", 80, "Page"),
    target: field(d.target, 100, "Section"), base: field(d.base, 64, "Page revision"),
    // Keep captions, cover and mode ahead of the streamed blocks on edits.
    blocks,
  };
}

export function slideFor(b: Block, i: number): Slide {
  return { id: "s" + i, layout: b.layout, tone: b.tone, headline: b.text, body: b.detail,
    image: b.image, kicker: b.kicker, meta: b.label, items: [] };
}

export function reviewProblem(d: Design) {
  const niIssue=niProblem(d)||sassyProblem(d)||articleProblem(d)||socialProblem(d);
  if(niIssue)return niIssue;
  if (!d.blocks.length) return d.kind === "image" ? "Choose a reference photo." : "Add content first.";
  if (d.kind === "email" && !d.headline.trim()) return "Enter a subject line.";
  if (d.kind === "blog" && (!d.headline.trim() || !d.copy.trim())) return "Add an article title and introduction.";
  if (d.kind === "social" && !d.copy.trim()) return "Write a caption.";
  if (d.kind === "image" && !d.copy.trim()) return "Describe the scene for Higgsfield.";
  if (d.kind === "website" && !d.base) return "Load a page before submitting.";
  for (const [i, b] of d.blocks.entries()) {
    const which = blockNames[b.type] + " " + (i + 1);
    if (["image", "reference", "feature", "spotlight"].includes(b.type) || (b.type === "slide" && ["photo", "product"].includes(b.layout))) {
      if (!b.image) return which + " needs a photo.";
    }
    if (!["image", "divider", "reference"].includes(b.type) && !(b.type === "slide" && b.layout === "photo") && !b.text.trim()) return which + " needs text.";
    if ((b.type === "button" || (d.kind === "website" && b.label)) && !b.href.trim()) return which + " needs a link.";
    if (d.kind === "website" && b.href && !b.label.trim()) return "Add a button label.";
    if (d.kind === "email") {
      if (b.image && !b.alt.trim()) return which + " needs alt text.";
      if (b.type === "hero" || b.type === "spotlight") {
        if (b.label.trim() && !b.href) return which + " needs a link.";
        if (b.href && !b.label.trim()) return which + " needs a button label.";
        if (b.type === "spotlight" && b.href && new URL(b.href,"https://example.org").pathname === "/")
          return "Link the product spotlight to its product or collection page.";
      }
    }
  }
  return "";
}

export function nextStage(stage: Stage, action: Action, role: string, sage: boolean, note: string): Stage {
  if (sage && action !== "save") throw new StudioError("Sage can only edit drafts.", 403);
  if (action === "trash" && stage !== "trash") return "trash";
  if (stored(stage)) {
    if (action === "restore") return "draft";
    throw new StudioError("Restore this design as a draft first.", 409);
  }
  if (action === "archive") return "archived";
  if ((action === "changes" || action === "approve") && role !== "owner" && role !== "admin")
    throw new StudioError("An owner or admin must review this design.", 403);
  if (stage === "review" && action === "approve") return "approved";
  if (stage === "review" && action === "changes") {
    if (!note.trim()) throw new StudioError("Tell the creator what to change.");
    return "changes";
  }
  if ((stage === "review" || stage === "approved") && action === "reopen") return "draft";
  if (stage === "draft" || stage === "changes") {
    if (action === "save") return stage;
    if (action === "submit") return "review";
  }
  throw new StudioError("This design is " + stages[stage].toLowerCase() + ". Reopen it before editing.", 409);
}
