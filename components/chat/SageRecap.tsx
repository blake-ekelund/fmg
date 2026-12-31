"use client";

import {useEffect,useRef,useState} from "react";
import Link from "next/link";
import {ArrowUpRight,CheckCircle2,FolderKanban,ListChecks,Palette,RefreshCw,Sparkles} from "lucide-react";
import {formats,titleKey,type CatchUp,type Source,type Suggestion,type Plan,type Receipt} from "@/lib/chatRecap";
import {teams,type Brand} from "@/lib/projects/model";
import {chatFetch} from "./TeamChatProvider";
import Dialog from "./Dialog";
import {errorText,field,primary,secondary} from "./ui";

const url="/api/chat/sage/recap";
// Hold in-flight work across client navigation. Never store private recaps in
// browser storage or return them from memory before rechecking authorization.
const jobs=new Map<string,Promise<CatchUp>>();
function start(key:string,source:Source,viewer:string){
  const job=chatFetch<CatchUp>(url,{source,action:"recap"},viewer);
  jobs.set(key,job);
  const remove=()=>{if(jobs.get(key)===job)jobs.delete(key);};
  job.then(()=>setTimeout(remove,5*60*1000),remove);
  return job;
}

type Props={viewer:string;source:Source;disabled?:boolean;label?:string};
export default function SageRecap({viewer,source,disabled,label}:Props){
  const [open,setOpen]=useState(false);
  const key=[viewer,source.kind,source.id,source.thread??""].join("/");
  return <>
    <button type="button" className={secondary+" chat-recap-button shrink-0"} disabled={disabled}
      aria-label="Catch up with Sage" title="Catch up with Sage" onClick={()=>setOpen(true)}>
      <Sparkles size={16}/><span>Catch up</span>
    </button>
    {open && <CatchUpDialog key={key} cacheKey={key} source={source} viewer={viewer} label={label} close={()=>setOpen(false)}/>}
  </>;
}

