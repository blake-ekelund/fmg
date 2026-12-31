import { directPeer, nameOf, personalRoom, statusOf, ticketName, type Inbox, type Person, type Room, type Ticket } from "./chat";

export type ChatFilter = "all" | "unread" | "mentions" | "favorites";
export type RailItem = {
  key:string; title:string; search:string; unread:number; mentions:number;
  room?: Room; person?: Person; ticket?: Ticket;
  section:"support" | "board" | "group" | "direct";
};

export const favoriteKey = (person:string) => "fmg:chat:favorites:v1:"+person;
export function readFavorites(raw:string|null) {
  try {
    const data:unknown=JSON.parse(raw || "[]");
    if(Array.isArray(data))return new Set(data.filter((key):key is string=>typeof key==="string"));
  }catch{ /* broken or unavailable local storage */ }
  return new Set<string>();
}

// The authorized inbox is the only source of conversations. Local preferences
// store opaque keys and never resurrect a closed ticket or a removed group.
export function railItems(inbox:Inbox,tickets:Ticket[]):RailItem[] {
  const items:RailItem[]=[];
  const dms=new Map<string,Room>();
  for(const r of inbox.rooms) {
    if(r.kind==="direct"){
      if(!personalRoom(r,inbox.me))dms.set(directPeer(r,inbox.me),r);
      continue;
    }
    const people=r.kind==="group"?r.members.map(id=>nameOf(inbox,id)).join(" "):"";
    items.push({section:r.kind,key:"room:"+r.id,title:r.title,room:r,
      search:[r.title,r.description,people].join(" "),unread:r.unread,mentions:r.mentions||0});
  }
  items.push({section:"direct",key:"sage",title:"Sage",search:"Sage",unread:0,mentions:0});
  for(const person of inbox.people){
    if(person.id===inbox.me)continue;
    const room=dms.get(person.id);
    items.push({section:"direct",key:"dm:"+person.id,title:person.name,search:person.name,room,person,
      unread:room?.unread||0,mentions:room?.mentions||0});
    dms.delete(person.id);
  }
  // Preserve access to DM history even when a teammate no longer appears online or in the directory.
  for(const [id,room] of dms) {
    const title=nameOf(inbox,id);
    items.push({section:"direct",key:"dm:"+id,title,room,search:title,unread:room.unread,mentions:room.mentions||0});
  }
  for(const t of tickets){
    const status=t.status==="needs_human"?"waiting":t.status==="human"?"in progress":"with AI";
    items.push({section:"support",key:"ticket:"+t.id,title:ticketName(t),ticket:t,
      search:[t.name,t.subject,t.store==="ni"?"NI Natural Inspirations":"Sassy",status,
        t.assigned_to?nameOf(inbox,t.assigned_to):"unassigned"].join(" "),
      unread:0,mentions:0});
  }
  return items;
}

export function filterRail(items:RailItem[],filter:ChatFilter,query:string,favorites:Set<string>){
  const words=query.toLowerCase().trim().replace(/^[@#]/,"").split(/\s+/);
  return items.filter(item=>{
    if(filter==="unread" && !item.unread)return false;
    if(filter==="mentions" && !item.mentions)return false;
    if(filter==="favorites" && !favorites.has(item.key))return false;
    const haystack=item.search.toLowerCase();
    return words.every(word=>haystack.includes(word));
  }).sort((a,b)=>{
    if(a.section!==b.section)return a.section.localeCompare(b.section);
    if(a.ticket && b.ticket){
      const waiting=(t:Ticket)=>Number(t.status==="needs_human" || t.agent_unread);
      return waiting(b.ticket)-waiting(a.ticket);
    }
    if(a.key==="sage" || b.key==="sage")return Number(b.key==="sage")-Number(a.key==="sage");
    return Number(!!b.unread)-Number(!!a.unread) ||
      Number(statusOf(b.person)==="Online")-Number(statusOf(a.person)==="Online");
  });
}
