import { supabaseServer as db } from "@/lib/supabaseServer";
import { sitePagesFor, normalizeSitePage, siteDefaults } from "@/lib/site/registry";
import type { PageBlock } from "@/lib/site/pageBlocks";
import { block, StudioError, type Brand, type Design, type SiteContent, type SiteOption } from "./design";

export function pages(brand: Brand): SiteOption[] {
  return sitePagesFor(brand).filter(p => !p.fixed).map((p): SiteOption => ({
    slug: p.slug, label: p.label,
    types: [...(p.addable.includes("promo_banner") ? ["banner" as const] : []),
      ...(p.addable.includes("statement") ? ["statement" as const] : []),
      ...(p.addable.includes("image_text") ? ["feature" as const] : [])],
  })).filter(p => p.types.length);
}

function sections(rows: PageBlock[]): SiteContent["sections"] {
  return rows.flatMap(r => {
    if (r.type === "statement") return [{ id: r.id, block: block("statement", { kicker: r.eyebrow, text: r.heading, detail: r.body }) }];
    if (r.type !== "promo_banner" && r.type !== "image_text") return [];
    const common = { label: r.ctaLabel, href: r.ctaHref, kicker: r.eyebrow,
      tone: r.tone === "ink" ? "dark" as const : r.tone === "pink" ? "tint" as const : "light" as const };
    return [{ id: r.id, block: r.type === "promo_banner" ? block("banner", { ...common, text: r.text }) :
      block("feature", { ...common, text: r.heading, detail: r.body, image: r.image, alt: r.imageAlt, align: r.imageSide }) }];
  });
}

export async function loadSite(brand: Brand, slug: string) {
  const page = pages(brand).find(p => p.slug === slug);
  if (!page) throw new StudioError("Select an editable storefront page.");
  const { data, error } = await db.from("site_pages").select("draft_blocks,updated_at")
    .eq("brand", brand).eq("slug", slug).maybeSingle();
  if (error) throw new StudioError("Could not read this website draft.", 503);
  const rows = normalizeSitePage(brand, slug, data?.draft_blocks) ?? siteDefaults(brand, slug);
  return { page, rows, base: (data?.updated_at || "original") as string, sections: sections(rows) };
}

export async function websiteSource(brand: Brand, slug: string) {
  const { base, sections } = await loadSite(brand, slug);
  return { base, sections };
}

export function mergeSection(d: Design, site: Awaited<ReturnType<typeof loadSite>>, id: string) {
  const b = d.blocks[0];
  const target = d.target || "studio-" + id;
  if (site.base !== d.base) throw new StudioError("Website changed. Load the current page and check your edits before requesting review again.", 409);
  if (!site.page.types.includes(b.type) || (d.target && !site.sections.some(s => s.id === d.target && s.block.type === b.type)))
    throw new StudioError("Choose an available page section.");
  const common = { id: target, eyebrow: b.kicker, ctaLabel: b.label, ctaHref: b.href,
    tone: b.tone === "dark" ? "ink" : b.tone === "tint" ? "pink" : "blush" };
  const next = b.type === "statement" ? { id: target, type: "statement", eyebrow: b.kicker, heading: b.text, body: b.detail } :
    b.type === "banner" ? { ...common, type: "promo_banner", text: b.text } :
    { ...common, type: "image_text", heading: b.text, body: b.detail, image: b.image, imageAlt: b.alt, imageSide: b.align === "right" ? "right" : "left" };
  const rows = d.target ? site.rows.map(r => r.id === target ? { ...r, ...next } : r) : [...site.rows, next];
  const result = normalizeSitePage(d.brand, d.page, rows);
  if (!result?.some(r => r.id === target)) throw new StudioError("This page cannot accept that section.");
  return result;
}

export async function transferWebsite(d: Design, userId: string, id: string) {
  const site = await loadSite(d.brand, d.page);
  const rows = mergeSection(d, site, id);
  const patch = { draft_blocks: rows, updated_at: new Date().toISOString(), updated_by: userId };
  const table = db.from("site_pages");
  const write = site.base === "original" ? table.insert({ ...patch, brand: d.brand, slug: d.page })
    : table.update(patch).eq("brand", d.brand).eq("slug", d.page).eq("updated_at", site.base);
  const { data, error } = await write.select("id").maybeSingle();
  if (!data || error) throw new StudioError("Could not copy the section. Check for newer changes in Website.", 409);
  return "/storefronts/website?brand=" + d.brand + "&page=" + encodeURIComponent(d.page);
}
