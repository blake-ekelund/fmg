import { supabaseServer as db } from "@/lib/supabaseServer";
import { normalizeBlogBlocks } from "@/lib/blog/normalize";
import { renderBlogBlocks } from "@/lib/blog/render";
import { slugify } from "@/lib/blogPosts";
import { emailBlocks } from "./email";
export { emailBlocks };
import { designFields } from "@/lib/social/server";
import { slideFor, StudioError, type Design } from "./design";
import { readVersion } from "./store";
import { transferWebsite } from "./website";

function html(s: string) {
  return "<p>" + s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>") + "</p>";
}

export function blogBlocks(d: Design) {
  return normalizeBlogBlocks([{ type: "intro", html: html(d.copy), id: "intro" }, ...d.blocks.map((b, i) => {
    const id = "b" + i;
    if (b.type === "text") return { type: "paragraph", id, html: html(b.text) };
    if (b.type === "image") return { type: "image", id, src: b.image, alt: b.alt };
    return { type: b.type, text: b.text, url: b.href, id };
  })], d.brand);
}

export function destination(d: Design, id: string, user: string) {
  const base = { id, status: "draft", updated_at: new Date().toISOString() };
  if (d.kind === "email") return {
    table: "email_templates", href: "/templates?edit=" + id,
    row: { ...base, name: d.name, brand: d.brand.toLowerCase(), channel: d.audience, subject: d.headline, source: "blocks", type: "email",
      blocks: emailBlocks(d), preview_text: d.copy, purpose: [], description: "Created in Studio", from_name: "", sms_body: "" },
  };
  if (d.kind === "social") {
    const design = { slides: d.blocks.map(slideFor), caption: { hook: "", body: d.copy, cta: "", hashtags: [] } };
    return { table: "social_posts", href: "/marketing/social/" + id,
      row: { ...base, title: d.name, brand: d.brand, design, platforms: ["instagram", "facebook"], ...designFields(design), created_by: user } };
  }
  if (d.kind === "blog") {
    const blocks = blogBlocks(d);
    return { table: "blog_posts", href: "/marketing/blog/" + id,
      row: { ...base, brand: d.brand, title: d.headline, slug: slugify(d.headline) || null, blocks, body: renderBlogBlocks(blocks, d.brand), tags: [], hero_image_url: "" } };
  }
  throw new StudioError("Use the Higgsfield review screen for image requests.");
}

// The server assigns a stable output UUID per approval. Retrying opens the
// original copy without updating any edits made later in the other editor.
export async function transfer(id: string, revision: unknown, user: string) {
  const v = await readVersion(id);
  if (v.revision !== revision || v.stage !== "approved") throw new StudioError("Open the latest approved version before copying.", 409);
  if (v.design.kind === "website") return transferWebsite(v.design, user, v.output_id);
  const { table, row, href } = destination(v.design, v.output_id, user);
  if (v.design.kind === "email" && v.design.emailEngine === "react") {
    const { renderStudioEmail } = await import("./reactEmail");
    Object.assign(row, {source:"html",raw_html:await renderStudioEmail(v.design),blocks:[],
      description:"React Email · Studio version "+v.revision+" · /studio/"+v.id});
  }
  const { error } = await db.from(table).insert(row);
  if (error) {
    if (error.code === "23505") {
      const { data } = await db.from(table).select("id").eq("id", v.output_id).maybeSingle();
      if (data) return href;
    }
    throw new StudioError("Could not create this draft. Check the name and try again.", 409);
  }
  return href;
}
