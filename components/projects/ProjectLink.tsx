"use client";
import { useState } from "react";
import { FolderKanban,ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useUser } from "@/components/UserContext";
import { projectHref } from "@/lib/projects/model";
import { projectsApi,problem } from "./api";
import Dialog from "./Dialog";
import s from "./projects.module.css";

type Option={id:string;name:string;revision:number;board_id:string|null;linked:boolean};
export default function ProjectLink({kind,target,compact}:{kind:"board"|"task"|"design";target:string;compact?:boolean}){
  const {viewingAs}=useUser();
  const [open,show]=useState(false);
  const [items,set]=useState<Option[]>([]);
  const [busy,setBusy]=useState(false);
  const [error,fail]=useState("");
  if(viewingAs)return null;
  async function load(option?:Option){
    setBusy(true);fail("");show(true);
    try{
      if(option){
        const id=option.id;
        await projectsApi("",kind==="board"
          ?{action:"edit",project_id:id,revision:option.revision,board_id:option.linked?null:target}
          :{action:(option.linked?"unlink_":"link_")+kind,project_id:id,[kind+"_id"]:target});
      }
      set(await projectsApi<Option[]>("?kind="+kind+"&target="+target));
    }catch(e){fail(problem(e));}finally{setBusy(false);}
  }
  const assigned=items.some(i=>i.linked);
  return <>
    <button type="button" className={"glass-btn shrink-0"+(compact?" glass-btn-icon":"")} title="Projects" aria-label="Projects" onClick={()=>{set([]);void load();}}>
      <FolderKanban size={16}/>{!compact&&"Projects"}
    </button>
    {open&&<Dialog title="Projects" close={()=>show(false)} busy={busy}>
      <p className={s.muted}>Link this {kind} to shared work. Unlinking keeps the original {kind}.{kind==="board"?" Only team boards can be linked.":""}</p>
      {error&&<p role="alert" className={s.error}>{error}</p>}
      {busy&&<p role="status">Updating…</p>}
      {!busy&&!items.length&&!error&&<p>No projects yet.</p>}
      {items.map(p=><div key={p.id} className={s.linkRow}>
        <Link href={projectHref(p.id)} target="_blank" rel="noopener">{p.name} <ArrowUpRight size={14}/></Link>
        <button type="button" className={"glass-btn"+(p.linked?"":" glass-btn-primary")}
          disabled={busy||(!p.linked&&(kind==="task"&&assigned||kind==="board"&&!!p.board_id))}
          onClick={()=>void load(p)}>{p.linked?"Unlink":kind==="board"&&p.board_id?"Has a board":"Link"}</button>
      </div>)}
      <Link className="glass-btn" href={"/projects?new=1"+(kind==="board"?"&board="+target:"")} target="_blank" rel="noopener">New project ↗</Link>
    </Dialog>}
  </>;
}
