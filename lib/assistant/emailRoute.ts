import type { HelpTool } from "./helpTools";
import type { HelpChatMessage } from "./helpAgent";

// Decide at the tool boundary. A short "Build it" on another page, a model
// suggestion, or a link in a previous action cannot select the legacy writer.
export function emailRoute(available:HelpTool[],pathname:string,history:HelpChatMessage[]) {
  const hasStudio=available.some(t=>t.def.name==="studio");
  const onStudio=/^\/studio(?:\/|$)/.test(pathname);
  let legacy=false;
  let email=false;
  const recent=history.filter(m=>m.role==="user").slice(-10);
  for(const {content} of recent) {
    const newBrief=/\b(?:new|another|make|build|write|draft|create|design|start)\b.{0,38}\b(?:e-?mail|newsletter|campaign)\b/i.test(content);
    if(newBrief) legacy=false;
    if(/\b(?:e-?mails?|newsletter|studio|subject line|preheader|campaign)\b/i.test(content)) email=true;
    if(/\b(?:in|into|using|use|to|under|through)\s+(?:the\s+)?(?:email\s+)?templates\b/i.test(content) &&
      !/\b(?:don['’]?t|do not|never|avoid|instead of|rather than|not)\b.{0,32}\btemplates\b/i.test(content)) legacy=true;
    if(/\bstudio\b/i.test(content) || /\b(?:don['’]?t|do not|never|avoid|not)\b.{0,32}\btemplates\b/i.test(content)) legacy=false;
  }
  const useStudio=hasStudio && !legacy;
  return {
    hasStudio, useStudio,
    creative:hasStudio && (onStudio || (email && !legacy)),
    tools:useStudio ? available.filter(t=>t.def.name!=="create_email_template") : available,
  };
}
