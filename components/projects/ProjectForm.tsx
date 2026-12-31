"use client";
import { useState,type FormEvent } from "react";
import { ArrowRight } from "lucide-react";
import { phases,teams,templates,type Workspace,type Project,type Task } from "@/lib/projects/model";
import Dialog from "./Dialog";
import s from "./projects.module.css";

const labels={create:"New project",edit:"Edit project",add_tasks:"New task",link_task:"Link existing task",link_design:"Link Studio design",
  unlink_task:"Unlink task",unlink_design:"Unlink Studio design",dependency:"Task dependency",note:"Post an update"};
export type FormMode={kind:keyof typeof labels;task?:Task;design?:string};
type Props={mode:FormMode;w:Workspace;p?:Project;board?:string;busy:boolean;error:string;close:()=>void;submit:(input:object)=>void};
export default function ProjectForm({mode,w,p,board,busy,error,close,submit}:Props){
  const {kind,task,design}=mode;
  const creating=kind==="create",editing=kind==="edit";
  const [kit,setKit]=useState("");
  const [query,search]=useState("");
  const steps=templates[kit as keyof typeof templates]??[];
  const taskOptions=w.tasks.filter(t=>kind==="dependency"?t.project_id===p?.id&&t.id!==task?.id:!t.project_id);
  const matching=taskOptions.filter(t=>(t.name+" "+(t.owner??"")).toLowerCase().includes(query.trim().toLowerCase()));
  const designs=w.designs.filter((d,i,all)=>d.stage!=="trash"&&d.stage!=="archived"&&all.findIndex(a=>a.id===d.id)===i&&!all.some(a=>a.id===d.id&&a.project_id===p?.id));
  const owner=editing?p?.owner:creating?w.me:"";
  function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const fields=Object.fromEntries(new FormData(e.currentTarget));
    submit({action:kind,project_id:p?.id,task_id:task?.id,design_id:design,
      ...(kind==="add_tasks"?{tasks:[fields]}:fields),
      ...(creating&&steps.length?{tasks:steps.map(name=>({name:String(fields.name).trim().slice(0,85)+" · "+name}))}:{}),
      ...(editing?{revision:p?.revision}:{})});
  }
  return <Dialog title={labels[kind]} close={close} busy={busy}>
    <form onSubmit={save} className={s.form}>
      {(creating||editing||kind==="add_tasks")&&<>
        <label>{kind==="add_tasks"?"Task":"Project"} name
          <input className="glass-input" name="name" required maxLength={kind==="add_tasks"?180:120} defaultValue={editing?p?.name:""} placeholder={kind==="add_tasks"?"What needs to happen?":"Agave Pear launch"}/>
        </label>
        <label>{kind==="add_tasks"?"Description":"Brief"}
          <textarea name={kind==="add_tasks"?"description":"brief"} rows={3} maxLength={3000} defaultValue={editing?p?.brief:""} placeholder="What does the team need to know?"/>
        </label>
        <div className={s.fields}>
          <label>Owner<select className="glass-input" name="owner" defaultValue={owner??""}>
            <option value="">Unassigned</option>{w.owners.map(o=><option key={o}>{o}</option>)}
          </select></label>
          <label>Due date<input className="glass-input" type="date" name="due_date" defaultValue={editing?p?.due_date??"":""}/></label>
          {kind==="add_tasks"?<label>Priority<select className="glass-input" name="priority" defaultValue="Medium"><option>Low</option><option>Medium</option><option>High</option></select></label>:<>
            <label>Brand<select className="glass-input" name="brand" defaultValue={p?.brand??"FMG"}>
              {Object.entries(teams).map(([id,v])=><option key={id} value={id}>{v}</option>)}
            </select></label>
            <label>Status<select className="glass-input" name="status" defaultValue={p?.status??"active"}>
              {Object.entries(phases).map(([id,v])=><option key={id} value={id}>{v}</option>)}
            </select></label></>}
        </div>
        {kind!=="add_tasks"&&<label>Chat board<select className="glass-input" name="board_id" defaultValue={p?.board_id??board??""}>
          <option value="">No board</option>{w.boards.map(b=><option key={b.id} value={b.id}># {b.title}</option>)}
        </select></label>}
        {creating&&<>
          <label>Start with<select className="glass-input" value={kit} onChange={e=>setKit(e.target.value)}>
            <option value="">Blank project</option>{Object.keys(templates).map(k=><option key={k}>{k}</option>)}
          </select></label>
          {steps.length>0&&<div className={s.sample}><strong>Creates {steps.length} unassigned tasks in Task List</strong>
            <ol>{steps.map(step=><li key={step}>{step}</li>)}</ol></div>}
        </>}
        <p className={s.muted}>{kind==="add_tasks"?"This adds a shared Task List item. Normal assignment notifications apply.":"All FMG staff with Task List access can see this project. Studio keeps its own permissions."}</p>
      </>}
      {kind==="note"&&<label>Team update<textarea name="note" rows={4} maxLength={1600} required placeholder="What changed?"/></label>}
      {kind==="link_task"&&<>
        <input aria-label="Search existing tasks" type="search" placeholder="Search tasks or owners" value={query} onChange={e=>search(e.target.value)} className="glass-input"/>
        <label>Available tasks<select className="glass-input" name="task_id" required defaultValue="">
          <option value="">Choose an unlinked task</option>
          {matching.map(t=><option key={t.id} value={t.id}>{t.name} · {t.owner??"Unassigned"}{t.completed?" · Done":""}</option>)}
        </select></label>
        <p className={s.muted}>{matching.length} available. A task can belong to one project. Recurring tasks link one occurrence at a time.</p>
      </>}
      {kind==="dependency"&&<label>Wait for<select className="glass-input" name="blocked_by" defaultValue={task?.blocked_by??""}>
        <option value="">No dependency</option>{taskOptions.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
      </select><small>Flags “{task?.name}” until the selected task is done.</small></label>}
      {kind==="link_design"&&<label>Saved Studio designs<select className="glass-input" name="design_id" required defaultValue="">
        <option value="">{designs.length?"Choose a design":"No other active designs"}</option>
        {designs.map(d=><option key={d.id} value={d.id}>{d.name} · {d.brand} · {d.kind}</option>)}
      </select></label>}
      {(kind==="unlink_design"||kind==="unlink_task")&&<p>Remove the link to “{task?.name??w.designs.find(d=>d.id===design)?.name}”? The original will stay in {task?"Task List":"Studio"}.</p>}
      {error&&<p role="alert" className={s.error}>{error}</p>}
      <div className={s.actions}><button type="button" disabled={busy} className="glass-btn" onClick={close}>Cancel</button>
      <button className="glass-btn glass-btn-primary" disabled={busy}>{busy?"Saving…":creating?"Create project":kind==="add_tasks"?"Create task":editing||kind==="dependency"?"Save changes":labels[kind]}<ArrowRight size={15}/></button></div>
    </form>
  </Dialog>;
}
