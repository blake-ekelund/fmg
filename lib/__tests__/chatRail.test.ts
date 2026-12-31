import {describe,it,expect} from "vitest";
import {favoriteKey,filterRail,railItems,readFavorites,type ChatFilter} from "@/lib/chatRail";
import type {Inbox,Room,Ticket} from "@/lib/chat";

const board:Room={id:"board",kind:"board",members:[],title:"Design",description:"Campaigns",unread:2,mentions:1,last:8};
const inbox:Inbox={
  me:"a",signal:"test",
  people:[{id:"a",name:"Alex",online:true},{id:"b",name:"Beth",online:false},{id:"c",name:"Casey",online:true}],
  rooms:[board,{...board,id:"group",kind:"group",members:["a","c"],title:"Launch",unread:0,mentions:0},
    {...board,id:"dm",kind:"direct",title:"",members:["a","b"],unread:1,mentions:0},
    {...board,id:"mine",kind:"direct",title:"",members:["a"],unread:0,mentions:0}],
};
const ticket:Ticket={id:"1",store:"ni",name:"Sample",subject:"Order question",status:"human",assigned_to:"b",agent_unread:false};
const tickets:Ticket[]=[ticket,{...ticket,id:"2",agent_unread:true},{...ticket,id:"3",assigned_to:null,status:"needs_human"}];
const all=railItems(inbox,tickets);
const keys=(filter:ChatFilter,query="",stars:string[]=[])=>filterRail(all,filter,query,new Set(stars)).map(i=>i.key);

describe("conversations",()=>{
  it("keeps tickets separate from personal team unread counts",()=>{
    expect(keys("unread").sort()).toEqual(["dm:b","room:board"]);
    expect(keys("mentions")).toEqual(["room:board"]);
    expect(keys("unread","beth")).toEqual(["dm:b"]);
  });
  it("prioritizes waiting and unread support without losing other open tickets",()=>{
    expect(keys("all").filter(id=>id.startsWith("ticket:"))).toEqual(["ticket:2","ticket:3","ticket:1"]);
    expect(keys("all","NI beth order")).toEqual(["ticket:2","ticket:1"]);
    expect(keys("all","unassigned")).toEqual(["ticket:3"]);
  });
  it("matches group participants and board names without creating a DM",()=>{
    expect(keys("all","@Casey launch")).toEqual(["room:group"]);
    expect(keys("all","#Design")).toEqual(["room:board"]);
    expect(all.find(i=>i.key==="dm:c")?.room).toBeUndefined();
    expect(all.filter(i=>i.key==="dm:b")).toHaveLength(1);
    expect(all.some(i=>i.key==="dm:a")).toBe(false);
  });
  it("keeps favorites scoped to the active account and checks current access",()=>{
    expect(favoriteKey("a")).not.toEqual(favoriteKey("b"));
    expect(keys("favorites","",["room:removed","ticket:closed","room:group"])).toEqual(["room:group"]);
    expect(keys("favorites","sage",["sage","room:group"])).toEqual(["sage"]);
    const revoked=railItems({...inbox,rooms:[board]},[]);
    expect(filterRail(revoked,"favorites","",new Set(["room:group","ticket:1"]))).toEqual([]);
  });
  it("recovers from empty, malformed or stale favorite settings",()=>{
    for(const raw of [null,"bad","{}","true"])expect(readFavorites(raw).size).toBe(0);
    expect([...readFavorites('["sage",null,1,"sage"]')]).toEqual(["sage"]);
  });
  it("retains existing conversations with former teammates",()=>{
    const archived=railItems({...inbox,people:inbox.people.filter(p=>p.id!=="b")},[]);
    expect(archived.find(item=>item.key==="dm:b")).toMatchObject({title:"Former teammate",room:{id:"dm"}});
  });
});
