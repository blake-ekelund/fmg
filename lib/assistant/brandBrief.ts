import { skillParts, type SkillPart } from "./skillSections";

// The opening paragraph of each public section doubles as the handout.
// Internal examples, pending decisions and free-form notes stay in Brain.
export const briefLimit = 1800;
export const briefSections = 6;

export function briefParts(parts: SkillPart[]) {
  return parts.slice(0,briefSections).map(({title,body})=>({
    title, body:body.trim().split(/\n\s*\n/)[0].replace(/\s+/g," "),
  }));
}

export function briefText(parts: SkillPart[]) {
  return briefParts(parts).map(({title,body})=>title+"\n"+body).join("\n\n");
}

export function guideProblem(parts: SkillPart[], original: string) {
  const expected = skillParts(original).map(p=>p.title);
  if(parts.length<expected.length || parts.length>expected.length+1 ||
    parts.some((p,i)=>p.title!==(expected[i]??"Brand notes") || /(?:^|\n)## /.test(p.body)))
    return "Keep the original section headings. Remove any extra lines beginning with ## and try again.";
  const extra = briefText(parts).length - briefLimit;
  if(extra>0) return "Shorten the opening paragraphs by "+extra+" characters to fit the one-page brief. Put details after a blank line.";
  return "";
}
