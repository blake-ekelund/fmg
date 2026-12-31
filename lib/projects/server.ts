import { supabaseServer as db } from "@/lib/supabaseServer";
import { canOpenPath } from "@/components/navConfig";
import type { UserRole } from "@/components/UserContext";
import { uuid } from "@/lib/chat";
import { ProjectError,validateChange,type Workspace,type Task,type Design,type Project,type Board } from "./model";

export type Actor={userId:string;role:UserRole};
function access(ctx:Actor){
  if(!uuid(ctx.userId)||!canOpenPath(ctx.role,"/projects")||!canOpenPath(ctx.role,"/task-list"))
    throw new ProjectError("Staff access required.",403);
  return canOpenPath(ctx.role,"/studio");
}
type Rows<T>={data:T[]|null;error:unknown};
function rows<T>(res:Rows<T>){
  if(res.error||!res.data)throw new ProjectError("Could not load Projects. Please retry.",503);
  return res.data;
}
async function team(){
  const res=await db.from("profiles").select("id,first_name,access").not("access","is",null);
  const people=rows(res).filter(p=>canOpenPath(p.access as UserRole,"/projects")&&p.first_name?.trim());
  return {owners:people.map(p=>String(p.first_name).trim()).sort(),names:new Map(people.map(p=>[String(p.id),String(p.first_name).trim()]))};
}
export async function projectOptions(ctx:Actor,kind:string,target:string){
  const studio=access(ctx);
  if(!uuid(target)||!["board","design","task","project"].includes(kind))throw new ProjectError("Select a record.");
  if(kind==="design"&&!studio)throw new ProjectError("Studio access required.",403);
  const projects=rows(await db.from("fmg_projects").select("id,name,revision,board_id,status").order("updated_at",{ascending:false}));
  if(kind==="project")return projects.filter(p=>p.id===target&&p.status!=="archived").map(p=>({...p,linked:false}));
  const ids=kind==="board"?projects.filter(p=>p.board_id===target).map(p=>p.id):
    rows(await db.from(kind==="design"?"fmg_project_designs":"fmg_project_tasks").select("project_id").eq(kind+"_id",target)).map(r=>r.project_id);
  return projects.filter(p=>ids.includes(p.id)||p.status!=="archived").map(p=>({...p,linked:ids.includes(p.id)}));
}
export async function workspace(ctx:Actor,id?:string):Promise<Workspace>{
  const studio=access(ctx);
  if(id&&!uuid(id))throw new ProjectError("Invalid project.");
  const [projects,tasks,links,people,boards,designLinks,designCards,events]=await Promise.all([
    db.from("fmg_projects").select("*").order("updated_at",{ascending:false}),
    db.from("tasks").select("id,name,owner,status,completed,due_date,priority,recurring_task_id").order("completed").order("due_date",{nullsFirst:false}).order("id"),
    db.from("fmg_project_tasks").select("*"),
    team(),
    db.from("fmg_chat_rooms").select("id,title").eq("kind","board").order("title"),
    studio?db.from("fmg_project_designs").select("*"):null,
    studio?db.from("fmg_studio_cards").select("id,name,revision,at,kind,brand,stage").order("at",{ascending:false}):null,
    id?db.from("fmg_project_events").select("id,actor,event,sage,at").eq("project_id",id).order("id",{ascending:false}).limit(100):null,
  ]);
  const list=rows(projects) as Project[];
  if(id&&!list.some(p=>p.id===id))throw new ProjectError("Project not found.",404);
  const mapping=new Map(rows(links).map(l=>[l.task_id,l]));
  const linked=designLinks?rows(designLinks):[];
  const designs:Design[]=[];
  for(const d of designCards?rows(designCards):[]){
    const ids=linked.filter(l=>l.design_id===d.id).map(l=>l.project_id);
    for(const pid of ids)designs.push({...d,project_id:pid});
    if(!ids.length&&!["archived","trash"].includes(d.stage))designs.push({...d,project_id:""});
  }
  return {projects:list,boards:rows(boards) as Board[],owners:people.owners,me:people.names.get(ctx.userId)??"",studio,designs,
    tasks:rows(tasks).map(t=>({...t,status:t.completed?"done":t.status==="in_progress"?"in_progress":"todo",
      project_id:mapping.get(t.id)?.project_id??null,blocked_by:mapping.get(t.id)?.blocked_by??null})) as Task[],
    events:events?rows(events).map(e=>({...e,actor:people.names.get(e.actor)??"Team member"})):[]};
}
export async function change(ctx:Actor,input:Record<string,unknown>,sage=false){
  const studio=access(ctx);
  const data=validateChange(input,(await team()).owners,studio);
  const result=await db.rpc("fmg_project_change",{p_data:data,p_actor:ctx.userId,p_sage:sage});
  if(result.error||!uuid(result.data)){
    const msg=result.error?.message??"";
    if(result.error?.code==="23505")throw new ProjectError("This task already belongs to a project. Unlink it there before moving it.",409);
    if(msg==="Project changed")throw new ProjectError("This project changed. Refresh it before editing.",409);
    if(msg==="Circular dependency")throw new ProjectError("That would make a task wait on itself.");
    if(/^(Project|Task|Board|Design) unavailable$/.test(msg))throw new ProjectError(msg+". Refresh and choose again.",409);
    throw new ProjectError("Could not confirm the update. Check Projects before retrying.",503);
  }
  return {id:result.data};
}
