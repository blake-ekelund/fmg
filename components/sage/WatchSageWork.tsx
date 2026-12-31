"use client";

import { useState, type ReactNode } from "react";
import { Check, ChevronDown, ChevronUp, CircleAlert, CircleHelp, Loader2, Sparkles } from "lucide-react";
import type { WorkResult, WorkState, WorkStep } from "@/lib/assistant/work";
import s from "./watch.module.css";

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

// The shell owns progress and disclosure. Each app renders its own artifact.
export function WatchSageWork({run,active,children,status}:{run:WorkState;active:boolean;children?:ReactNode;status?:string|null}){
  const [expanded,setExpanded]=useState<boolean>();
  const [all,setAll]=useState(false);
  const open=expanded??active;
  const running=!run.result;
  const last=run.steps.at(-1);
  const label=run.result?endings[run.result]:last?.status==="running"?last.label:
    status|| (run.preview?"Working on the draft…":"Preparing the draft…");
  const Icon=running?Loader2:run.result==="input"?CircleHelp:run.result==="failed"?CircleAlert:Sparkles;
  const steps=run.steps.filter((v,i)=>all || i>=run.steps.length-2 || !!v.rule || v.key==="skill" || v.key==="artwork" || v.status!=="done");
  return <section className={s.watch} aria-label="Watch Sage Work">
    <button type="button" className={s.heading} onClick={()=>setExpanded(!open)} aria-expanded={open}>
      <span className={s.mark}><Icon size={18} className={running?s.spin:undefined}/></span>
      <span><span className={s.name}>Watch Sage Work <small>· {run.title}</small></span>
        <span role="status" className={s.status}>{label}</span>
      </span>
      {open?<ChevronUp size={17}/>:<ChevronDown size={17}/>}
    </button>
    {open && <div className={s.content}>
      {children}
      {steps.length>0 && <ol className={s.activity}>
        {steps.map(v=><Activity key={v.key} item={v}/>)}
      </ol>}
      {(all || run.steps.length>steps.length) && <button type="button" className={s.more} aria-expanded={all}
        onClick={()=>setAll(!all)}>{all?"Show less":"Show all "+run.steps.length+" steps"} {all?<ChevronUp size={14}/>:<ChevronDown size={14}/>}</button>}
    </div>}
  </section>;
}
