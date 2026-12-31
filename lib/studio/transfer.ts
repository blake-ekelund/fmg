import { supabaseServer as db } from "@/lib/supabaseServer";
import { blogBlocks } from "./blogOutput";
import { articleSlug, articleTags } from "./blog";
export { blogBlocks };
import { renderBlogBlocks } from "@/lib/blog/render";
import { slugify } from "@/lib/blogPosts";
import { emailBlocks } from "./email";
export { emailBlocks };
import { designFields } from "@/lib/social/server";
import { socialHandoff } from "./social";
import { slideFor, StudioError, type Design } from "./design";
import { readVersion } from "./store";
import { transferWebsite } from "./website";

export function destination(d: Design, id: string, user: string) {
  const base = { id, status: "draft", updated_at: new Date().toISOString() };
  if (d.kind === "email") return {
    table: "email_templates", href: "/templates?edit=" + id,
    row: { ...base, name: d.name, brand: d.brand.toLowerCase(), channel: d.audience, subject: d.headline, source: "blocks", type: "email",
      blocks: emailBlocks(d), preview_text: d.copy, purpose: [], description: "Created in Studio", from_name: "", sms_body: "" },
  };
  if (d.kind === "social") {
    const manual=socialHandoff(d);
    if(manual)throw new StudioError(manual);
    const design = { slides: d.blocks.map(slideFor), caption: { hook: "", body: d.copy, cta: "", hashtags: [] },
      ...(d.socialMode && {facebookCaption:d.facebook,slideAlt:d.blocks.map(b=>b.alt || [b.kicker,b.text,b.detail,b.label].filter(Boolean).join(" "))}) };
    return { table: "social_posts", href: "/marketing/social/" + id,
      row: { ...base, title: d.name, brand: d.brand, design, platforms: ["instagram", "facebook"], ...designFields(design), created_by: user } };
  }
  if (d.kind === "blog") {
    const blocks = blogBlocks(d);
    return { table: "blog_posts", href: "/marketing/blog/" + id,
      row: { ...base, brand: d.brand, title: d.headline, slug: (d.article ? articleSlug(d) : slugify(d.headline)) || null,
        blocks, body: renderBlogBlocks(blocks, d.brand), tags: articleTags(d), hero_image_url: d.article?.image ?? "",
        ...(d.article && {seo_meta:d.article.description,description:d.article.excerpt,audience:d.audience,purpose:d.article.purpose}) } };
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
