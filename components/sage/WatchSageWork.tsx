"use client";

import { useEffect, useState } from "react";
import { Check, ChevronDown, ChevronUp, CircleAlert, CircleHelp, Loader2, Sparkles, Play, Pause, SkipBack, SkipForward, RotateCcw, FastForward } from "lucide-react";
import type { WorkResult, WorkStep } from "@/lib/assistant/work";
import type { Recording, Moment } from "@/lib/assistant/workPlayback";
import dynamic from "next/dynamic";
import s from "./watch.module.css";

const Stage=dynamic(()=>import("./WorkStage").then(m=>m.WorkStage),{ssr:false});
const ReviewPhoto=dynamic(()=>import("./WorkStage").then(m=>m.ReviewPhoto),{ssr:false});

const endings:Record<WorkResult,string>={
  input:"Waiting for your answer",review:"Waiting for your review",saved:"Saved in Studio",
  failed:"Needs attention",finished:"Finished",cancelled:"Cancelled"
};

function Activity({item}:{item:WorkStep}){
  const Icon=item.status==="running"?Loader2:item.status==="done"?Check:CircleAlert;
  return <li data-status={item.status}>
    <Icon size={15} aria-label={item.status} className={item.status==="running"?s.spin:undefined}/>
    <div><strong>{item.label}</strong>
      {item.rule && <q>{item.rule}</q>}
      {item.detail && <p>{item.detail}</p>}
    </div>
  </li>;
}

function duration(frame:Moment){
  const v=frame.view;
  if(v.app==="Brain")return 5100;
  if(v.app==="Higgsfield")return 7200;
  if(v.app==="Studio"){
    if(v.layer==="empty")return 1750;
    if(v.layer==="instagram" || v.layer==="facebook")return 5500;
    return 3300;
  }
  return 4000;
}

export function WatchSageWork({run,active,status,href}:{run:Recording;active:boolean;status?:string|null;href?:string}){
  const [expanded,setExpanded]=useState<boolean>();
  const [all,setAll]=useState(false);
  const open=expanded??active;
  const [position,move]=useState({i:0,ms:0});
  const [paused,pause]=useState(false);
  const [live,follow]=useState(false);
  const [speed,pace]=useState(1);
  const [reduced]=useState(()=>typeof window!=="undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const frames=run.frames;
  const end=frames.length-1;
  const index=live?end:Math.min(position.i,end);
  const frame=frames[index];
  const length=frame?duration(frame):1;
  const finished=position.ms>=length;
  const atEnd=index===end && (live||finished);
  const auto=open && !paused && !live && !!frame && !atEnd;
  useEffect(()=>{
    if(!auto)return;
    const timer=window.setInterval(()=>{
      if(document.hidden)return;
      move(old=>old.ms>=length && old.i<end?{i:old.i+1,ms:0}:{i:old.i,ms:old.ms+60*speed});
    },60);
    return ()=>clearInterval(timer);
  },[auto,end,length,speed]);
  function go(i:number,play=false){
    const selected=Math.max(0,Math.min(i,end));
    follow(false);pause(!play);
    move({i:selected,ms:play?0:duration(frames[selected])});
  }
  const running=!run.result;
  const last=run.steps.at(-1);
  const label=run.result?endings[run.result]:last?.status==="running"?last.label:
    status|| (run.preview?"Working on the draft…":"Preparing the draft…");
  const Icon=running?Loader2:run.result==="input"?CircleHelp:run.result==="failed"?CircleAlert:Sparkles;
  const done=atEnd && !running;
  const chosen=frame && (frame.view.app==="Products"||frame.view.app==="Image Library")?
    run.preview?.design.blocks.find(b=>b.image)?.image??run.plan?.refs[0]:undefined;
  return <section className={s.watch} data-watch-active={active} aria-label="Watch Sage Work">
    <button type="button" className={s.heading} onClick={()=>setExpanded(!open)} aria-expanded={open}>
      <span className={s.mark}><Icon size={18} className={running?s.spin:undefined}/></span>
      <span><span className={s.name}>Watch Sage Work <small>· {run.title}</small></span>
        <span role="status" className={s.status}>{label}</span>
      </span>
      {open?<ChevronUp size={17}/>:<ChevronDown size={17}/>}
    </button>
    {open && <div className={s.content}>
      {frame && <>
        <div className={s.transport} role="group" aria-label="Watch controls">
          <button type="button" aria-label="Previous step" disabled={index<=0} onClick={()=>go(index-1)}><SkipBack size={15}/></button>
          <button type="button" aria-label={done?"Replay":paused||live?"Play":"Pause"} onClick={()=>{
            if(done||live)go(0,true);else pause(!paused);
          }}>{done?<RotateCcw size={16}/>:paused||live?<Play size={16}/>:<Pause size={16}/>}</button>
          <button type="button" aria-label="Next step" disabled={index===end} onClick={()=>go(index+1)}><SkipForward size={15}/></button>
          <span>{index+1} / {frames.length}</span>
          <button type="button" aria-label="Change playback speed" onClick={()=>pace(speed===1?2:speed===2?.5:1)}>{speed}×</button>
          <button type="button" aria-label="Jump to latest" aria-pressed={live} onClick={()=>{follow(true);pause(false)}}><FastForward size={15}/> Latest</button>
        </div>
        <div className={s.meter}><div style={{width:100*(index+(live?1:Math.min(1,position.ms/length)))/frames.length+"%"}}/></div>
        <div className={s.now}><strong>{frame.label}</strong>
          <small>{frame.assembly?"Layer replay":live?"Latest result":paused?"Paused":running && atEnd?"Live result":"Action replay"}</small>
        </div>
        <Stage key={index} moment={frame} t={live||reduced?1:Math.min(1,position.ms/length)} chosen={chosen} href={href}/>
        {frame.detail && <p className={s.detail}>{frame.detail}</p>}
      </>}
      {run.plan && active && <ReviewPhoto plan={run.plan}/>}
      {all && <ol className={s.activity}>
        {run.steps.map(v=><Activity key={v.key} item={v}/>)}
      </ol>}
      {run.steps.length>0 && <button type="button" className={s.more} aria-expanded={all}
        onClick={()=>setAll(!all)}>{all?"Show less":"Show all "+run.steps.length+" steps"} {all?<ChevronUp size={14}/>:<ChevronDown size={14}/>}</button>}
    </div>}
  </section>;
}
