"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import {useSageApp} from "@/components/sage/liveApp";
import { Check, ChevronDown, History, Pencil, Plus, RotateCcw } from "lucide-react";
import type { BrainPage, BrainRow } from "@/lib/assistant/brainTopics";
import { fullGuide, skillLimit, skillParts, skillText, type SkillPart } from "@/lib/assistant/skillSections";
import { briefLimit, briefSections, briefText, guideProblem } from "@/lib/assistant/brandBrief";
import BrandBrief from "./BrandBrief";
import CharacterList from "./CharacterList";

const button="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-4 py-2 text-[length:max(16px,1rem)] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:opacity-50";
const primary=button+" bg-brand-700 text-white hover:bg-brand-800";
const secondary=button+" border border-brand-300 bg-surface text-brand-800 hover:bg-brand-50";

function Reader({text}:{text:string}){
  return <div className="space-y-4 text-[length:max(18px,1.125rem)] leading-[1.65] text-ink [overflow-wrap:anywhere]">
    {skillParts(text).map((part,i)=><div key={i}><h4 className="font-semibold">{part.title}</h4>
      <p className="whitespace-pre-wrap">{part.body}</p></div>)}
  </div>;
}

export function SkillSections({text,expanded,expand,edit,busy,focus}:{
  text:string;expanded:number[];expand:(v:number[])=>void;edit?:(i:number)=>void;busy?:boolean;focus?:string;
}){
  const id=useId();
  const groupId=edit?"skill-part":id;
  return (
      <div className={edit?"mt-5 space-y-3":"space-y-2"}>
        {skillParts(text).map((part,i)=>{
          const open=expanded.includes(i);
          return <section key={i} data-section={i} className="overflow-hidden rounded-xl border border-line">
            <h3><button className="flex min-h-[56px] w-full items-center justify-between gap-3 bg-brand-50 px-4 py-3 text-left text-[length:max(18px,1.125rem)] font-semibold text-brand-900 hover:bg-brand-100"
              aria-expanded={open} aria-controls={groupId+"-"+i} onClick={()=>expand(open?expanded.filter(n=>n!==i):[...expanded,i])}>
              {part.title}<ChevronDown size={22} className={open?"shrink-0 rotate-180":"shrink-0"}/>
            </button></h3>
            <div data-skill-text="" id={groupId+"-"+i} hidden={!open} className="space-y-3 p-4">
              {(!edit || part.title!=="Meet the Characters") && part.body.split(/\n+/).map((line,n)=><p key={n} data-focused={!!focus && line.toLowerCase().includes(focus.toLowerCase())} className="text-[length:max(18px,1.125rem)] leading-[1.65] text-ink [overflow-wrap:anywhere]">{line}</p>)}
              {edit && <button disabled={busy} className={secondary} onClick={()=>edit(i)} aria-label={"Edit "+part.title}><Pencil size={17}/> Edit this section</button>}
              {edit && part.title==="Meet the Characters" && <CharacterList body={part.body}/>}
            </div>
          </section>;
        })}
      </div>
  );
}

type Props={
  pages:BrainPage[]; choose:(id:string)=>void;
  interview:()=>void;link?:{href:string;label:string};
  page:BrainPage; canApprove:boolean; editing:boolean; busy:boolean;
  setEditing:(state:boolean)=>void; versions:BrainRow[]|null; history:()=>void;
  save:(action:BrainRow["action"],text:string)=>Promise<void>; error:string; message:string;
};

