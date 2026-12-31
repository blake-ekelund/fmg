import type { HelpTool } from "./helpTools";
import type { HelpChatMessage } from "./helpAgent";

// Decide at the tool boundary. A short "Build it" on another page, a model
// suggestion, or a link in a previous action cannot select the legacy writer.
export function emailRoute(available:HelpTool[],pathname:string,history:HelpChatMessage[]) {
  const hasStudio=available.some(t=>t.def.name==="studio");
  const onStudio=/^\/studio(?:\/|$)/.test(pathname);
  let legacy=false;
  let email=false;
  let blog=false, legacyBlog=false;
  let social=false, legacySocial=false;
  const recent=history.filter(m=>m.role==="user").slice(-10);
  for(const {content} of recent) {
    if(/\b(?:social|instagram|facebook|reels?|carousels?|ig post|fb post)\b/i.test(content))social=true;
    if(/\b(?:new|another|make|build|draft|create|design|start)\b.{0,45}\b(?:social|instagram|facebook|carousel|reel|posts?)\b/i.test(content))legacySocial=false;
    if(/\b(?:in|into|using|use|to|through)\s+(?:the\s+)?(?:(?:old|legacy|original|existing)\s+)?(?:social media (?:editor|page|wizard)|social editor|\/marketing\/social)\b/i.test(content)
      && !/\b(?:why|did|went|not|avoid|never|don['’]?t)\b.{0,60}social/i.test(content)) legacySocial=true;
    if (/\bstudio\b|\b(?:don['’]?t|do not|avoid|never|not)\b.{0,40}social/i.test(content)) legacySocial=false;
    if (/\b(?:blogs?|articles?|journal(?: entries| entry)?|character stor(?:y|ies))\b/i.test(content)) blog=true;
    if (/\b(?:new|another|make|build|write|draft|create|start)\b.{0,45}\b(?:blogs?|articles?|journal|character stor(?:y|ies))\b/i.test(content)) legacyBlog=false;
    // Only a user-directed destination can enable the parallel editor. A page,
    // a past action link, or "draft blog posts" isn't a destination.
    if (/\b(?:use|using|in|into|to|through)\s+(?:the\s+)?(?:(?:old|legacy|original|existing)\s+)?(?:blog (?:posts|editor|wizard|page)|\/marketing\/blog)\b/i.test(content)
      && !/\b(?:why|did|went|was|used|don't|don’t|avoid|without|never|not|instead of|rather than)\b.{0,70}blog/i.test(content)) legacyBlog=true;
    if ((/\bstudio\b/i.test(content) && !/\b(?:instead of|rather than|not)\s+(?:the\s+)?studio\b/i.test(content))
      || /\b(?:don['’]?t|do not|avoid|never|not)\b.{0,40}blog/i.test(content)) legacyBlog=false;
    const newBrief=/\b(?:new|another|make|build|write|draft|create|design|start)\b.{0,38}\b(?:e-?mail|newsletter|campaign)\b/i.test(content);
    if(newBrief) legacy=false;
    if(/\b(?:e-?mails?|newsletter|studio|subject line|preheader|campaign)\b/i.test(content)) email=true;
    if(/\b(?:in|into|using|use|to|under|through)\s+(?:the\s+)?(?:email\s+)?templates\b/i.test(content) &&
      !/\b(?:don['’]?t|do not|never|avoid|instead of|rather than|not)\b.{0,32}\btemplates\b/i.test(content)) legacy=true;
    if(/\bstudio\b/i.test(content) || /\b(?:don['’]?t|do not|never|avoid|not)\b.{0,32}\btemplates\b/i.test(content)) legacy=false;
  }
  const useStudio=hasStudio && !legacy;
  const useStudioBlog=hasStudio && !legacyBlog;
  const useStudioSocial=hasStudio && !legacySocial;
  return {
    hasStudio, useStudio, useStudioBlog, useStudioSocial,
    creative:hasStudio && (onStudio || (email && !legacy) || (blog && !legacyBlog) || (social && !legacySocial)),
    tools:available.filter(t=>!(useStudio && t.def.name==="create_email_template") &&
      !(useStudioBlog && t.def.name==="create_blog_post") && !(useStudioSocial && t.def.name==="create_social_post")),
  };
}
