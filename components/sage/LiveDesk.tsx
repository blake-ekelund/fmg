"use client";

import dynamic from "next/dynamic";
import {useEffect,useRef,useState} from "react";
import {BookOpen,Images,Package,PenTool,Pause,Play,Square,Sparkles,CornerDownLeft,Check,Loader2,MousePointer2} from "lucide-react";
import {useUser} from "@/components/UserContext";
import {canOpenPath} from "@/components/navConfig";
import type {WorkState} from "@/lib/assistant/work";
import {readingMs,type LiveControl} from "@/lib/assistant/live";
import {SageApp} from "./liveApp";
import studio from "@/components/studio/studio.module.css";
import s from "./live.module.css";

const loading=()=> <div className={s.waiting}>Opening the app…</div>;
const Brain=dynamic(()=>import("@/app/brain/page"),{ssr:false,loading});
const Products=dynamic(()=>import("@/components/products/ProductListPage"),{ssr:false,loading});
const Library=dynamic(()=>import("@/components/image-library/ImageLibraryPage"),{ssr:false,loading});
const Editor=dynamic(()=>import("@/components/studio/Editor"),{ssr:false,loading});
const apps={Brain:["/brain",BookOpen],Products:["/products",Package],"Image Library":["/marketing/assets",Images],Studio:["/studio",PenTool]} as const;

