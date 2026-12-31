import {messageId,uuid} from "./chat";
import {dateString} from "./chatActions";
import {ProjectError,type Brand} from "./projects/model";

export type Source = {kind:"room"|"ticket"|"sage";id:string;thread?:number};
export type Line = {key:string;who:string;when:string;text:string};
export type Suggestion = {name:string;owner:string;due_date:string;priority:"High"|"Medium"|"Low";source:number};
export const formats={social:"Social post",email:"Email",image:"Image brief",blog:"Blog post",website:"Website"};
export type Creative = {name:string;kind:keyof typeof formats;brand:Brand;audience:"d2c"|"wholesale"|"both";
  brief:string;headline:string;copy:string};
export type Recap = {summary:string;decisions:string[];questions:string[];tasks:Suggestion[];
  title:string;brand:Brand;creative:Creative};
export type Plan = {
  tasks:Suggestion[];project:string;revision?:number;title:string;brand:Brand;note:string;
  design:string;creative?:Creative;
};
export type Receipt = {project:string|null;tasks:string[];design:string|null};
export type CatchUp = Recap & {
  stamp:string;board:boolean;count:number;limited:boolean;owners:string[];studio:boolean;
  projects:{id:string;name:string;revision:number;linked:boolean;open:number;review:number}[];
  designs:{id:string;name:string;brand:string;stage:string;projects:string[]}[];
  evidence:{source:number;who:string;excerpt:string;href?:string}[];
  tracked:{id:string;name:string;project:string|null}[];
};

export function readSource(value:unknown):Source {
  const v=value as Source;
  if(!v || !uuid(v.id) || !["room","ticket","sage"].includes(v.kind) ||
    (v.thread!==undefined && (v.kind!=="room" || !messageId(v.thread))))
    throw new ProjectError("Choose one conversation.");
  return {kind:v.kind,id:v.id,...(v.thread!==undefined && {thread:v.thread})};
}

export function recentLines(lines:Line[],more=false){
  let length=0,limited=more;
  const selected:Line[]=[];
  for(const line of lines.slice().reverse()){
    if(!line.text.trim())continue;
    if(selected.length>=80 || length>=30000){limited=true;break;}
    const text=line.text.trim().slice(0,Math.min(2200,30000-length));
    if(text.length<line.text.trim().length)limited=true;
    selected.push({...line,text});
    length+=text.length;
  }
  if(!selected.length)throw new ProjectError("There are no text messages to summarize yet.");
  return {lines:selected.reverse(),limited};
}

const str=(v:unknown,n:number)=>typeof v==="string"?v.replaceAll("\0","").trim().slice(0,n):"";
const list=(v:unknown)=>Array.isArray(v)?v.slice(0,8).map(s=>str(s,350)).filter(Boolean):[];
const validBrand=(v:unknown):Brand=>v==="Sassy"||v==="NI"?v:"FMG";
export const titleKey=(text:string)=>text.toLowerCase().trim().replace(/\s+/g," ");
export function parseRecap(raw:unknown,lines:Line[],owners:string[]):Recap{
  if(!raw || typeof raw!=="object")throw new Error("No recap");
  const r=raw as Record<string,unknown>;
  const summary=str(r.summary,1500);
  if(!summary || !Array.isArray(r.tasks))throw new Error("Incomplete recap");
  const tasks:Suggestion[]=[];
  for(const t of r.tasks){
    const name=str(t?.name,180);
    if(!name || !Number.isSafeInteger(t.source) || !lines[t.source-1] || tasks.some(x=>titleKey(x.name)===titleKey(name)))continue;
    const matches=owners.filter(o=>o.toLowerCase()===str(t.owner,100).toLowerCase());
    const source=lines[t.source-1];
    const owner=matches.length===1 && (source.who===matches[0] ||
      source.text.toLowerCase().split(/[^\p{L}'-]+/u).includes(matches[0].toLowerCase()))?matches[0]:"";
    tasks.push({name,owner,priority:t.priority==="High"||t.priority==="Low"?t.priority:"Medium",
      due_date:dateString(t.due_date)?t.due_date:"",source:t.source});
    if(tasks.length===12)break;
  }
  const c=(r.creative??{}) as Record<string,unknown>;
  const brand=validBrand(r.brand);
  return {summary,decisions:list(r.decisions),questions:list(r.questions),tasks,title:str(r.title,120),brand,
    creative:{name:str(c.name,120),brand:validBrand(c.brand??brand),
      kind:typeof c.kind==="string" && Object.hasOwn(formats,c.kind)?c.kind as Creative["kind"]:"social",
      audience:c.audience==="wholesale"||c.audience==="both"?c.audience:"d2c",
      brief:str(c.brief,2400),headline:str(c.headline,200),copy:str(c.copy,1800)}};
}
