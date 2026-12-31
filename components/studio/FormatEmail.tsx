"use client";

import { useEffect, useRef, useState } from "react";
import { EmailEditor, type EmailEditorRef } from "@react-email/editor";
import { StarterKit } from "@react-email/editor/extensions";
import { Bold, Italic, Underline, RemoveFormatting } from "lucide-react";
import type { Block, Run } from "@/lib/studio/design";
import s from "./studio.module.css";

// Studio owns the section order, product data, links and images. Use React
// Email's editor for the copy in that section, with a narrow paste schema.
const extensions = [StarterKit.configure({
  CodeBlockPrism:false,Code:false,TwoColumns:false,ThreeColumns:false,FourColumns:false,ColumnsColumn:false,
  BulletList:false,OrderedList:false,TrailingNode:false,Blockquote:false,ListItem:false,PreviewText:false,
  Strike:false,Heading:false,Divider:false,Link:false,Sup:false,Uppercase:false,PreservedStyle:false,Table:false,
  TableRow:false,TableCell:false,TableHeader:false,Body:false,Container:false,Div:false,Button:false,
  Section:false,GlobalContent:false,AlignmentAttribute:false,StyleAttribute:false,ClassAttribute:false,MaxNesting:false,
})];

function documentFor(text:string,runs?:Run[]) {
  const parts:Run[] = runs?.map(r=>r.value).join("")===text ? runs : [{value:text}];
  const content = parts.flatMap(run=>run.value.split("\n").flatMap((value,i)=>{
    const marks = (["bold","italic","underline"] as const).filter(key=>run[key]).map(type=>({type}));
    return [...(i?[{type:"hardBreak"}]:[]),...(value?[{type:"text",text:value,marks}]:[])];
  }));
  return {type:"doc",content:[{type:"paragraph",content}]};
}

function read(ref:EmailEditorRef) {
  const runs:Run[]=[];
  for (const [i,p] of (ref.getJSON().content??[]).entries()) {
    if (i) runs.push({value:"\n"});
    for(const node of p.content??[]) {
      if(node.type==="hardBreak") runs.push({value:"\n"});
      if(node.type!=="text" || !node.text) continue;
      const run:Run={value:node.text};
      for(const mark of node.marks??[]) {
        if (mark.type==="bold" || mark.type==="italic" || mark.type==="underline") run[mark.type]=true;
      }
      runs.push(run);
    }
  }
  return runs;
}

export default function FormatEmail({block,commit,cancel}:{block:Block;commit:(b:Block)=>void;cancel:()=>void}) {
  const modal = useRef<HTMLDialogElement>(null);
  const editor = useRef<EmailEditorRef>(null);
  const [draft,set] = useState(block);
  const [key,choose] = useState<"text"|"detail">("text");
  const [ready,enable] = useState(false);
  const long = block.type==="text";
  const panel = block.type==="hero" || block.type==="spotlight";
  const max = long ? 6000 : panel ? 100 : 300;
  const bad = draft.text.length>max || draft.detail.length>400 || (draft.textRuns?.length??0)>300 || (draft.detailRuns?.length??0)>300;
  const runs = key==="text"?"textRuns":"detailRuns";
  useEffect(()=>{
    const el=modal.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  return <dialog ref={modal} className={s.format} onCancel={cancel} aria-label="Format email copy">
    <h2>Format email copy</h2>
    <div className={s.row} onMouseDown={e=>{if((e.target as Element).closest("button"))e.preventDefault();}}>
      {panel && <select aria-label="Copy field" value={key} onChange={e=>{enable(false);choose(e.target.value as typeof key);}}>
        <option value="text">Headline</option><option value="detail">Supporting text</option>
      </select>}
      <button className={s.icon} aria-label="Bold" onClick={()=>editor.current?.editor?.chain().focus().toggleBold().run()}><Bold size={16}/></button>
      <button className={s.icon} aria-label="Italic" onClick={()=>editor.current?.editor?.chain().focus().toggleItalic().run()}><Italic size={16}/></button>
      <button className={s.icon} aria-label="Underline" onClick={()=>editor.current?.editor?.chain().focus().toggleUnderline().run()}><Underline size={16}/></button>
      <button className={s.icon} aria-label="Clear formatting" onClick={()=>editor.current?.editor?.chain().focus().unsetAllMarks().run()}><RemoveFormatting size={16}/></button>
    </div>
    <EmailEditor key={key} ref={editor} extensions={extensions} className={s.copyField}
      bubbleMenu={{hideWhenActiveNodes:["paragraph"]}} content={documentFor(draft[key],draft[runs])}
      onReady={api=>{enable(true);api.editor?.commands.focus("end");}}
      onUpdate={api=>{
        const items=read(api);
        set(d=>({...d,[key]:items.map(r=>r.value).join(""),[runs]:items.some(r=>r.bold||r.italic||r.underline)?items:undefined}));
      }}/>
    <div className={s.row}>
      <small>{draft[key].length} / {key==="text"?max:400}</small>
      <button className={s.secondary} onClick={cancel}>Cancel</button>
      <button disabled={bad || !ready} className={s.primary} onClick={()=>commit(draft)}>Apply</button>
    </div>
    {bad && <p role="alert">Shorten the copy or simplify its formatting.</p>}
  </dialog>;
}
