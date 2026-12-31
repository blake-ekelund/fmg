"use client";
import { useCallback,useEffect,useRef,useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft,ArrowUpRight,CheckCheck,ChevronRight,ClipboardList,FolderKanban,Hash,Link2,Plus,RefreshCw,Search,Sparkles } from "lucide-react";
import PageMeta from "@/components/PageMeta";
import { useUser } from "@/components/UserContext";
import { FragranceHero,hueVars,useFragrance } from "@/components/dashboard/DashboardHero";
import { openHelpAssistant } from "@/components/HelpAssistant";
import { openProject,phases,projectHref,states,teams,waiting,type Workspace,type Project,type Task } from "@/lib/projects/model";
import { projectsApi,problem } from "./api";
import ProjectForm,{type FormMode} from "./ProjectForm";
import { Calendar,DesignRow,Meter,ProjectCard,TaskRow,Timeline,dateLabel } from "./WorkViews";
import s from "./projects.module.css";

const overview=["Projects","My work","Board","Calendar","Timeline","Approvals"];
const inside=["Tasks","Board","Timeline","Studio","Activity"];
function Tabs({choices,tab,set}:{choices:string[];tab:string;set:(v:string)=>void}){
  return <div className={s.tabScroll}><div className="glass-seg" role="group" aria-label="Project views">
    {choices.map(k=><button key={k} className="glass-btn" aria-pressed={tab===k} onClick={()=>set(k)}>{k}</button>)}
  </div></div>;
}
function ask(p?:Project,draft=false){
  const prompt=!p?"Review my shared FMG projects and open tasks. Give me a short briefing on overdue work, dependencies, approvals and my next three actions. Read only.":
    "Use get_projects with project_id "+p.id+". "+(draft?
    "Help me prepare a linked Studio draft. Ask which deliverable and format I want first. Check for an existing draft before creating anything. Use this project_id on Studio create.":
    "Summarize progress, blockers and the next steps for this project. Suggest changes for my review, without making changes yet.");
  openHelpAssistant(prompt,{fresh:true});
}

export default function Projects({id,create,board}:{id?:string;create?:boolean;board?:string}){
  const {viewingAs}=useUser();
  if(viewingAs)return <p className="p-6">Use your own account to open shared projects.</p>;
  return <Work id={id} create={create} board={board}/>;
}

