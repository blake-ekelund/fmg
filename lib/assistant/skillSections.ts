// Plain headings let the editor and Sage share one readable, versioned document.
export const skillLimit=12000;
export type SkillPart={title:string;body:string};

export function skillParts(text:string):SkillPart[]{
  return text.trim().split(/\n(?=## )/).map(value=>{
    const heading=value.match(/^## ([^\n]+)(?:\n|$)/);
    return {title:heading?.[1].trim()||"What Sage should do",body:value.slice(heading?.[0].length??0).trim()};
  });
}

export function skillText(parts:SkillPart[]){
  return parts.map(p=>"## "+p.title.trim()+"\n"+p.body.trim()).join("\n\n");
}

// Earlier versions saved only brand notes. Preserve those alongside the
// default guide until a complete replacement has been approved.
export function fullGuide(defaults:string, saved?:string|null){
  if(!saved)return defaults;
  return saved.startsWith("## ")?saved:defaults+"\n\n## Brand notes\n"+saved;
}
