import {messageId,uuid,type Person,type Room} from "./chat";
import type {ChatFile,Scope} from "./chatFiles";

export const views={search:"Search",mentions:"Mentions",threads:"Threads",pins:"Pins",saved:"Saved",files:"Files"};
export type View=keyof typeof views;
export type Marked={pinned?:boolean;saved?:boolean};
export type Hit=Marked & {key:string; room:string|null; ticket:string|null; actor:string|null;author:string;
  body:string;created_at:string;files:(ChatFile|{name:string;customer:true})[];thread:boolean};
export type Destination={type:"room";id:string;focus?:number}|{type:"ticket";id:string;focus?:string};

export function destination(s:URLSearchParams):Destination|null {
  const room=s.get("room"),ticket=s.get("ticket"),id=s.get("message");
  if(uuid(room) && !ticket && id===null)return {type:"room",id:room};
  if(uuid(room) && !ticket && messageId(Number(id)))return {type:"room",id:room,focus:Number(id)};
  if(uuid(ticket) && !room && uuid(id))return {type:"ticket",id:ticket,focus:id};
  return null;
}
export const permalink=(scope:Scope,id:string|number)=>"/chat?"+(scope.room?"room="+scope.room:"ticket="+scope.ticket)+"&message="+id;

export function mentionAt(text:string,cursor:number) {
  const m=text.slice(0,cursor).match(/(?:^|[\s(])@([\p{L}\d_'-]*)$/u);
  return m?{start:cursor-m[1].length-1,end:cursor,word:m[1].toLowerCase()}:null;
}
export function mentionChoices(people:Person[],room:Room|undefined,query:string) {
  return people.filter(p=>(!room || room.kind==="board" || room.members.includes(p.id)) &&
    p.name.toLowerCase().startsWith(query.toLowerCase()) && /^[\p{L}\d_'-]+$/u.test(p.name));
}
