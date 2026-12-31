"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { ArrowUpRight, BookOpen, Images, MousePointer2, Package, PenTool, Search, Wand2 } from "lucide-react";
import { SkillSections } from "@/app/brain/SkillEditor";
import { skillParts } from "@/lib/assistant/skillSections";
import { LibraryGrid, Slide } from "@/components/studio/Canvas";
import { SlideFonts } from "@/components/marketing/social/SlidePreview";
import { SocialWorkPreview } from "@/components/studio/SocialWorkPreview";
import { brands } from "@/lib/studio/design";
import { canOpenPath } from "@/components/navConfig";
import { useUser } from "@/components/UserContext";
import { listImages } from "@/components/image-library/api";
import type { LibraryImage } from "@/components/image-library/types";
import { isReference } from "@/lib/images/higgsfield";
import HiggsfieldStudio from "@/components/image-library/HiggsfieldStudio";
import ProductIdentity from "@/components/products/ProductIdentity";
import type { AppView, PhotoPlan } from "@/lib/assistant/work";
import type { Moment } from "@/lib/assistant/workPlayback";
import css from "@/components/studio/studio.module.css";
import s from "./watch.module.css";

const icons={"Image Library":Images,Products:Package,Brain:BookOpen,Studio:PenTool,Higgsfield:Wand2};
const path={Brain:"/brain",Products:"/products","Image Library":"/marketing/assets",Studio:"/studio",Higgsfield:"/marketing/ai-images"};
type StudioView=Extract<AppView,{app:"Studio"}>;
function typed(value:string,t:number){
  const letters=Array.from(value);
  return letters.slice(0,Math.max(0,Math.ceil(letters.length*Math.min(1,(t-.22)/.57)))).join("");
}

function BrainView({view,t}:{view:Extract<AppView,{app:"Brain"}>;t:number}){
  const parts=skillParts(view.text);
  const target=Math.max(0,parts.findIndex(p=>view.focus && p.body.toLowerCase().includes(view.focus.toLowerCase())));
  const [opened,setOpened]=useState<number[]>();
  const root=useRef<HTMLDivElement>(null);
  const visible=t>=.24;
  useLayoutEffect(()=>{
    if(!root.current || opened)return;
    root.current.querySelector("[data-section='"+target+"'] button")?.setAttribute("data-cue","true");
    const el=root.current.querySelector(visible?"[data-focused=true]":"[data-section='"+target+"']") ??
      root.current.querySelector("[data-section='"+target+"']");
    if(el)root.current.scrollTop+=el.getBoundingClientRect().top-root.current.getBoundingClientRect().top-(visible?52:6);
  },[visible,target,opened]);
  return <div className={s.brain}>
    <strong>{view.title}</strong>
    <div ref={root} className={s.reading}>
      <SkillSections text={view.text} expanded={opened??(visible?[target]:[])} expand={setOpened} focus={view.focus}/>
    </div>
  </div>;
}

function Results({view,t,chosen}:{view:Extract<AppView,{items:unknown}>;t:number;chosen?:string}){
  const assets=view.items.filter(a=>a.url).map((p,i)=>({title:p.title,path:String(i),url:p.url!}));
  const results=useRef<HTMLDivElement>(null);
  const ready=t>=.62;
  useLayoutEffect(()=>{
    const root=results.current;
    const item=root?.querySelector("[data-chosen=true]");
    if(ready && root && item)root.scrollTop+=item.getBoundingClientRect().top-root.getBoundingClientRect().top-70;
  },[ready,chosen]);
  return <div className={s.results} ref={results}>
    <div className={s.search} data-cue><Search size={16}/><span>{view.query?typed(view.query,Math.min(1,t*1.4)):"Recent photos"}</span></div>
    {t>=.6 && (!view.items.length?<p>No matches found.</p>:view.app==="Products"?
      <table className={s.products}>
        <thead><tr><th>Photo</th><th>SKU</th><th>Product</th></tr></thead>
        <tbody>{view.items.map((p,i)=><tr key={i} data-chosen={!!chosen && chosen===p.url}>
          <td>{p.url &&
            // eslint-disable-next-line @next/next/no-img-element -- verified FMG public photo
            <img src={p.url} alt={p.title}/>}</td>
          <ProductIdentity part={p.part??""} name={p.title}/>
        </tr>)}</tbody>
      </table>:assets.length?<div className={css.studio}><LibraryGrid items={assets} selected={chosen}/></div>:
        view.items.map((item,i)=><p key={i}>{item.title}</p>))}
  </div>;
}