function Work({id,create,board}:{id?:string;create?:boolean;board?:string}){
  const router=useRouter();
  const {hue}=useFragrance();
  const [w,set]=useState<Workspace>();
  const [error,fail]=useState("");
  const [formError,invalid]=useState("");
  const [busy,lock]=useState(false);
  const [mode,show]=useState<FormMode|undefined>(create?{kind:"create"}:undefined);
  const [tab,switchTab]=useState(id?"Tasks":"Projects");
  const [query,search]=useState("");
  const [filter,select]=useState("current");
  const seq=useRef(0);
  const refresh=useCallback(async()=>{
    const token=++seq.current;
    try{
      const result=await projectsApi<Workspace>(id?"?id="+id:"");
      if(seq.current===token){set(result);fail("");}
    }catch(e){if(seq.current===token)fail(problem(e));}
  },[id]);
  useEffect(()=>{
    const update=()=>{if(!document.hidden&&!busy&&(!mode||!w))void refresh();};
    const initial=window.setTimeout(()=>{if(!w)void refresh();},0);
    const timer=window.setInterval(update,60000);
    const events=["focus","fmg:projects","fmg:studio"];
    events.forEach(k=>window.addEventListener(k,update));
    return ()=>{clearTimeout(initial);clearInterval(timer);events.forEach(k=>window.removeEventListener(k,update));};
  },[refresh,busy,mode,w]);
  const edit=(m?:FormMode)=>{invalid("");show(m);};
  async function save(input:object){
    if(busy)return;
    lock(true);invalid("");fail("");seq.current++;
    try{
      const result=await projectsApi<{id:string}>("",input);
      edit();
      if(mode?.kind==="create"){router.push(projectHref(result.id));return;}
      await refresh();
    }catch(e){if(mode)invalid(problem(e));else fail(problem(e));}
    finally{lock(false);}
  }
  const p=w?.projects.find(p=>p.id===id);
  const meta=<PageMeta title="Projects" description="Plan work, track tasks and review Studio designs with the team."/>;
  const alert=error&&<div role="alert" className={s.error}>{error} <button className="glass-btn" onClick={()=>void refresh()}>Refresh</button> <Link href="/projects">All projects</Link></div>;
  if(!w||(id&&!p))return <div className={s.home}>{meta}{alert||<p role="status">Loading projects…</p>}</div>;
  const ownTasks=w.tasks.filter(t=>t.project_id===id);
  const mine=w.tasks.filter(t=>!t.completed&&!!w.me&&t.owner?.toLowerCase()===w.me.toLowerCase());
  const current=w.projects.filter(openProject);
  const pending=w.designs.filter(d=>d.stage==="review");
  const visible=w.projects.filter(v=>(filter==="current"?openProject(v):filter==="all"||v.status===filter)&&
    [v.name,v.brief,v.owner,teams[v.brand]].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const tasks=w.tasks.filter(t=>!t.completed);
  const selectedBoard=w.boards.find(b=>b.id===p?.board_id);
  const designs=w.designs.filter(d=>d.project_id===id);
  const newTask=()=>edit({kind:"add_tasks"});
  function task(t:Task){
    return <TaskRow key={t.id} t={t} w={w!} edit={p?edit:undefined} busy={busy}
      change={task_status=>void save({action:"task_status",task_status,project_id:id,task_id:t.id})}/>;
  }
  return <div className={s.home+" dash-ni"} style={hueVars(hue)}>
    {meta}
    {p&&<Link className={s.back} href="/projects"><ArrowLeft size={15}/> All projects</Link>}
    <FragranceHero hue={hue} className={s.hero}>
      <p className={s.eyebrow}><FolderKanban size={16}/>{p?teams[p.brand]+" · "+phases[p.status]:"Team workspace"}</p>
      <h1 className="dash-ni-title">{p?p.name:"Projects"}</h1>
      <div className={s.summary}>
        {p?<><span>{p.owner??"Unassigned"}</span><span>{p.due_date?"Due "+dateLabel(p.due_date):"No due date"}</span>
          <span>{ownTasks.filter(t=>waiting(t,ownTasks)).length} blocked</span></>:
          <><button onClick={()=>switchTab("Projects")}>{current.length} open projects</button>
          <button onClick={()=>switchTab("My work")}>{mine.length} tasks for me</button>
          {w.studio&&<button onClick={()=>switchTab("Approvals")}>{pending.length} in review</button>}</>}
      </div>
      {p&&<Meter tasks={ownTasks}/>}
      <div className={s.tools}>
        {p?<><button className="glass-btn glass-btn-primary" onClick={newTask}><Plus size={15}/>New task</button>
          <button className="glass-btn" onClick={()=>edit({kind:"edit"})}>Edit project</button></>:
          <button className="glass-btn glass-btn-primary" onClick={()=>edit({kind:"create"})}><Plus size={16}/> New project</button>}
        <button className="glass-btn" onClick={()=>ask(p)}><Sparkles size={16}/> Sage briefing</button>
        {selectedBoard&&<Link className="glass-btn" href={"/chat?room="+selectedBoard.id}><Hash size={15}/><span className={s.boardName}>{selectedBoard.title}</span></Link>}
      </div>
    </FragranceHero>
    {p?.brief&&<details className={"glass-card "+s.brief} open><summary>Project brief</summary><p>{p.brief}</p></details>}
    <div className={s.row}>
      <Tabs choices={(p?inside:overview).filter(k=>w.studio||!["Studio","Approvals"].includes(k))} tab={tab} set={switchTab}/>
      <div className={s.tools}>
        <Link className="glass-btn" href="/task-list"><ClipboardList size={15}/>Task List</Link>
        <button className="glass-btn glass-btn-icon" aria-label="Refresh projects" disabled={busy} onClick={()=>void refresh()}><RefreshCw size={15}/></button>
      </div>
    </div>
    {alert}
    {!p&&(tab==="Projects"||tab==="Board")&&<>
      <div className={s.row}>
        <label className={s.search+" glass-input"}><Search size={16}/><input aria-label="Search projects" value={query} placeholder="Search projects, owners or brands" type="search" onChange={e=>search(e.target.value)}/></label>
        <select aria-label="Project status" className="glass-input px-3" value={filter} onChange={e=>select(e.target.value)}>
          <option value="current">Open projects</option><option value="all">All projects</option>
          {Object.entries(phases).map(([k,v])=><option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      {visible.length===0?<section className={"glass-card "+s.empty}>
        <h2>{w.projects.length?"No matching projects":"Start your first project"}</h2>
        <p>{w.projects.length?"Try another status or search.":"Start from scratch or choose a launch, campaign or trade show template."}</p>
        {w.projects.length?<button className="glass-btn" onClick={()=>{search("");select("all");}}>Show all projects</button>:
          <div className={s.tools}><button className="glass-btn" onClick={()=>edit({kind:"create"})}>Choose a template <ChevronRight size={15}/></button>
            <Link className="glass-btn" href="/chat?dm=sage"><Sparkles size={15}/> Plan in Chat</Link></div>}
      </section>:tab==="Projects"?<div className={s.grid}>{visible.map(v=><ProjectCard key={v.id} p={v} w={w}/>)}</div>:
      <div className={s.lanes}>{Object.entries(phases).filter(([k])=>visible.some(v=>v.status===k)).map(([k,v])=>
        <section key={k}><h2>{v}</h2>{visible.filter(a=>a.status===k).map(a=><ProjectCard key={a.id} p={a} w={w}/>)}</section>)}</div>}
    </>}
    {!p&&tab==="My work"&&<section className={"glass-card "+s.panel}>
      <div className={s.row}><h2>My open tasks</h2><Link className="glass-btn" href={"/task-list?owner="+encodeURIComponent(w.me)}>Manage in Task List <ArrowUpRight size={15}/></Link></div>
      {mine.length?mine.map(task):<p>No open tasks assigned to you.</p>}</section>}
    {!p&&tab==="Calendar"&&<Calendar projects={current} tasks={tasks}/>}
    {tab==="Timeline"&&<Timeline projects={p?[p]:current} tasks={p?ownTasks.filter(t=>!t.completed):tasks}/>}
    {!p&&tab==="Approvals"&&w.studio&&<section className={"glass-card "+s.panel}><h2>Studio review queue</h2>
      <p className={s.muted}>Open the current version in Studio to review or request changes.</p>
      {pending.length?pending.map(d=><DesignRow key={d.id+d.project_id} d={d} project={w.projects.find(a=>a.id===d.project_id)}/>):<p>No linked designs awaiting review.</p>}
    </section>}
    {p&&["Tasks","Board"].includes(tab)&&<>
      <div className={s.row}><h2>Project tasks</h2><button className="glass-btn" onClick={()=>edit({kind:"link_task"})}><Link2 size={15}/> Link existing task</button></div>
      {tab==="Board"?<div className={s.lanes}>{Object.entries(states).map(([k,v])=>
        <section key={k}><h2>{v} · {ownTasks.filter(t=>t.status===k).length}</h2>
          {ownTasks.filter(t=>t.status===k).map(t=><div className={"glass-card "+s.boardItem} key={t.id}>{task(t)}</div>)}</section>)}</div>:
        <div className={"glass-card "+s.panel}>{ownTasks.length?ownTasks.map(task):<p>Add a task or link one from Task List.</p>}</div>}
      <div className={s.grid}>
        <button className={"glass-card "+s.jump} onClick={()=>edit({kind:"edit"})}><Hash size={18}/>{selectedBoard?"Change Chat board":"Connect a Chat board"}<ChevronRight size={16}/></button>
        {w.studio&&<button className={"glass-card "+s.jump} onClick={()=>switchTab("Studio")}><CheckCheck size={18}/>Studio · {designs.length} linked<ChevronRight size={16}/></button>}
        <button className={"glass-card "+s.jump} onClick={()=>switchTab("Activity")}>Team updates<ChevronRight size={16}/></button>
      </div>
    </>}
    {p&&tab==="Studio"&&w.studio&&<section className={"glass-card "+s.panel}>
      <div className={s.row}><h2>Studio designs</h2><div className={s.tools}>
        <button className="glass-btn" onClick={()=>edit({kind:"link_design"})}><Link2 size={15}/>Link design</button>
        <button className="glass-btn glass-btn-primary" onClick={()=>ask(p,true)}><Sparkles size={15}/>Create with Sage</button>
      </div></div>
      {designs.length?designs.map(d=><DesignRow key={d.id} d={d} unlink={()=>edit({kind:"unlink_design",design:d.id})}/>):<p>Link a saved design or ask Sage to create an editable draft.</p>}
      <Link className={s.back} href="/studio">Open Studio <ArrowUpRight size={15}/></Link>
    </section>}
    {p&&tab==="Activity"&&<section className={"glass-card "+s.panel}>
      <div className={s.row}><h2>Project activity</h2><button className="glass-btn" onClick={()=>edit({kind:"note"})}><Plus size={15}/> Add update</button></div>
      {w.events.map(e=><div className={s.log} key={e.id}><small>{e.sage?"Sage for ":""}{e.actor} · {new Date(e.at).toLocaleString()}</small><p>{e.event}</p></div>)}
    </section>}
    {mode&&<ProjectForm mode={mode} board={board} p={p} w={w} close={()=>edit()} submit={input=>void save(input)} busy={busy} error={formError}/>}
  </div>;
}
