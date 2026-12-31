import { describe, it, expect } from "vitest";
import { editTarget, StudioEdits } from "@/lib/studio/edits";
const id="b11a807a-c309-49a0-acfe-e55800c6dec4";
const other="0ecbf3d3-3619-462e-9913-e231d9af750e";
const subject="Agave Pear";
const hero={type:"hero",text:subject,image:"pear.jpg",href:"/hand-wash",textRuns:[{value:subject,bold:true}],
  detail:"Original",detailRuns:[{value:"Original",italic:true}],tone:"tint"};
const design={kind:"email",brand:"NI",headline:subject,blocks:[hero,{type:"button",text:"Shop",href:"/shop"}]};
const prior={role:"assistant",content:"Saved.\n\n[Shown: Open → /studio/"+id+"]"};
const ask=(content:string)=>({role:"user",content});
describe("targeted Studio edits",()=>{
  it("recognizes the page, the editor version and a single linked follow-up",()=>{
    expect(editTarget("/chat",[prior,ask("Make it shorter")])).toEqual({id});
    expect(editTarget("/studio/"+other,[prior,ask("Revise this")])).toEqual({id:other});
    expect(editTarget("/studio",[ask("Save the revision in Studio. Design "+id+", version 7, Email, selected block 1.\nNew headline")])).toEqual({id,revision:7});
  });
  it("does not silently pick a source for an adaptation, different task or ambiguous follow-up",()=>{
    for(const q of ["Turn this into a blog post","Make a new one","Update Brooke’s task","Show me projects","Create a separate Sassy design"])
      expect(editTarget("/chat",[prior,ask(q)])).toBeUndefined();
    expect(editTarget("/chat",[{role:"assistant",content:"[Shown: One → /studio/"+id+"; Two → /studio/"+other+"]"},ask("Shorten it")])).toBeUndefined();
    expect(editTarget("/chat",[{role:"assistant",content:"[Open](/studio/"+id+")"},ask("Shorten it")])).toBeUndefined();
  });
  it("changes only the specified words, preserving images, link, styles and every other block",()=>{
    const edits=new StudioEdits({id});
    edits.read({id,revision:6,design});
    const change={action:"revise",blockEdits:[{number:1,text:"Ripe pear, fresh agave"}]};
    expect(edits.prepare(change)).toBeUndefined();
    expect(change).toEqual({action:"revise",id,revision:6,design:{blocks:[
      {type:"hero",text:"Ripe pear, fresh agave",image:hero.image,href:hero.href,tone:"tint",detail:"Original",detailRuns:hero.detailRuns},
      design.blocks[1]]}});
    expect(hero.textRuns[0].value).toBe(subject);
  });
  it("requires a fresh read, rejects a conflicting ID, stale revision, duplicate creation and mixed changes",()=>{
    const edits=new StudioEdits({id});
    expect(edits.prepare({action:"revise",id})).toBeTruthy();
    edits.read({id,revision:6,design});
    expect(edits.prepare({action:"create",design})).toBeTruthy();
    for(const extra of [{id:other},{revision:5},{blockEdits:[{number:3,text:"oops"}]},
      {blockEdits:[{number:1,image:"bad"}]},{blockEdits:[{number:1,text:"A"},{number:1,text:"B"}]},
      {blockEdits:[{number:1,text:"A"}],design:{blocks:[]}}]){
      expect(edits.prepare({action:"revise",id,...extra})).toBeTruthy();
    }
  });
});
