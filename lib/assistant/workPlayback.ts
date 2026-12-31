import {updateWork, type WorkUpdate, type WorkState, type AppView} from "./work";
import type {Design} from "@/lib/studio/design";

export type Moment={label:string;view:AppView;detail?:string;assembly?:boolean};
export type Recording=WorkState & {frames:Moment[]};

// Batch-safe. A reader can deliver many objects before React paints once.
// Save the app's output at each boundary, never re-run an action on replay.
export function recordWork(old:Recording|undefined,event:WorkUpdate):Recording|undefined{
  const current=updateWork(old,event);
  if(!current)return;
  if(event.kind==="start")return {...current,frames:[]};
  if(old?.result)return old;
  const next:Moment[]=[];
  const previous=old?.preview?.design;
  if(event.kind==="photo")next.push({label:"Prepare one photo for review",view:{app:"Higgsfield",plan:event.plan}});
  if(event.kind==="step" && event.step.view){
    const {view,label,detail}=event.step;
    next.push({view,label,detail});
  }
  if(event.kind==="preview" && event.preview.app==="social"){
    const d=event.preview.design;
    const index=Math.max(0,d.blocks.length-1);
    if(event.existing){
      next.push({label:"Open existing draft",view:{app:"Studio",design:d,index,layer:"complete"}});
    }else if(d.blocks.length){
      const same=previous && previous.brand===d.brand && previous.name===d.name;
      const prior=same?previous?.blocks:undefined;
      const add=(label:string,i:number,layer:Extract<AppView,{app:"Studio"}>["layer"])=>
        next.push({label,assembly:true,view:{app:"Studio",design:d,index:i,layer}});
      for(const [i,b] of d.blocks.entries()){
        const before=prior?.[i];
        if(before && JSON.stringify(before)===JSON.stringify(b))continue;
        const number=d.blocks.length===1?"":" · Slide "+(i+1);
        if(!before && !i)add("Start with a blank canvas",i,"empty");
        if(b.image && b.image!==before?.image)add((before?"Replace the photo":"Place the photo")+number,i,"photo");
        if(!b.image || b.layout!=="photo" || b.text || b.detail || b.kicker || b.label)
          add((b.text || b.detail || b.kicker || b.label?"Add the slide text":"Apply the layout")+number,i,"slide");
      }
    }
  }
  const frames=old?.frames??[];
  // Captions can arrive before the art. Show them after the slide layers.
  // Checks are the first boundary after a complete tool input.
  if((event.kind==="step" && /^(?:rule|visual|photo|check|proof)\d+$/.test(event.step.key) || (event.kind==="end" && event.result!=="input")) &&
      previous?.blocks.length && !frames.some(f=>f.view.app==="Studio" && f.view.design===previous && f.view.layer==="facebook")){
    const design:Design=previous;
    const index=Math.max(0,design.blocks.length-1);
    const latest=[...frames].reverse().find(f=>f.view.app==="Studio" && (f.view.layer==="instagram"||f.view.layer==="facebook"||f.view.layer==="complete"));
    const last=latest?.view.app==="Studio"?latest.view.design:undefined;
    const captions:Moment[]=[];
    if(design.copy && last?.copy!==design.copy)
      captions.push({label:"Write the Instagram caption",assembly:true,view:{app:"Studio",design,index,layer:"instagram"}});
    if(design.facebook && last?.facebook!==design.facebook)
      captions.push({label:"Adapt the caption for Facebook",assembly:true,view:{app:"Studio",design,index,layer:"facebook"}});
    next.unshift(...captions);
  }
  if(event.kind==="end" && previous && event.result!=="input")
    next.push({label:event.result==="failed"?"Last preview":"Review the draft",view:{app:"Studio",design:previous,index:0,layer:"complete"}});
  return {...current,frames:next.length?[...frames,...next].slice(-100):frames};
}
