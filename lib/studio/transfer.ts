import { supabaseServer as db } from "@/lib/supabaseServer";
import { normalizeBlogBlocks } from "@/lib/blog/normalize";
import { renderBlogBlocks } from "@/lib/blog/render";
import { slugify } from "@/lib/blogPosts";
import { SLIDE_THEMES } from "@/lib/social/theme";
import { designFields } from "@/lib/social/server";
import type { EmailBlock } from "@/components/templates/types";
import { slideFor, StudioError, type Design } from "./design";
import { readVersion } from "./store";
import { transferWebsite } from "./website";

function html(s: string) {
  return "<p>" + s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>") + "</p>";
}

export function emailBlocks(d: Design): EmailBlock[] {
  const theme = SLIDE_THEMES[d.brand];
  const url = (href: string) => href.startsWith("/") ? "https://" + theme.site + href : href;
  const rows = d.blocks.map((b, i): EmailBlock => {
    const id = "b" + i;
    const colors = theme.tones[b.tone];
    switch (b.type) {
      case "image": return { id, type: "image", src: b.image, alt: b.alt, width: "full", align: b.align, linkUrl: url(b.href), borderRadius: 0, padding: 0 };
      case "divider": return { id, type: "divider", color: colors.accent, thickness: 1, style: "solid", padding: 18 };
      case "button": return { id, type: "button", text: b.text, url: url(b.href), bgColor: colors.accent, textColor: colors.onAccent, align: b.align, borderRadius: 6, fontSize: 16, padding: 18 };
      default: return { id, type: "text", html: html(b.text), textAlign: b.align, textColor: colors.ink, bgColor: colors.bg,
        fontSize: b.type === "heading" ? 34 : 17, fontFamily: b.type === "heading" && d.brand === "NI" ? "serif" : "sans", padding: 18 };
    }
  });
  return [{ id: "brand", type: "header", logoUrl: "", companyName: theme.wordmark, bgColor: "#ffffff", textColor: theme.tones.light.ink, fontSize: 16, padding: 20 }, ...rows];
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
