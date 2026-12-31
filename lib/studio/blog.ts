import { sassyClaimProblem } from "@/lib/sassyClaims";
import { starterTags, type BlogPurpose } from "@/lib/blog/meta";
import { slugify } from "@/lib/blogPosts";
import type { Design } from "./design";

export type Article = {
  purpose: BlogPurpose;
  slug: string;
  description: string;
  excerpt: string;
  tags: string[];
  image: string;
  alt: string;
  sources: {url:string; support:string}[];
  checks: string;
};

export function newArticle(): Article {
  return {purpose:"other",slug:"",description:"",excerpt:"",tags:[],image:"",alt:"",sources:[],checks:""};
}

export function articleSlug(d:Design) {
  return d.article?.slug.trim() || slugify(d.headline.normalize("NFKD").replace(/[\u0300-\u036f]/g,""));
}

export function articleTags(d:Design) {
  if (!d.article) return [];
  const category=d.brand==="NI" ? starterTags(d.brand,d.article.purpose) : [];
  const tags=[...category,...d.article.tags.map(t=>t.trim()).filter(Boolean)];
  return tags.filter((t,i)=>tags.findIndex(v=>v.toLowerCase()===t.toLowerCase())===i).slice(0,3);
}

export function articleStats(d:Design) {
  const text=[d.copy,...d.blocks.filter(b=>b.type==="text"||b.type==="heading").map(b=>b.text)].join(" ");
  const words=text.match(/\S+/g)?.length??0;
  const ni=d.brand==="NI";
  const [low,high]=ni?[600,900]:[400,700];
  const warnings:string[]=[];
  if(words<low || words>high) warnings.push("Aim for "+low+"–"+high+" words unless the brief calls for a different length.");
  const publicCopy=[d.headline,text,d.article?.description,d.article?.excerpt].join(" ");
  if(d.headline.trim().length>60)warnings.push("Try a title of 60 characters or fewer so it fits in search results.");
  const length=d.article?.description.trim().length??0;
  if(length<110 || length>155)warnings.push("Aim for a search description of 110–155 characters.");
  const links=d.blocks.filter(b=>/\/products\//.test(b.href));
  if(links.length>(ni?3:2))warnings.push("Use fewer product links so the story stands on its own.");
  if(links.length){
    const lead=[d.copy,...d.blocks.slice(0,d.blocks.indexOf(links[0])).map(b=>b.text)].join(" ");
    if((lead.match(/\S+/g)?.length??0)<words/3)warnings.push("Let the opening breathe. Move the first product link further down.");
  }
  if(/—|\p{Extended_Pictographic}/u.test(publicCopy) || (publicCopy.match(/!/g)?.length??0)>(ni?0:1))
    warnings.push("Trim exclamations, emoji and em dashes to match the brand voice.");
  if(ni && (/\bcreme\b|\bExSeed(?!®)/i.test(publicCopy)))warnings.push("Check the spelling of crème and first use of ExSeed®.");
  if(!d.article?.sources.length && /\b(?:skin barrier|water loss|skin cells|skin absorbs|dermatologists?|research|studies)\b/i.test(publicCopy))
    warnings.push("Check each skin fact against primary sources or remove the claim.");
  if(new Set([d.headline,...d.alternates??[]].map(t=>t.trim().toLowerCase()).filter(Boolean)).size<3)
    warnings.push("Try two distinct alternate titles.");
  if(/\$\d/.test(publicCopy)) warnings.push("Double-check prices before publishing. Prefer an evergreen article without prices.");
  if(!d.article?.image) warnings.push("Select a cover photo and check what the alt text describes.");
  return {words,warnings};
}

export function postArchive(path:string) {
  try {return /\/blogs?(?:\/|$)/i.test(decodeURIComponent(new URL(path,"https://example.org").pathname));}
  catch {return true;}
}

export function articleProblem(d:Design) {
  const a=d.article;
  if(d.kind!=="blog" || !a) return "";
  if(!d.blocks.some(b=>b.type==="text" && b.text.trim()))return "Add at least one body paragraph.";
  if(!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(articleSlug(d)))return "Use lowercase words separated by hyphens in the slug.";
  if(!a.description.trim())return "Add a search description.";
  if(!a.excerpt.trim())return "Add a one-sentence excerpt.";
  if(articleTags(d).length<2)return "Choose two or three tags, including the journal category for NI.";
  if(!a.image || !a.alt.trim())return "Add a cover photo and describe it.";
  if(a.sources.some(s=>!s.support.trim() || !/^https:\/\//i.test(s.url) || postArchive(s.url)))
    return "Add a direct HTTPS source and the fact it supports, or remove the empty source.";
  const copy=[d.headline,d.copy,a.description,a.excerpt,a.alt,...d.blocks.flatMap(b=>[b.text,b.alt])].join(" ");
  if(d.brand==="Sassy"){
    const problem=sassyClaimProblem(copy,d.blocks.map(b=>[b.image,b.href].join(" ")).join(" ")+" "+a.image);
    if(problem)return problem;
  }
  if(/\b(?:TODO|TBD|Lorem ipsum|FILE\.jpg)\b|\[(?:insert|add|link|product|photo)\b[^\]]*\]/i.test(copy))
    return "Replace placeholders before review.";
  if(/\b(?:dermatologists?|dermatology|research shows|study found|studies|skin barrier|water loss|clinical trials?)\b/i.test(copy)){
    const linked=new Set(a.sources.filter(s=>d.blocks.some(b=>b.type==="text" && b.href===s.url) &&
      !/(^|\.)(naturalinspirations|sassyandco)\.com$/i.test(new URL(s.url).hostname)).map(s=>s.url));
    if(linked.size<(d.brand==="NI"?2:1))return d.brand==="NI"?
      "Link two relevant sources for skin or research claims, or remove the claim.":
      "Link a relevant source for skin or research claims, or remove the claim.";
  }
  if(/\b(?:cures?|heals?|treats|anti[- ]?aging|clinically proven|free radicals?|eczema|psoriasis|protects healthy cells|hypoallergenic|reduces anxiety|promotes sleep)\b/i.test(copy))
    return "Remove disease, medical or unsupported benefit claims before review.";
  if(d.brand==="Sassy" && /\bvegan\b.{0,45}\b(?:lip butter|sets?)\b|\b(?:lip butter|sets?)\b.{0,45}\bvegan\b/i.test(copy))
    return "Remove vegan claims about Sassy+Co lip butter and sets.";
  for(const [i,b] of d.blocks.entries()){
    if(b.type==="image" && !b.alt.trim())return "Describe the photo in block "+(i+1)+".";
    if(b.type==="text" && (b.label || b.href) && (!b.label.trim() || !b.href || !b.text.includes(b.label)))
      return "Match the link text in paragraph "+(i+1)+" exactly and include the URL.";
    if(!b.href)continue;
    if(postArchive(b.href))return "Remove links to past blog posts.";
    const url=new URL(b.href,"https://example.org");
    const store=d.brand==="NI"?"naturalinspirations.com":"sassyandco.com";
    const host=url.hostname.replace(/^www\./,"");
    if(host===(d.brand==="NI"?"sassyandco.com":"naturalinspirations.com") ||
        (url.pathname.startsWith("/products/") && host!==store && !b.href.startsWith("/")))
      return "Use links from the matching brand store.";
    if(!b.href.startsWith("/") && host!==store && !a.sources.some(s=>s.url===b.href))
      return "Add a source note for the external link in block "+(i+1)+".";
  }
  return "";
}