export default function SkillEditor({page,pages,choose,canApprove,editing,setEditing,busy,versions,history,save,error,message,interview,link}:Props){
  const row=page.current;
  const noun=page.master?"guide":"skill";
  const children=pages.filter(p=>p.inherits===page.id);
  const parent=pages.find(p=>p.id===page.inherits);
  const examples=pages.find(p=>p.id===page.id+"-example");
  const defaults=page.builtIn??page.starter;
  const documentFor=(text?:string|null)=>page.builtIn?fullGuide(defaults,text):text??defaults;
  const current=documentFor(row?.content);
  const app=useSageApp()?.view;
  const reading=app?.app==="Brain" && app.id===page.id?app:undefined;
  const live=(row?.approved || page.builtIn) ? documentFor(row?.approved) : "";
  useEffect(()=>{
    if(window.matchMedia("(max-width: 1023px)").matches)heading.current?.scrollIntoView({block:"start"});
  },[page.id]);
  const [parts,setParts]=useState<SkillPart[]>(()=>skillParts(current));
  const [confirm,setConfirm]=useState<"approve"|"pause"|null>(null);
  const [expanded,expand]=useState<number[]>([0]);
  const [focus,setFocus]=useState<number|null>(null);
  const heading=useRef<HTMLDivElement>(null);
  const fields=useRef<(HTMLTextAreaElement|null)[]>([]);
  const draft=skillText(parts);
  const problem=page.master?guideProblem(parts,defaults):"";
  const ready=!problem && draft!==skillText(skillParts(current)) && draft.length<=skillLimit && parts.every(p=>p.body.trim());
  const active=!!row?.approved && row.approved===row.content;
  const pending=!!row && !active && row.action!=="pause";
  const status=active?"Sage uses this version":pending?"Draft awaiting approval":page.builtIn?"Sage uses the original "+noun:"Awaiting approval";
  const fallback=page.builtIn?"Sage will use the original "+noun+" again.":"Sage will stop using this skill.";
  useEffect(()=>{
    if(!editing)return;
    function warn(event:BeforeUnloadEvent){event.preventDefault();event.returnValue=true;}
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  },[editing]);
  useEffect(()=>{
    if(editing && focus!==null){
      const input=fields.current[focus];
      input?.focus({preventScroll:true});
      input?.scrollIntoView({block:"center"});
    }
  },[editing,focus]);

  function start(text=current,index=0){
    setConfirm(null);
    setParts(skillParts(text));
    expand([index]);
    setEditing(true);
    setFocus(index);
  }
  function finish(){heading.current?.scrollIntoView({block:"start"});}
  async function submit(action:BrainRow["action"]){
    setConfirm(null);
    await save(action,action==="draft"?draft:row?.content??page.starter);
    finish();
  }

  if(reading){
    const selected=Math.max(0,skillParts(reading.text).findIndex(p=>reading.focus && p.body.toLowerCase().includes(reading.focus.toLowerCase())));
    return <article data-sage-ready="true" className="min-w-0 space-y-4 rounded-2xl border border-line bg-surface p-5">
      <h2 className="text-2xl font-semibold text-brand-900">{reading.title}</h2>
      <SkillSections text={reading.text} expanded={[selected]} expand={expand} focus={reading.focus}/>
    </article>;
  }
  const controls=<div className="flex flex-wrap items-center gap-3">
    <button className={primary} disabled={busy || !ready} onClick={()=>submit("draft")}><Check size={20}/>{busy?"Saving…":"Save draft"}</button>
    <button className={secondary} disabled={busy} onClick={()=>{setParts(skillParts(current));setEditing(false);finish();}}>Cancel</button>
    <span className="text-[length:max(16px,1rem)] text-ink-secondary">{draft.length.toLocaleString("en-US")} / 12,000 characters</span>
  </div>;

  return <article aria-label={page.title} className="min-w-0 rounded-2xl border border-line bg-surface p-4 shadow-card sm:p-6">
    <div ref={heading} id="skill-editor" className="scroll-mt-24">
      {!editing && <button className={secondary+" mb-3 lg:hidden"} onClick={()=>document.getElementById("brain-topics")?.scrollIntoView({block:"start"})}>{page.master?"All brands":"All skills"}</button>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[length:max(24px,1.5rem)] font-semibold leading-tight text-brand-900">{page.title}{page.master?" · Master brand guide":""}</h2>
        {!editing && <button className={primary} disabled={busy} onClick={()=>start()}><Pencil size={19}/> Edit {noun}</button>}
      </div>
      <p className="mt-3 text-[length:max(16px,1rem)] font-semibold text-brand-800">{editing?"Editing a draft":status}{row?" · Version "+row.revision:""}</p>
      <p className="mt-2 text-[length:max(18px,1.125rem)] leading-[1.55] text-ink-secondary">{editing?"Change any section, then save your draft. Only the owner can approve it for Sage.":
        pending?(row.approved?"Sage still uses the last approved version.":live?"Sage still uses the original "+noun+".":"Sage will use this skill after approval."):
        row?.action==="pause"?"This saved version is paused. You can edit it or approve it again.":"Open a section to read it. Choose Edit "+noun+" to change the instructions."}</p>
      {parent && !editing && <button className={secondary+" mt-4"} disabled={busy} onClick={()=>choose(parent.id)}>Uses the {parent.title} brand guide</button>}
      {page.master && !editing && <>
        <p className="mt-3 text-lg text-ink">All {children.length} skills below use this guide. Approving a change updates them together.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {children.map(p=><button key={p.id} disabled={busy} className={secondary} onClick={()=>choose(p.id)}>{p.title.split(" · ").slice(1).join(" · ")}</button>)}
        </div>
        <BrandBrief key={row?.revision} live={live} approved={!!row?.approved} title={page.title}/>
        {examples && <div className="mt-4 rounded-xl border border-line p-4">
          <button disabled={busy} className={secondary} onClick={()=>choose(examples.id)}>Examples we love</button>
          <p className="mt-2 whitespace-pre-wrap text-base leading-relaxed text-ink-secondary [overflow-wrap:anywhere]">{examples.current?.approved || "Save a line, a caption or a photo link and describe what works. Sage learns from approved examples."}</p>
        </div>}
      </>}
      {error && <p className="mt-3 text-[length:max(18px,1.125rem)] font-medium text-critical" role="alert">{error}</p>}
      {!editing && message && <p role="status" className="mt-3 text-[length:max(16px,1rem)] font-medium text-positive">{message}</p>}
    </div>
    {editing ? <div className="mt-4 space-y-4">
      {controls}
      {page.master && <div className="rounded-xl bg-brand-50 p-4 text-lg text-brand-900">
        The first paragraph of each of the first {briefSections} sections goes in the one-page brief after approval. Leave a blank line before extra details.
        <p className="mt-1 font-semibold">Brief length {briefText(parts).length} / {briefLimit}</p>
      </div>}
      {problem && <p role="alert" className="text-lg text-critical">{problem}</p>}
      {parts.map((part,i)=><label key={i} className="block text-[length:max(18px,1.125rem)] font-semibold text-ink">
        {part.title}
        {part.title==="Meet the Characters" && <span className="mt-1 block text-base font-normal text-ink-secondary">
          Keep a blank line between characters. Put the name, hand crème scent and product number on the first line, separated by ·
        </span>}
        <textarea aria-label={part.title} ref={node=>{fields.current[i]=node;}} value={part.body} rows={Math.max(4,Math.min(13,part.body.split("\n").length+3))}
          onChange={e=>setParts(old=>old.map((p,n)=>n===i?{...p,body:e.target.value}:p))} disabled={busy}
          className="mt-2 block min-h-32 w-full resize-y rounded-xl border border-brand-300 bg-surface p-4 text-[length:max(18px,1.125rem)] font-normal leading-[1.65] text-ink [field-sizing:content] focus:outline-2 focus:outline-brand-600"/>
      </label>)}
      {!parts.some(p=>p.title==="Brand notes") && <button className={secondary} disabled={busy}
        onClick={()=>{setParts([...parts,{title:"Brand notes",body:""}]);setFocus(parts.length);}}><Plus size={18}/> Add brand notes</button>}
      {parts.some(p=>!p.body.trim()) && <p className="text-[length:max(16px,1rem)] text-critical">Give each section instructions or remove the empty notes.</p>}
      {parts.some(p=>p.title==="Brand notes") && <button className={secondary} disabled={busy} onClick={()=>{setParts(parts.filter(p=>p.title!=="Brand notes"));setFocus(null);}}>Remove brand notes</button>}
      {draft.length>skillLimit && <p role="alert" className="text-[length:max(16px,1rem)] text-critical">Shorten the draft by {draft.length-skillLimit} characters.</p>}
      {parts.length>1 && controls}
    </div> : <>
      <div className="mt-4 flex flex-wrap gap-2">
        {canApprove && !active && (row || !page.builtIn) && <button className={primary} disabled={busy} onClick={()=>setConfirm("approve")}>Approve for Sage</button>}
        {canApprove && row?.approved && <button className={secondary} disabled={busy} onClick={()=>setConfirm("pause")}>{page.builtIn?"Use original "+noun:"Pause for Sage"}</button>}
        {row && <button className={secondary} disabled={busy} onClick={history} aria-expanded={!!versions}><History size={18}/> Version history</button>}
        {skillParts(current).length>1 && <button className={secondary} onClick={()=>expand(expanded.length===skillParts(current).length?[]:skillParts(current).map((_,i)=>i))}>
          {expanded.length===skillParts(current).length?"Close all sections":"Read all sections"}</button>}
      </div>
      {confirm && <div role="group" aria-label="Confirm change" className="mt-4 space-y-3 rounded-xl border border-brand-200 bg-brand-50 p-4">
        <p className="text-[length:max(18px,1.125rem)] text-ink">{confirm==="approve"?(page.master?"Use this guide for all six skills and the one-page brief?":"Use these instructions for future work in Sage?"):fallback} Existing designs will stay as they are.</p>
        <div className="flex flex-wrap gap-2">
          <button className={primary} disabled={busy} onClick={()=>submit(confirm)}>{confirm==="approve"?"Confirm approval":"Confirm change"}</button>
          <button className={secondary} disabled={busy} onClick={()=>setConfirm(null)}>Cancel</button>
        </div>
      </div>}
      {live && live!==current && <details className="mt-4 rounded-xl border border-line p-4">
        <summary className="cursor-pointer text-[length:max(18px,1.125rem)] font-semibold text-brand-800">See what Sage uses now</summary>
        <Reader text={live}/>
      </details>}
      {versions && <div className="mt-4 space-y-2">
        {versions.map(v=><details key={v.revision} className="rounded-xl border border-line p-4">
          <summary className="cursor-pointer text-[length:max(16px,1rem)] font-semibold text-brand-800">Version {v.revision} · {v.action==="approve"?"Approved":v.action==="pause"?"Paused":"Draft"} · {new Date(v.saved_at).toLocaleDateString("en-US")}</summary>
          <Reader text={documentFor(v.content)}/>
          {v.content!==row?.content && <button className={secondary} onClick={()=>start(documentFor(v.content))}><RotateCcw size={18}/> Use as draft</button>}
        </details>)}
        {current!==defaults && <button className={secondary} onClick={()=>start(defaults)}>Edit from original</button>}
      </div>}
      <SkillSections text={current} expanded={expanded} expand={expand} busy={busy} edit={i=>start(current,i)}/>
      <div className="mt-5 flex flex-wrap gap-3">
        <button className={secondary} onClick={interview} disabled={busy}>Interview with Sage</button>
        {link && <Link className={secondary} href={link.href}>Open {link.label}</Link>}
      </div>
    </>}
  </article>;
}