type EditorTask=Suggestion & {selected:boolean};
const control=field+" mt-1 !text-sm";
const heading="flex items-center gap-2 text-sm font-semibold text-brand-900";
function CatchUpDialog({cacheKey,source,viewer,label,close}:Props & {cacheKey:string;close:()=>void}){
  const [data,setData]=useState<CatchUp>();
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [receipt,setReceipt]=useState<Receipt>();
  const [tasks,setTasks]=useState<EditorTask[]>([]);
  const [project,setProject]=useState("");
  const [title,setTitle]=useState("");
  const [brand,setBrand]=useState<Brand>("FMG");
  const [note,setNote]=useState("");
  const [design,setDesign]=useState("");
  const [creative,setCreative]=useState<CatchUp["creative"]>();
  const request=useRef({id:"",body:""});
  const loadingRef=useRef(false);
  async function load(refresh:boolean){
    if(loadingRef.current)return;
    loadingRef.current=true;
    setLoading(true);setError("");
    try{
      const prior=refresh?undefined:jobs.get(cacheKey);
      let result=await (prior||start(cacheKey,source,viewer));
      if(prior){
        const check=await chatFetch<{fresh:boolean}>(url,{source,action:"check",stamp:result.stamp},viewer);
        if(!check.fresh)result=await start(cacheKey,source,viewer);
      }
      const linked=result.projects.filter(p=>p.linked);
      setData(result);
      setProject(linked.length===1?linked[0].id:"");
      setTitle(result.title);setBrand(result.brand);setNote("");setDesign("");setCreative(result.creative);
      setTasks(result.tasks.map(t=>({...t,selected:result.board &&
        !result.tracked.some(item=>titleKey(item.name)===titleKey(t.name))})));
    }catch(e){setError(errorText(e));}
    finally{setLoading(false);loadingRef.current=false;}
  }
  useEffect(()=>{
    void load(false);
    // A different viewer, room, ticket, or thread remounts this dialog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);
  const chosen=data?.projects.find(p=>p.id===project);
  const selected=tasks.filter(t=>t.selected);
  const names=selected.map(t=>titleKey(t.name));
  const duplicate=new Set(names).size!==names.length || data?.tracked.some(t=>names.includes(titleKey(t.name)));
  const invalid=duplicate || selected.some(t=>!t.name.trim()) || (project==="new" && !title.trim()) ||
    (design==="new" && (!creative?.name.trim() || !creative.brief.trim() || creative.brand==="FMG"));
  const work=!!(selected.length || project==="new" || note.trim() || design);
  function editTask(i:number,patch:Partial<EditorTask>){
    setTasks(old=>old.map((t,j)=>i===j?{...t,...patch}:t));
  }
  async function save(){
    if(!data || !work || invalid || busy)return;
    setBusy(true);setError("");
    try{
      const plan:Plan={tasks:selected.map(({name,owner,priority,due_date,source})=>({name,owner,priority,due_date,source})),
        project,revision:chosen?.revision,title:project==="new"?title:"",brand,note:project?note:"",design,
        ...(design==="new" && {creative})};
      const body=JSON.stringify(plan);
      if(request.current.body!==body)request.current={id:crypto.randomUUID(),body};
      const saved=await chatFetch<Receipt>(url,{action:"save",source,stamp:data.stamp,requestId:request.current.id,plan},viewer);
      jobs.delete(cacheKey);setReceipt(saved);
    }catch(e){setError(errorText(e));}
    finally{setBusy(false);}
  }
  return <Dialog wide title="Catch up with Sage" close={close} busy={busy}>
    {receipt?<div className="space-y-3 text-sm">
      <h4 className={heading}><CheckCircle2 size={18}/> Work saved</h4>
      {receipt.project && <Link className="recap-link" href={"/projects/"+receipt.project}>Open project · {chosen?.name||title}<ArrowUpRight size={16}/></Link>}
      {receipt.tasks.map((id,i)=><Link key={id} className="recap-link" href={"/task-list/"+id}>{selected[i]?.name||"Open task"}<ArrowUpRight size={16}/></Link>)}
      {receipt.design && <Link className="recap-link" href={"/studio/"+receipt.design}>{design==="new"?"Open Studio draft":"Open linked design"}<ArrowUpRight size={16}/></Link>}
      <p className="text-xs text-ink-muted">No chat message or campaign was sent.</p>
      <button type="button" className={secondary} onClick={close}>Done</button>
    </div>:loading?<div className="rounded-xl bg-brand-50 p-5 text-sm" role="status">
      <p className={heading}><Sparkles size={17}/> Reading the conversation…</p>
      <p className="mt-2 text-ink-muted">You can keep chatting. Reopen Catch up to see your recap.</p>
    </div>:data && creative?<fieldset disabled={busy} className="recap-body min-w-0 space-y-5 text-sm">
      <div className="rounded-2xl bg-brand-50 p-4">
        <div className="flex items-center justify-between gap-2 text-xs text-brand-800">
          <span className="min-w-0 break-words font-medium">Private · {label||"Chat"} · {data.count} {data.count===1?"message":"messages"}</span>
          <button type="button" onClick={()=>void load(true)} className="inline-flex shrink-0 items-center gap-1 p-1" title="Rebuild the recap and reset selections"><RefreshCw size={13}/> Refresh</button>
        </div>
        {data.limited && <p className="mt-1 text-xs text-ink-muted">Based on recent text. Some messages were shortened or left out.</p>}
        <p className="mt-2 whitespace-pre-wrap leading-6 text-ink">{data.summary}</p>
        {([["Decisions",data.decisions],["Open questions",data.questions]] as const).map(([name,list])=>list.length?
          <div key={name} className="mt-3"><h4 className={heading}>{name}</h4>
            <ul className="mt-1 list-disc space-y-1 pl-5">{list.map((s,i)=><li key={i}>{s}</li>)}</ul></div>:null)}
      </div>
      <section>
        <div className="mb-2 flex items-center justify-between">
          <h4 className={heading}><ListChecks size={17}/> Action items · {tasks.length}</h4>
          {!!tasks.length && <button className="px-2 py-1 text-xs font-medium text-brand-700" onClick={()=>setTasks(old=>old.map(t=>({...t,
            selected:!selected.length && !data.tracked.some(x=>titleKey(x.name)===titleKey(t.name))})))}>
            {selected.length?"Clear selection":"Select new tasks"}</button>}
        </div>
        {!tasks.length && <p className="text-ink-muted">Sage found no clear unfinished requests.</p>}
        <div className="space-y-2">
        {tasks.map((t,i)=>{
          const evidence=data.evidence.find(s=>s.source===t.source);
          const tracked=data.tracked.find(x=>titleKey(x.name)===titleKey(t.name));
          return <div key={i} className="rounded-xl border border-line bg-white/40 p-3">
            <div className="flex items-center gap-2">
              <input type="checkbox" aria-label={"Create task "+(i+1)} className="size-4 shrink-0" checked={t.selected} onChange={e=>editTask(i,{selected:e.target.checked})}/>
              <textarea rows={2} className={field+" min-w-0 flex-1 !text-sm"} value={t.name} maxLength={180} aria-label={"Task name "+(i+1)} onChange={e=>editTask(i,{name:e.target.value})}/>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
              <label>Owner<select className={control} value={t.owner} onChange={e=>editTask(i,{owner:e.target.value})}>
                <option value="">Unassigned</option>{data.owners.map((o,j)=><option key={j}>{o}</option>)}</select></label>
              <label>Due date<input type="date" className={control+" min-w-0"} value={t.due_date} onChange={e=>editTask(i,{due_date:e.target.value})}/></label>
              <label>Priority<select className={control} value={t.priority} onChange={e=>editTask(i,{priority:e.target.value as Suggestion["priority"]})}>
                {["Low","Medium","High"].map(v=><option key={v}>{v}</option>)}</select></label>
            </div>
            {tracked && <Link href={"/task-list/"+tracked.id} className="mt-2 block text-xs font-medium text-brand-800 underline">Already on the Task List · Open task</Link>}
            {evidence && <details className="mt-2 text-xs text-ink-muted">
              <summary className="cursor-pointer">Source · {evidence.who}</summary>
              <p className="my-1 leading-5">{evidence.excerpt}</p>
              {evidence.href && <a href={evidence.href} target="_blank" rel="noreferrer" className="underline">Open original message</a>}
            </details>}
          </div>;
        })}
        </div>
      </section>
      <section className="space-y-2">
        <h4 className={heading}><FolderKanban size={16}/> Projects</h4>
        <select className={field} aria-label="Project destination" value={project} onChange={e=>{
          setProject(e.target.value);if(design!=="new")setDesign("");if(!e.target.value)setNote("");
        }}>
          <option value="">No project</option>
          <option value="new">Create a new project</option>
          {data.projects.map(p=><option key={p.id} value={p.id}>{p.name}{p.linked?" · Linked board":""}</option>)}
        </select>
        {chosen && <Link href={"/projects/"+chosen.id} target="_blank" className="block text-xs font-medium text-brand-700 underline">
          {chosen.open} open {chosen.open===1?"task":"tasks"} · {chosen.review} {chosen.review===1?"design":"designs"} in review · Open project</Link>}
        {project==="new" && <>
          <label>Project name<input className={control} value={title} maxLength={120} onChange={e=>setTitle(e.target.value)}/></label>
          <label>Project brand<select className={control} value={brand} onChange={e=>setBrand(e.target.value as Brand)}>
            {Object.entries(teams).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
          {data.board && <p className="text-xs text-ink-muted">The new project will link to this team board.</p>}
        </>}
        {project && <div>
          <label>Shared project update (optional)<textarea className={control} rows={2} maxLength={1600}
            placeholder="Only this text will appear in the project activity." value={note} onChange={e=>setNote(e.target.value)}/></label>
          {!note && <button className="py-1 text-xs text-brand-700 underline" onClick={()=>setNote(data.summary)}>Use recap as editable update</button>}
        </div>}
      </section>
      {data.studio && <section className="space-y-2">
        <h4 className={heading}><Palette size={16}/> Studio</h4>
        <select aria-label="Studio work" className={field} value={design} onChange={e=>setDesign(e.target.value)}>
          <option value="">No Studio changes</option>
          <option value="new">Start a draft{project?" and link to project":""}</option>
          {project && data.designs.map(d=><option key={d.id} value={d.id} disabled={d.projects.includes(project)}>
            {d.name} · {d.brand} · {d.projects.includes(project)?"Already linked":"Link "+d.stage}</option>)}
        </select>
        {design && design!=="new" && <Link href={"/studio/"+design} target="_blank" className="text-xs underline">View this design before linking</Link>}
        {design==="new" && <>
          <div className="grid gap-2 sm:grid-cols-3">
            <label>Brand<select className={control} value={creative.brand} onChange={e=>setCreative({...creative,brand:e.target.value as Brand})}>
              <option value="FMG">Choose brand</option><option value="NI">Natural Inspirations</option><option value="Sassy">Sassy+Co</option></select></label>
            <label>Format<select className={control} value={creative.kind} onChange={e=>setCreative({...creative,kind:e.target.value as typeof creative.kind})}>
              {Object.entries(formats).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
            <label>Audience<select className={control} value={creative.audience} onChange={e=>setCreative({...creative,audience:e.target.value as typeof creative.audience})}>
              <option value="d2c">Consumers</option><option value="wholesale">Wholesale</option><option value="both">Both</option></select></label>
          </div>
          <label>Draft name<input className={control} maxLength={120} value={creative.name} onChange={e=>setCreative({...creative,name:e.target.value})}/></label>
          <label>Creative brief<textarea className={control} rows={3} maxLength={2400} value={creative.brief} onChange={e=>setCreative({...creative,brief:e.target.value})}/></label>
          <label>Headline<input className={control} maxLength={200} value={creative.headline} onChange={e=>setCreative({...creative,headline:e.target.value})}/></label>
          <label>Copy<textarea className={control} rows={3} maxLength={1800} value={creative.copy} onChange={e=>setCreative({...creative,copy:e.target.value})}/></label>
          <p className="text-xs text-ink-muted">Saves an editable draft. No images are generated and nothing is published.</p>
        </>}
      </section>}
      <div className="border-t border-line pt-3">
        <p className="text-xs leading-5 text-ink-secondary">
          Only you see this recap. Selected tasks and project updates are shared with the team.
          {data.board?" Tasks link back to this board.":" Check for private details before saving."}
          {design && " Studio work is visible to Studio users."}
        </p>
        {duplicate && <p role="alert" className="text-xs text-critical">Deselect duplicate tasks or give them distinct names.</p>}
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          <button className={secondary} onClick={close}>Close</button>
          <button className={primary} disabled={!!invalid || !work} onClick={save}>
            {busy?"Saving…":!project && !design?"Create "+selected.length+(selected.length===1?" task":" tasks"):"Save selected work"}
          </button>
        </div>
      </div>
    </fieldset>:null}
    {error && <div role="alert" className="mt-3 space-y-2 text-sm text-critical"><p>{error}</p>
      <button className={secondary} onClick={()=>void load(true)} disabled={loading}>Refresh recap</button></div>}
  </Dialog>;
}
