"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, CalendarDays, ChevronLeft, ChevronRight, GitBranch, Unlink } from "lucide-react";
import { centralToday } from "@/lib/chatActions";
import { projectHref,states,teams,phases,progress,waiting,type Task,type Project,type Workspace,type Design } from "@/lib/projects/model";
import type { FormMode } from "./ProjectForm";
import s from "./projects.module.css";

export const dateLabel=(d:string|null)=>d?new Date(d+"T12:00:00").toLocaleDateString("en-US",{month:"short",day:"numeric",...(d.slice(0,4)!==centralToday().slice(0,4)?{year:"numeric"}:{})}):"No due date";
const dueText=(d:string|null,done:boolean)=><span className={!done&&d&&d<centralToday()?s.late:undefined}>{dateLabel(d)}</span>;
export function Meter({tasks}:{tasks:Task[]}){
  const {done,total,percent}=progress(tasks);
  return <div className={s.meter}><div className={s.row}><span>{total?done+" of "+total+" tasks complete":"No tasks yet"}</span>{total>0&&<b>{percent}%</b>}</div>
    <div><i style={{width:percent+"%"}}/></div></div>;
}
export function ProjectCard({p,w}:{p:Project;w:Workspace}){
  const tasks=w.tasks.filter(t=>t.project_id===p.id);
  const pending=w.designs.filter(d=>d.project_id===p.id&&d.stage==="review").length;
  const blocked=tasks.filter(t=>waiting(t,tasks)).length;
  return <Link href={projectHref(p.id)} className={"glass-card "+s.card}>
    <div className={s.row}><span className={s.eyebrow}>{teams[p.brand]}</span><ArrowUpRight size={17}/></div>
    <h3>{p.name}</h3>
    <div className={s.meta}><span className={s.pill}>{phases[p.status]}</span>{p.owner??"Unassigned"}<span>·</span>{dueText(p.due_date,["done","archived"].includes(p.status))}</div>
    {!!(blocked||pending)&&<div className={s.meta}>{blocked>0&&<span>{blocked} blocked</span>}{pending>0&&<span>{pending} in review</span>}</div>}
    <Meter tasks={tasks}/>
  </Link>;
}
export function DesignRow({d,unlink,project}:{d:Design;unlink?:()=>void;project?:Project}){
  return <div className={s.item}>
    <Link className={s.grow} href={"/studio/"+d.id}><strong>{d.name} <ArrowUpRight size={14}/></strong><small>
      {project&&project.name+" · "}{d.brand} · {d.kind} · v{d.revision}</small></Link>
    <span className={s.pill}>{({review:"In review",changes:"Changes requested",approved:"Approved",draft:"Draft",trash:"Trash",archived:"Archived"} as Record<string,string>)[d.stage]}</span>
    {unlink&&<button className="glass-btn glass-btn-icon" onClick={unlink} aria-label={"Unlink "+d.name}><Unlink size={15}/></button>}
  </div>;
}
export function TaskRow({t,w,edit,change,busy}:{t:Task;w:Workspace;edit?:(m:FormMode)=>void;change?:(v:string)=>void;busy?:boolean}){
  const blocker=w.tasks.find(a=>a.id===t.blocked_by);
  const project=w.projects.find(p=>p.id===t.project_id);
  return <div className={s.item}>
    <div className={s.grow}>
      <Link href={"/task-list/"+t.id} className={t.completed?s.done:undefined}><strong>{t.name}</strong></Link>
      <small>{t.owner??"Unassigned"} · {dueText(t.due_date,t.completed)}{t.priority==="High"?" · High priority":""}{t.recurring_task_id?" · Recurring":""}
        {!edit&&project&&<> · <Link href={projectHref(project.id)}>{project.name} ↗</Link></>}</small>
      {waiting(t,w.tasks)&&<small className={s.late}>Waiting for {blocker?.name}</small>}
    </div>
    {edit&&change?<div className={s.tools}>
      <select className="glass-input" disabled={busy} aria-label={"Status of "+t.name} value={t.status} onChange={e=>change(e.target.value)}>
        {Object.entries(states).map(([k,v])=><option value={k} key={k}>{v}</option>)}
      </select>
      <button aria-label={"Dependency for "+t.name} title={blocker?.name??"Set dependency"} className="glass-btn glass-btn-icon" data-active={!!blocker} onClick={()=>edit({kind:"dependency",task:t})}><GitBranch size={15}/></button>
      <button aria-label={"Unlink "+t.name} className="glass-btn glass-btn-icon" onClick={()=>edit({kind:"unlink_task",task:t})}><Unlink size={15}/></button>
    </div>:<span className={s.pill}>{states[t.status]}</span>}
  </div>;
}