type Props={control:LiveControl;run:WorkState;direct:boolean;redirect:(text:string)=>void;keep?:(text:string)=>void};
export default function LiveDesk({control,run,direct,redirect,keep}:Props){
  const {profile}=useUser();
  const panel=useRef<HTMLDialogElement>(null);
  const pane=useRef<HTMLDivElement>(null);
  const cursor=useRef<HTMLSpanElement>(null);
  const [direction,setDirection]=useState("");
  const [ready,setReady]=useState("");
  const [delay,setDelay]=useState("");
  const [,render]=useState(0);
  const {gate,paused,remaining,committing}=control.state;
  const id=gate?.id;
  const view=run.app;
  const app=view?.app==="Higgsfield"?undefined:view?.app;
  const [path,Icon]=app?apps[app]:["",Sparkles];
  const allowed=!!path && canOpenPath(profile?.access??null,path);
  const last=run.steps.at(-1);
  const saving=gate?.point==="save";
  const waiting=id && ready!==id && !paused;
  useEffect(()=>{
    const modal=panel.current!;
    modal.showModal();
    const hidden=()=>{if(document.hidden)control.hold(true)};
    hidden();
    document.addEventListener("visibilitychange",hidden);
    return ()=>{document.removeEventListener("visibilitychange",hidden);modal.close()};
  },[control]);
  useEffect(()=>{
    // Mark the control being updated in the mounted app, never replay an
    // old event or click a generic DOM element.
    const node=pane.current,tag=cursor.current;
    if(!node || !tag)return;
    const mark=()=>{
      const fields=node.querySelectorAll("textarea");
      const field=view?.app==="Studio" && view.design.facebook?fields[1]:fields[0];
      const item=node.querySelector<HTMLElement>("[data-focused=true], [data-sage-search], [data-sage-ready=true] [aria-expanded=true]")??field;
      if(!item){tag.hidden=true;return}
      const bounds=node.getBoundingClientRect(),at=item.getBoundingClientRect();
      tag.hidden=at.bottom<bounds.top || at.top>bounds.bottom-36;
      tag.style.left=Math.max(0,Math.min(bounds.width-72,at.left-bounds.left+Math.min(170,at.width*.72)))+"px";
      tag.style.top=(at.top-bounds.top+Math.min(at.height-5,36))+"px";
    };
    mark();
    const observer=new MutationObserver(mark);
    observer.observe(node,{childList:true,subtree:true});
    node.addEventListener("scroll",mark);
    window.addEventListener("resize",mark);
    return ()=>{observer.disconnect();node.removeEventListener("scroll",mark);window.removeEventListener("resize",mark)};
  },[app,view,ready]);
  useEffect(()=>{
    // A live app can take time to load its own authenticated data. Do not
    // advance based on the transport or a timer until the app itself is ready.
    if(!id || paused)return;
    const limit=setTimeout(()=>setDelay(id),12000);
    let positioned=false;
    const timer=setInterval(()=>{
      const node=pane.current;
      if(!node || document.hidden || !panel.current?.open || !allowed)return;
      const ready=node.querySelector('[data-sage-ready="true"]');
      if(!ready)return;
      clearTimeout(limit);
      if(!positioned){
        const focus=node.querySelector("[data-focused=true]")??node.querySelector("[data-sage-search]")??ready;
        node.scrollTop+=focus.getBoundingClientRect().top-node.getBoundingClientRect().top-74;
        setReady(id);positioned=true;
        return;
      }
      control.tick(100,id);
      render(n=>n+1);
    },100);
    return ()=>{clearTimeout(limit);clearInterval(timer)};
  },[id,paused,allowed,control]);
  function change(text:string){
    if(committing)return;
    setDirection(text);
    keep?.(text);
    if(text.trim())control.hold(true);
  }
  const label=committing?(direct?"Preparing private review…":"Saving in Studio…"):paused?"Paused before the next action":
    !allowed && app?"This app is unavailable for your account":waiting && delay===id?"Still waiting for the app to load":
    saving?(direct?"Private review in ":"Saving in ")+Math.ceil(remaining/1000)+"s":
    last?.status==="running"?last.label:app==="Studio"?"Editing the social draft":gate?last?.label:"Working on your request…";
  const sources=run.steps.flatMap(step=>step.view && "items" in step.view?step.view.items:[]);
  return <dialog ref={panel} className={s.desk} aria-label="Work live with Sage"
    onKeyDown={e=>{if(e.key==="Escape")e.stopPropagation()}}
    onCancel={e=>{e.preventDefault();control.hold(true)}}>
    <div className={s.layout}>
      <header className={s.head}>
        <div className={s.identity}><Sparkles size={19}/> Sage <span data-paused={paused}>{paused?"Paused":"Live"}</span></div>
        <strong role="status">{label}</strong>
        <div className={s.controls}>
          <button type="button" disabled={committing||!!direction.trim()} onClick={()=>control.hold(!paused)}>
            {paused?<Play size={15}/>:<Pause size={15}/>}{paused?"Resume":"Pause"}</button>
          <button type="button" disabled={committing} onClick={()=>control.stop()}><Square size={13}/> Stop</button>
        </div>
      </header>
      <div className={s.meter}><div style={{width:(gate?100*(1-remaining/readingMs[gate.point]):0)+"%"}}/></div>
      <section className={s.body}>
        <div className={s.surface}>
          <div className={s.bar}><Icon size={17}/><strong>{app??"Sage"}</strong>
            {view?.app==="Brain" && <span>{view.title}</span>}
            {view && "query" in view && gate?.point==="results" && <span>{last?.label}</span>}
            {view?.app==="Studio" && <span>{direct?"Private until you confirm":"Draft only"}</span>}
          </div>
          <div className={s.workarea}>
          <div className={s.viewport} key={app} ref={pane}>
            {!view || !app?<div className={s.waiting}>Opening your workspace…</div>:!allowed?
              <div className={s.waiting}>Sage stopped here. You can give another direction or stop this run.</div>:
              <SageApp.Provider value={{view,paused}}>
                <div inert className={s.app}>
                  {view.app==="Brain"?<Brain/>:view.app==="Products"?<Products/>:view.app==="Image Library"?<Library/>:
                    view.app==="Studio"?<div className={studio.studio}><Editor id="new" kind="social" brand={view.design.brand} reviewer={false}/></div>:null}
                </div>
              </SageApp.Provider>}
          </div>
          <span className={s.cursor} aria-hidden ref={cursor}><MousePointer2 size={20} fill="currentColor"/><b>Sage</b></span>
          </div>
        </div>
        <aside className={s.rail}>
          <h3>Current work</h3>
          {run.steps.slice(-7).reverse().map((step,i)=><section key={step.key} data-current={i===0}>
            {step.status==="running"?<Loader2 size={15}/>:step.status==="done"?<Check size={15}/>:<span>!</span>}
            <div><strong>{step.label}</strong>
              {step.rule && <q>{step.rule}</q>}
              {step.detail && <p>{step.detail}</p>}</div>
          </section>)}
          {sources.some(v=>v.url) && <div className={s.choices}>
            <h3>Choose a photo to redirect Sage</h3>
            {sources.filter(a=>a.url).slice(0,12).map((a,i)=><button type="button" key={i} disabled={committing} title={a.title}
              onClick={()=>change("Use this FMG photo instead — "+a.title+" "+a.url)}>
              {/* eslint-disable-next-line @next/next/no-img-element -- verified FMG asset */}
              <img src={a.url} alt={a.title}/></button>)}
          </div>}
        </aside>
      </section>
      <form className={s.foot} onSubmit={e=>{e.preventDefault();if(direction.trim() && !committing)redirect(direction.trim())}}>
        <div><textarea rows={2} disabled={committing} maxLength={3000} aria-label="Give Sage direction"
          placeholder="Change the photo, adjust the tone, or tell Sage what to do next…"
          value={direction} onChange={e=>change(e.target.value)}
          onKeyDown={e=>{if(e.key==="Enter" && !e.shiftKey && !e.nativeEvent.isComposing){e.preventDefault();e.currentTarget.form?.requestSubmit()}}}/>
          <button className={s.primary} disabled={committing||!direction.trim()}>Redirect Sage <CornerDownLeft size={15}/></button>
        </div>
        <small>{committing?"The final step has started. Wait for the result before editing.":paused?
          "Sage will wait before the next action. A request already in progress may finish.":direct?
          "Typing pauses Sage. Review the proposal in Chat before saving.":"Typing pauses Sage. Nothing gets published."}</small>
      </form>
    </div>
  </dialog>;
}