function StudioViewPane({view,t}:{view:StudioView;t:number}){
  const {design:d,index,layer}=view;
  const block=d.blocks[index];
  if(layer==="complete")return <SocialWorkPreview design={d}/>;
  const writing=layer==="instagram" || layer==="facebook";
  const copy=layer==="facebook"?d.facebook??"":d.copy;
  const displayed=layer==="slide" && block ? {...d,blocks:d.blocks.map((b,i)=>i===index?
    {...b,text:typed(b.text,t),detail:typed(b.detail,t),kicker:typed(b.kicker,t),label:typed(b.label,t)}:b)}:d;
  return <div className={s.editing}>
    <SlideFonts/>
    <div className={s.paper} data-canvas>
      {layer==="photo" && block?.image?
        // eslint-disable-next-line @next/next/no-img-element -- the exact image attached to this slide
        <img src={block.image} alt={block.alt} className={s.placed} style={{opacity:t>=.73?1:0}}/>:
        layer!=="empty" && block && <Slide design={displayed} i={index}/>}
    </div>
    <div className={s.inspector}>
      <small>{brands[d.brand]} · Slide {index+1}</small>
      <strong>{d.name}</strong>
      {writing?<><label>{layer==="instagram"?"Instagram":"Facebook"}</label><p className={s.typing}>{typed(copy,t)}</p></>:
        <>
          <label>Photo</label>
          {layer==="photo" && block?.image &&
            // eslint-disable-next-line @next/next/no-img-element -- drag source for this exact FMG asset
            <img data-source src={block.image} alt="" className={s.source}/>}
          <p>{layer==="empty"?"Empty canvas":block?.image?block.alt||"FMG photo":"Text layout"}</p>
          {layer==="slide" && <><label>Headline</label><p className={s.typing}>{typed(block?.text||block?.kicker||block?.detail||"",t)}</p></>}
        </>}
    </div>
  </div>;
}

export function ReviewPhoto({plan}:{plan:PhotoPlan}){
  const [data,show]=useState<{images:LibraryImage[];picked:Set<string>}>();
  const [busy,setBusy]=useState(false);
  const [error,fail]=useState("");
  const [saved,done]=useState(false);
  async function review(){
    setBusy(true);fail("");
    try{
      const {images}=await listImages();
      const picked=new Set(plan.refs.map(url=>images.find(img=>img.url===url && img.source!=="unsplash" && isReference(img.path))?.path??""));
      if(picked.has(""))throw new Error("This reference changed. Ask Sage for a current product photo.");
      show({images,picked});
    }catch(e){fail(e instanceof Error?e.message:"Could not load the Image Library.")}
    finally{setBusy(false)}
  }
  return <div className={s.handoff}>
    {saved?<a href="/marketing/ai-images" target="_blank" rel="noreferrer">Open AI Images ↗</a>:
      <button type="button" onClick={review} disabled={busy}>{busy?"Checking references…":"Review one image in Higgsfield"}</button>}
    <small>{saved?"Move the selected photo to the Image Library before using it in Studio.":"Generation uses credits only when you confirm in Higgsfield."}</small>
    {error && <p role="alert">{error}</p>}
    {data && <HiggsfieldStudio {...data} initial={{title:plan.title,prompt:plan.prompt,ratio:plan.ratio,count:1}}
      onArchived={()=>done(true)} close={()=>show(undefined)}/>}
  </div>;
}