export function Calendar({tasks,projects}:{tasks:Task[];projects:Project[]}){
  const today=centralToday();
  const [month,set]=useState(today.slice(0,7));
  const dayOne=new Date(month+"-01T12:00:00");
  const days=new Date(dayOne.getFullYear(),dayOne.getMonth()+1,0).getDate();
  function step(by:number){
    const next=new Date(dayOne.getFullYear(),dayOne.getMonth()+by,1);
    set(next.getFullYear()+"-"+String(next.getMonth()+1).padStart(2,"0"));
  }
  const events=[...projects.map(p=>({date:p.due_date,href:projectHref(p.id),name:p.name,project:true})),
    ...tasks.map(t=>({date:t.due_date,href:"/task-list/"+t.id,name:t.name,project:false}))];
  return <section className={"glass-card "+s.panel}>
    <div className={s.row}><h2>{dayOne.toLocaleString("en-US",{month:"long",year:"numeric"})}</h2>
      <div className={s.tools}><button className="glass-btn glass-btn-icon" aria-label="Previous month" onClick={()=>step(-1)}><ChevronLeft size={16}/></button>
      <button className="glass-btn" onClick={()=>set(today.slice(0,7))}>Today</button>
      <button className="glass-btn glass-btn-icon" aria-label="Next month" onClick={()=>step(1)}><ChevronRight size={16}/></button></div>
    </div>
    <div className={s.scroll}><div className={s.calendar}>
      {["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map(k=><b key={k}>{k}</b>)}
      {Array.from({length:days},(_,i)=>{
        const key=month+"-"+String(i+1).padStart(2,"0");
        return <div key={key} data-today={today===key} style={i===0?{gridColumnStart:dayOne.getDay()+1}:undefined}>
          <span>{i+1}</span>{events.filter(e=>e.date===key).map(e=><Link href={e.href} key={e.href} data-project={e.project}>{e.name}</Link>)}
        </div>;
      })}
    </div></div>
    <p className={s.muted}>Project deadlines and open tasks · {events.filter(e=>!e.date).length} without a due date</p>
  </section>;
}
export function Timeline({tasks,projects}:{tasks:Task[];projects:Project[]}){
  const entries=[...projects.map(p=>({date:p.due_date,name:p.name,href:projectHref(p.id),owner:p.owner,kind:"Project"})),
    ...tasks.map(t=>({date:t.due_date,name:t.name,href:"/task-list/"+t.id,owner:t.owner,kind:"Task"}))]
    .sort((a,b)=>(a.date??"z").localeCompare(b.date??"z"));
  return <div className={"glass-card "+s.panel}><h2>Upcoming deadlines</h2>
    {entries.length===0&&<p className={s.muted}>No upcoming work in this view.</p>}
    {entries.map((e,i)=><div className={s.item} key={e.href}>
      <div className={s.date}>{(!i||e.date!==entries[i-1].date)&&<><CalendarDays size={15}/>{dueText(e.date,false)}</>}</div>
      <Link className={s.grow} href={e.href}><strong>{e.name}</strong><small>{e.kind} · {e.owner??"Unassigned"}</small></Link><ArrowUpRight size={15}/>
    </div>)}
  </div>;
}
