import { object, parseDesign, type Design } from "./design";

export type EmailProgress =
  | { step:"reset" }
  | { step:"start" }
  | { step:"lookup" }
  | { step:"preview"; design:Design }
  | { step:"saved"; href:string }
  | { step:"proposal"; id:string }
  | { step:"resolved"; id:string; href?:string }
  | { step:"end" };
export type EmailEvent = {t:"studio-email"; v:EmailProgress};

// Observe only the Studio tool's JSON. Finish the open containers at complete
// block boundaries, then re-parse through the same allowlist as a real draft.
// Nothing in this reader writes to the database or exposes raw tool input.
export class EmailStream {
  constructor(private readonly earlySocial=false,private readonly live=false){}
  private input = "";
  private depth = 0;
  private quoted = false;
  private escaped = false;
  private count = -1;
  private lastFrame = "";
  private attempts = 0;

  push(delta:string) {
    const frames: Design[] = [];
    if (this.input.length + delta.length > 200000 || this.attempts > 70) return frames;
    for (const ch of delta) {
      this.input += ch;
      if (this.quoted) {
        if (this.escaped) this.escaped = false;
        else if (ch === "\\") this.escaped = true;
        else if (ch === '"') this.quoted = false;
        continue;
      }
      if (ch === '"') { this.quoted = true; continue; }
      if (ch === "{" || ch === "[") this.depth++;
      if (ch === "}" || ch === "]") this.depth--;
      // Social captions can finish well before the first slide. Re-use the
      // same allowlisted parser and never surface a partial string or brief.
      if(this.earlySocial && this.depth===2 && ch==="," && this.count<0 && this.attempts<55){
        try{
          this.attempts++;
          const partial=object(JSON.parse(this.input.slice(0,-1)+"}}"));
          if(!["create","revise"].includes(String(partial.action)))continue;
          const d=object(partial.design);
          if(d.kind!=="social" || !d.socialMode || !d.copy || d.blocks)continue;
          const design=parseDesign({...d,name:d.name||"Social draft",brief:"",blocks:[]});
          const snapshot=JSON.stringify(design);
          if(snapshot!==this.lastFrame){frames.push(design);this.lastFrame=snapshot}
        }catch{/* Incomplete or invalid. */}
        continue;
      }
      const part = this.depth === 3 && (ch === "}" || ch === "[");
      if (!part && !(this.depth === 0 && ch === "}")) continue;
      if (++this.attempts > 70) break;
      try {
        const input = object(JSON.parse(this.input + (part ? "]}}" : "")));
        if (input.action !== "create" && input.action !== "revise") continue;
        const d = object(input.design);
        if(!Array.isArray(d.blocks) || (part && d.blocks.length<=this.count))continue;
        const social=d.kind==="social" && (!!d.socialMode || d.blocks[0]?.type==="slide");
        if(!social && d.kind!=="email" && d.kind!=="blog")continue;
        const cover=d.kind==="blog" && d.article ? object(d.article) : undefined;
        const design = parseDesign({...d, name:d.name || (social?"Social draft":d.kind==="blog"?"Blog draft":"Email draft"),brief:"",
          ...(d.kind==="blog" && {article:{image:cover?.image,alt:cover?.alt},alternates:undefined})});
        // Some models finish the captions after the slides. Refresh just once
        // for any late public fields, without duplicating an identical frame.
        const snapshot=JSON.stringify(design);
        if(snapshot===this.lastFrame)continue;
        this.lastFrame=snapshot;
        this.count = design.blocks.length;
        frames.push(design);
      } catch { /* Still streaming, or invalid. Only the final tool call reports errors. */ }
    }
    // For the live editor only, expose real incoming caption tokens. Reparse
    // and validate the partial tool input. Never stream a brief, URL or raw JSON.
    if(this.live && this.depth===2 && this.quoted && !this.escaped && this.count<0 &&
      /"(?:copy|facebook)"\s*:\s*"(?:[^"\\]|\\.)*$/.test(this.input.slice(-6000))){
      try{
        const tool=object(JSON.parse(this.input+'" }}'));
        const d=object(tool.design);
        if(tool.action==="create" && d.kind==="social" && d.socialMode && !d.blocks &&
          typeof d.name==="string" && typeof d.copy==="string"){
          const draft=parseDesign({...d,brief:"",blocks:[]});
          const snapshot=JSON.stringify(draft);
          if(snapshot!==this.lastFrame){frames.push(draft);this.lastFrame=snapshot}
        }
      }catch{/* Invalid or incomplete token. */}
    }
    return frames;
  }
}