export function WorkStage({moment,t,chosen,href}:{moment:Moment;t:number;chosen?:string;href?:string}){
  const {profile}=useUser();
  const v=moment.view;
  const Icon=icons[v.app];
  const destination=path[v.app];
  const target=v.app==="Brain"?destination+"?skill="+encodeURIComponent(v.id):
    v.app==="Studio" && href?.startsWith("/studio/")?href:destination;
  const scene=useRef<HTMLDivElement>(null);
  const pointer=useRef<HTMLSpanElement>(null);
  const carried=useRef<HTMLImageElement>(null);
  const drag=v.app==="Studio" && v.layer==="photo"?v.design.blocks[v.index]?.image:undefined;
  const select=(v.app==="Image Library" || v.app==="Products") && t>.61 && !!chosen && v.items.some(i=>i.url===chosen);
  const click=t>.19 && t<.29 || (select || !!drag) && t>.72 && t<.81;
  // Target the actual controls after layout, including narrow and stacked screens.
  // The cursor only paints. It can never dispatch an event to an app.
  useLayoutEffect(()=>{
    const root=scene.current,arrow=pointer.current;
    if(!root || !arrow)return;
    const area=root.getBoundingClientRect();
    const field=root.querySelector<HTMLElement>("."+s.typing);
    if(field && t<.8)field.scrollTop=field.scrollHeight;
    const source=root.querySelector("[data-source]");
    const canvas=root.querySelector("[data-canvas]");
    const cue=source??field??root.querySelector("[data-cue]")??canvas;
    const center=(el:Element,f=.5)=>{
      const r=el.getBoundingClientRect();
      return {x:r.left-area.left+r.width*f,y:r.top-area.top+r.height/2,w:r.width,h:r.height};
    };
    if(!cue){arrow.style.visibility="hidden";return}
    const from=center(cue,source || cue===canvas ? .5 : .26);
    const fade=(v:number)=>Math.max(0,Math.min(1,v));
    const travel=fade(t/.19);
    let x=area.width*.73*(1-travel)+from.x*travel,y=36*(1-travel)+from.y*travel;
    const destination=source?canvas:select?root.querySelector("[data-chosen=true]"):null;
    if(destination){
      const to=center(destination);
      const f=source?fade((t-.25)/.48):fade((t-.61)/.11);
      x+=(to.x-from.x)*f;y+=(to.y-from.y)*f;
      const item=carried.current;
      if(item)Object.assign(item.style,{left:x+"px",top:y+"px",width:(from.w*(1-f)+to.w*f)+"px",height:(from.h*(1-f)+to.h*f)+"px"});
    }
    Object.assign(arrow.style,{visibility:"visible",left:x+"px",top:y+"px"});
  },[t,select]);
  return <div className={s.stage}>
    <header><Icon size={16}/><strong>{v.app}</strong>
      {canOpenPath(profile?.access??null,destination) && <a href={target} target="_blank" rel="noreferrer">Open app <ArrowUpRight size={14}/></a>}
    </header>
    <div className={s.scene} ref={scene}>
      {v.app==="Brain"?<BrainView view={v} t={t}/>:v.app==="Studio"?<StudioViewPane view={v} t={t}/>:
        v.app==="Higgsfield"?<div className={s.brain}><strong>{v.plan.title} · {v.plan.ratio}</strong>
          <div className={css.studio}><LibraryGrid items={v.plan.refs.map(url=>({path:url,url,title:"Reference photo"}))}/></div>
          <p className={s.typing}>{typed(v.plan.prompt,t)}</p></div>:<Results view={v} t={t} chosen={chosen}/>}
      {drag && t>=.23 && t<.73 &&
        // eslint-disable-next-line @next/next/no-img-element -- transient drag preview
        <img ref={carried} alt="" src={drag} className={s.carried}/>}
      {t<.98 && <span aria-hidden ref={pointer} className={s.pointer} data-click={click} style={{
        opacity:Math.min(1,(.98-t)*5)
      }}><MousePointer2 size={20} fill="currentColor"/><b>Sage</b></span>}
    </div>
  </div>;
}
