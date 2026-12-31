import { object, parseDesign, type Design } from "./design";

export type EmailProgress =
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
  private input = "";
  private depth = 0;
  private quoted = false;
  private escaped = false;
  private count = -1;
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
      const part = this.depth === 3 && (ch === "}" || ch === "[");
      if (!part && !(this.depth === 0 && ch === "}")) continue;
      if (++this.attempts > 70) break;
      try {
        const input = object(JSON.parse(this.input + (part ? "]}}" : "")));
        if (input.action !== "create" && input.action !== "revise") continue;
        const d = object(input.design);
        if ((d.kind !== "email" && d.kind !== "blog") || !Array.isArray(d.blocks) || d.blocks.length <= this.count) continue;
        const cover=d.kind==="blog" && d.article ? object(d.article) : undefined;
        const design = parseDesign({...d, name:d.name || (d.kind==="blog"?"Blog draft":"Email draft"),brief:"",
          ...(d.kind==="blog" && {article:{image:cover?.image,alt:cover?.alt},alternates:undefined})});
        this.count = design.blocks.length;
        frames.push(design);
      } catch { /* Still streaming, or invalid. Only the final tool call reports errors. */ }
    }
    return frames;
  }
}
