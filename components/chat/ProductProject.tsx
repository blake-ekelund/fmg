"use client";

import {useEffect,useRef,useState} from "react";
import {ArrowUpRight,Check,ClipboardList,ExternalLink,Images,Save,Sparkles} from "lucide-react";
import {useUser} from "@/components/UserContext";
import {canOpenPath} from "@/components/navConfig";
import {ratios} from "@/lib/images/higgsfield";
import {productPath,type ChatProduct} from "@/lib/chatActions";
import {timeOf,type Inbox} from "@/lib/chat";
import {blankDraft,limits,projectSearch,reviewText,studioDesign,suggestedCount,suggestedReviewer,
  type Project,type ProjectDraft,type Source} from "@/lib/chatProject";
import {chatFetch} from "./TeamChatProvider";
import {ProductPicker,useCatalog} from "./ChatProducts";
import ChatTask from "./ChatTask";
import PhotoReview from "./PhotoReview";
import Dialog from "./Dialog";
import {errorText,field,primary,secondary} from "./ui";

const api="/api/chat/projects";
const input=field+" mt-1 !text-sm";
const labels={title:"Image title",headline:"Product headline",prompt:"Higgsfield scene and brand direction",copy:"Product description",review:"Review instructions"};
type Props={inbox:Inbox;room:string;instruction:string;context:string;close:()=>void};
type Response={project:Project;source:Source};
export default function ProductProject({inbox,room,instruction,context,close}:Props){
  const {profile}=useUser();
  const studio=canOpenPath(profile?.access||null,"/studio");
  const {products,load,failed}=useCatalog();
  const [list,setList]=useState<Project[]|null>(null);
  const [source,setSource]=useState<Source|null>(null);
  const [project,setProject]=useState<Project|null>(null);
  const [draft,setDraft]=useState<ProjectDraft>(blankDraft);
  const [request,setRequest]=useState("");
  const [busy,setBusy]=useState("");
  const [status,setStatus]=useState("");
  const [error,setError]=useState("");
  const [task,setTask]=useState(false);
  const [photos,setPhotos]=useState(false);
  const [taskBusy,setTaskBusy]=useState(false);
  const [added,setAdded]=useState("");
  const [share,setShare]=useState(false);
  const [discard,setDiscard]=useState(false);
  const output=useRef<HTMLDivElement>(null);
  const manual=useRef({count:false,reviewer:false});
  const dirty=!!project && JSON.stringify(draft)!==JSON.stringify(project.draft);
  const complete=!!draft.title.trim() && !!draft.prompt.trim() && !!draft.copy.trim();
  useEffect(load,[load]);
  useEffect(()=>{
    let live=true;
    void chatFetch<{projects:Project[]}>(api,{action:"list",room}).then(data=>{if(live)setList(data.projects);})
      .catch(()=>{if(live)setError("Could not load saved projects.");});
    return ()=>{live=false;};
  },[room]);
  function update(patch:Partial<ProjectDraft>){
    setDraft(old=>({...old,...patch}));setShare(false);setStatus("");setError("");setDiscard(false);
  }
  function exit(){
    if(dirty && !discard){setDiscard(true);return;}
    close();
  }
  async function open(part:string,saved?:Project){
    if(busy)return;
    setBusy("Reading product and references…");setError("");
    try{
      const {source:s}=await chatFetch<{source:Source}>(api,{room,part,action:"source"});
      const d=saved?.draft || {...blankDraft,instruction:instruction.slice(0,1200),count:suggestedCount(instruction),
        reviewer:suggestedReviewer(instruction,inbox.people),photos:s.refs.slice(0,1).map(r=>r.path)};
      setProject(saved || {id:crypto.randomUUID(),revision:0,part,draft:d,updated_at:""});
      const photos=d.photos.filter(path=>s.refs.some(r=>r.path===path));
      if(photos.length!==d.photos.length)setStatus("Some original photos are no longer linked. Check the selection.");
      setDraft({...d,photos});setSource(s);
    }catch(e){setError(errorText(e));}
    finally{setBusy("");}
  }
  async function persist(action:"draft"|"save",d=draft){
    if(!project || !source || busy)return;
    setBusy(action==="draft"?"Sage is drafting from your selected references…":"Saving…");setStatus("");setError("");
    try{
      const result=await chatFetch<Response>(api,{action,room,part:source.part,id:project.id,revision:project.revision,draft:d,request});
      setProject(result.project);setSource(result.source);setDraft(result.project.draft);setRequest("");setDiscard(false);
      setStatus(action==="draft"?"Sage draft saved privately. Check the wording and references.":"Private changes saved.");
      if(action==="draft")requestAnimationFrame(()=>output.current?.scrollIntoView({block:"center"}));
    }catch(e){setError(errorText(e));}
    finally{setBusy("");}
  }
  async function shareStudio(){
    if(!share || !project || !source || busy || dirty || !draft.photos.length)return;
    setBusy("Saving to Studio…");setError("");
    try{
      const row=await chatFetch<{id:string;revision:number}>("/api/studio",{
        ...draft.studio,action:"save",design:studioDesign(draft,source),note:"Sage product project · "+source.part,
      });
      const linked={...draft,studio:{id:row.id,revision:row.revision}};
      setDraft(linked);setShare(false);
      const result=await chatFetch<Response>(api,{action:"save",room,part:source.part,id:project.id,revision:project.revision,draft:linked});
      setProject(result.project);setDraft(result.project.draft);
      setStatus("Studio draft saved. Open Studio for review and Higgsfield.");
    }catch(e){setError(errorText(e));}
    finally{setBusy("");}
  }
  const picker=products || failed ? <ProductPicker project initial={projectSearch(instruction+" "+context,products||[])}
    choose={(p:ChatProduct)=>void open(p.part)}/> : <p>Loading products…</p>;
  return <Dialog title="Sage · Product project" close={exit} busy={!!busy} wide={!!source}>
    {discard && <div className="mb-4 space-y-2 rounded-xl bg-amber-50 p-3 text-sm">
      <p>You have unsaved edits. Keep editing or discard them?</p>
      <button className={secondary} onClick={()=>setDiscard(false)}>Keep editing</button>{" "}
      <button className={secondary} onClick={close}>Discard edits</button>
    </div>}
    {!source || !project ? <fieldset disabled={!!busy} className="min-w-0 space-y-4">
      <p className="text-sm leading-6 text-ink-muted">Choose a SKU for product copy, photos and a review task. Drafts are private until you share them.</p>
      {!!list?.length && <details open={!instruction}>
        <summary className="cursor-pointer text-sm font-semibold text-brand-900">My saved projects · {list.length}</summary>
        <div className="max-h-40 overflow-y-auto">{list.map(p=><button key={p.id}
          className="mt-1 block w-full truncate rounded-lg bg-brand-50 p-2 text-left text-sm" onClick={()=>open(p.part,p)}>
          {p.part} · {p.draft.title || "Untitled"}<span className="block text-xs text-ink-muted">{timeOf(p.updated_at)}</span></button>)}</div>
      </details>}
      {picker}
    </fieldset> : <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-brand-50 p-3">
        <div><strong className="text-brand-900">{source.name}</strong>
          <div className="text-xs text-ink-muted">{source.part} · {source.size} · {source.brand==="NI"?"Natural Inspirations":"Sassy + Co"}</div>
        </div>
        <a className={secondary} href={productPath(source.part)} target="_blank" rel="noreferrer">Catalog <ArrowUpRight size={15}/></a>
      </div>
      <fieldset disabled={!!busy} className="min-w-0 space-y-4 text-sm">
        <div className="grid gap-5 md:grid-cols-2">
          <div className="min-w-0 space-y-3">
            <details className="rounded-lg border border-line p-3 text-xs leading-5 text-ink-secondary">
              <summary className="cursor-pointer font-semibold">Current product copy and Brain guidance</summary>
              <p className="my-2 whitespace-pre-wrap">{source.current || "No existing description."}</p>
              <p>{source.guidance.length?"Approved Brain topics · "+source.guidance.join(", "):"No approved Brain entries for this product yet."}</p>
            </details>
            <label className="block font-medium">What should Sage prepare?
              <textarea maxLength={1200} rows={3} className={input} placeholder="Rewrite the product copy, plan five lifestyle images and prepare a review task for Brooke."
                value={draft.instruction} onChange={e=>{
                  const instruction=e.target.value;
                  update({instruction,
                    ...(!project.revision && !manual.current.count && {count:suggestedCount(instruction)}),
                    ...(!project.revision && !manual.current.reviewer && {reviewer:suggestedReviewer(instruction,inbox.people)}),
                  });
                }}/>
            </label>
            <div className="flex items-center justify-between"><strong>Product references</strong><span>{draft.photos.length} of 10</span></div>
            <p className="text-xs text-ink-muted">Choose the main photo first. Sage receives only your selected photos, product details, project instructions and relevant approved Brain entries.</p>
            <div className="grid max-h-52 grid-cols-3 gap-2 overflow-y-auto p-1">
              {source.refs.map(r=>{
                const n=draft.photos.indexOf(r.path);
                return <button key={r.path} className="relative rounded-lg border border-line p-1 aria-pressed:ring-2 aria-pressed:ring-brand-500"
                  aria-pressed={n>=0} disabled={n<0 && draft.photos.length>=10}
                  onClick={()=>update({photos:n>=0?draft.photos.filter(p=>p!==r.path):[...draft.photos,r.path]})}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- same public reference as the catalog */}
                  <img src={r.url} alt={r.label} loading="lazy" className="aspect-square w-full rounded-md object-contain"/>
                  {n>=0 && <span className="absolute right-1 top-1 grid size-6 place-items-center rounded-full bg-brand-700 text-xs text-white">{n+1}</span>}
                  <span className="block truncate text-xs">{r.label}</span>
                </button>;
              })}
            </div>
            {!draft.photos.length && <p className="text-xs">Select a reference to prepare a Higgsfield request. You can still draft copy.</p>}
            <div className="grid grid-cols-2 gap-3">
              <label>Images requested<select className={input} value={draft.count} onChange={e=>{manual.current.count=true;update({count:Number(e.target.value)});}}>
                {Array.from({length:10},(_,i)=><option key={i}>{i+1}</option>)}</select></label>
              <label>Crop<select className={input} value={draft.ratio} onChange={e=>update({ratio:e.target.value})}>
                {ratios.map(r=><option key={r}>{r}</option>)}</select></label>
            </div>
            <label className="block">Reviewer<select className={input} value={draft.reviewer} onChange={e=>{manual.current.reviewer=true;update({reviewer:e.target.value});}}>
              <option value="">Unassigned</option>{inbox.people.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
            </select></label>
            {complete && <label className="block">What should Sage change?
              <textarea rows={2} maxLength={1000} className={input} value={request} onChange={e=>setRequest(e.target.value)}
                placeholder="Keep the scene, make the copy shorter…"/>
            </label>}
            <button className={primary+" w-full"} onClick={()=>persist("draft")}><Sparkles size={16}/>{complete?"Revise with Sage":"Draft with Sage"}</button>
            <p className="text-xs leading-5 text-ink-muted">This saves a private draft. It won’t generate images, change the catalog, post a message or assign a task.</p>
          </div>
          <div ref={output} className="min-w-0 space-y-3">
            {(Object.keys(labels) as (keyof typeof labels)[]).map(k=><label className="block font-medium" key={k}>{labels[k]}
              {k==="title" || k==="headline" ? <input className={input} maxLength={limits[k]} value={draft[k]} onChange={e=>update({[k]:e.target.value})}/> :
                <textarea className={input} rows={k==="review"?3:5} value={draft[k]} maxLength={limits[k]} onChange={e=>update({[k]:e.target.value})}/>}
            </label>)}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <button disabled={!dirty && !!project.revision} className={secondary} onClick={()=>persist("save")}><Save size={15}/>Save privately</button>
          {!draft.studio && <button className={secondary} disabled={dirty || !complete || !draft.photos.length} onClick={()=>setPhotos(true)}>
            <Images size={16}/>Review in Higgsfield</button>}
          {studio && <button className={secondary} disabled={dirty || !complete || !draft.photos.length} onClick={()=>setShare(true)}>
            <Images size={16}/>{draft.studio?"Update Studio draft":"Share with Studio"}</button>}
          {draft.studio && <a className={secondary} href={"/studio/"+draft.studio.id} target="_blank" rel="noreferrer">Open Studio <ExternalLink size={14}/></a>}
          {!added ? <button className={primary} disabled={dirty || !draft.copy.trim()} onClick={()=>setTask(true)}>
            <ClipboardList size={16}/>Review task</button> :
            <a className={secondary} href={"/task-list/"+added} target="_blank" rel="noreferrer"><Check size={16}/>Open task</a>}
        </div>
        {dirty && <p className="text-xs text-ink-muted">Save your edits before sharing or preparing a task.</p>}
        {share && <div className="space-y-2 rounded-xl bg-accent-50 p-3">
          <p>Share this image brief, {draft.photos.length} references, proposed copy and review instructions with Studio users? The draft requests {draft.count} images. Paid generation is a separate step in Higgsfield.</p>
          <button className={primary} onClick={shareStudio}>Confirm Studio draft</button>{" "}
          <button className={secondary} onClick={()=>setShare(false)}>Cancel</button>
        </div>}
      </fieldset>
      {photos && <PhotoReview project={project} source={source} close={()=>setPhotos(false)}/>}
      {task && <Dialog title="Review task" busy={taskBusy} close={()=>setTask(false)}>
        <ChatTask seed={{id:project.id,text:reviewText(draft,source,draft.studio?.id),owner:draft.reviewer,repeat:false}}
          saving={setTaskBusy} done={saved=>{setTask(false);if(saved)setAdded(project.id);}}/>
      </Dialog>}
    </>}
    {(busy || status || error) && <p role={error?"alert":"status"} className={"sticky bottom-0 mt-2 rounded-xl p-3 text-sm shadow-card "+(error?"bg-red-50 text-critical":"bg-brand-50 text-brand-900")}>
      {error || busy || status}</p>}
  </Dialog>;
}
