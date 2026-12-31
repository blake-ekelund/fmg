import { uuid } from "@/lib/chat";
import { dateString } from "@/lib/chatActions";

export const phases = {planned:"Planned", active:"Active", paused:"On hold", done:"Complete", archived:"Archived"};
export const teams = {FMG:"FMG",NI:"Natural Inspirations",Sassy:"Sassy+Co"};
export const states = {todo:"To do",in_progress:"In progress",done:"Done"};
export type Phase = keyof typeof phases;
export type Brand = keyof typeof teams;
export type State = keyof typeof states;
export type Project = {
  id:string; name:string; brief:string; brand:Brand; owner:string|null; status:Phase;
  due_date:string|null; board_id:string|null; revision:number; created_at:string; updated_at:string;
};
export type Task = {
  id:string; name:string; owner:string|null; status:State; completed:boolean; due_date:string|null;
  priority:string; recurring_task_id:string|null; project_id:string|null; blocked_by:string|null;
};
export type Design = {id:string; name:string; stage:string; kind:string; brand:string;
  revision:number; at:string; project_id:string};
export type Board = {id:string;title:string};
export type Log = {id:number;event:string;actor:string;sage:boolean;at:string};
export type Workspace = {projects:Project[];tasks:Task[];designs:Design[];boards:Board[];
  owners:string[]; events:Log[]; studio:boolean; me:string};
export const templates = {
  "Product launch":["Confirm product details and pricing","Prepare product photos","Write and review product copy","Check marketplace listings","Prepare launch email and social posts","Review before launch"],
  "Marketing campaign":["Agree on the audience and offer","Select products and photography","Draft the email in Studio","Prepare social posts","Review creative and timing","Check campaign results"],
  "Trade show":["Confirm booth and deadlines","Choose samples and inventory","Update the catalog and price list","Invite wholesale accounts","Confirm shipping and setup","Follow up with buyers"],
};
export function progress(tasks: Task[]) {
  const done=tasks.filter(t=>t.completed).length;
  return {done,total:tasks.length,percent:tasks.length ? Math.round(done*100/tasks.length) : 0};
}
export const waiting = (t:Task,tasks:Task[]) => !t.completed && !!t.blocked_by && tasks.some(b=>b.id===t.blocked_by&&!b.completed);
export const openProject = (p:Project) => p.status!=="done" && p.status!=="archived";
export const projectHref = (id:string) => "/projects/"+id;
export const actionNames = ["create","edit","note","link_task","unlink_task","task_status","dependency","add_tasks","link_design","unlink_design"] as const;
export class ProjectError extends Error {
  constructor(message:string,readonly status=400){super(message)}
}

function text(value:unknown,max:number,label:string,optional=false) {
  if(typeof value!=="string" || (!optional&&!value.trim()) || value.trim().length>max)
    throw new ProjectError("Check "+label+" (up to "+max+" characters).");
  return value.trim();
}
function identifier(value:unknown,optional=false){
  if(optional&&(value===""||value===null))return null;
  if(!uuid(value))throw new ProjectError("Select a valid record.");
  return value;
}
function choice(value:unknown,options:readonly string[]){
  if(typeof value!=="string"||!options.includes(value))throw new ProjectError("Choose one of "+options.join(", ")+".");
  return value;
}
function due(value:unknown){
  if(value===null||value==="")return null;
  if(!dateString(value))throw new ProjectError("Use a valid due date (YYYY-MM-DD).");
  return value;
}

// Only write fields for the requested operation. Never trust an actor, role,
// completion flag or Sage attribution from the client or the model.
export function validateChange(input:Record<string,unknown>,owners:string[],studio:boolean) {
  const action=choice(input.action,actionNames);
  const data:Record<string,unknown>={action};
  const owner=(v:unknown)=>{
    if(v===""||v===null)return null;
    const name=text(v,100,"owner");
    const match=owners.filter(p=>p.toLowerCase()===name.toLowerCase());
    if(match.length!==1)throw new ProjectError("Choose a current teammate. Available owners include "+owners.join(", ")+".");
    return match[0];
  };
  if(action!=="create")data.project_id=identifier(input.project_id);
  if(action==="edit"||action==="create"){
    if(action==="create"||input.name!==undefined)data.name=text(input.name,120,"project name");
    if(input.brief!==undefined)data.brief=text(input.brief,3000,"brief",true);
    if(input.brand!==undefined)data.brand=choice(input.brand,Object.keys(teams));
    if(input.status!==undefined)data.status=choice(input.status,Object.keys(phases));
    if(input.due_date!==undefined)data.due_date=due(input.due_date);
    if(input.owner!==undefined)data.owner=owner(input.owner);
    if(input.board_id!==undefined)data.board_id=identifier(input.board_id,true);
    if(action==="edit"){
      if(!Number.isSafeInteger(input.revision)||Number(input.revision)<1)throw new ProjectError("Read the current project before editing.");
      if(Object.keys(data).length===2)throw new ProjectError("Choose what to change.");
      data.revision=input.revision;
    }
  }
  if(action==="add_tasks"||(action==="create"&&input.tasks!==undefined)){
    if(!Array.isArray(input.tasks)||input.tasks.length<1||input.tasks.length>25)throw new ProjectError("Provide 1 to 25 tasks.");
    data.tasks=input.tasks.map(t=>{
      if(!t||typeof t!=="object")throw new ProjectError("Check each task.");
      return {name:text(t.name,180,"task name"),description:text(t.description??"",5000,"task description",true)||null,
        priority:choice(t.priority??"Medium",["Low","Medium","High"]),owner:owner(t.owner??null),due_date:due(t.due_date??null)};
    });
  }
  if(action==="note")data.note=text(input.note,1600,"update");
  if(["link_task","unlink_task","dependency","task_status"].includes(action))data.task_id=identifier(input.task_id);
  if(action==="dependency")data.blocked_by=identifier(input.blocked_by,true);
  if(action==="task_status")data.task_status=choice(input.task_status,Object.keys(states));
  if(action==="link_design"||action==="unlink_design"){
    if(!studio)throw new ProjectError("Studio access required.",403);
    data.design_id=identifier(input.design_id);
  }
  return data;
}
