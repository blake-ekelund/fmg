"use client";

import { useState } from "react";
import { ListPlus, Package } from "lucide-react";
import { command, productUrl } from "@/lib/chatActions";
import ChatTask, { type TaskSeed } from "./ChatTask";
import { ProductPicker, useCatalog } from "./ChatProducts";
import Dialog from "./Dialog";
import { secondary } from "./ui";

export function useChatTools(draft:string,edit:(s:string)=>void,busy:boolean,ticket?:string) {
  const {allowed}=useCatalog();
  const [task,setTask]=useState<TaskSeed | null>(null);
  const [saving,setSaving]=useState(false);
  const [search,setSearch]=useState<string | null>(null);
  const cmd=command(draft);
  const label=cmd?.type==="product" ? "Find product" : cmd?.type==="schedule" ? "Schedule" : cmd ? "Review task" : "";
  const startTask=(text:string,repeat=false)=>setTask({text,repeat,ticket});
  function run() {
    if (!cmd) return;
    if (cmd.type==="product") setSearch(cmd.text);
    else startTask(cmd.text,cmd.type==="schedule");
  }
  function done(saved:boolean) {
    if (saved && cmd && cmd.type!=="product" && cmd.text===task?.text) edit("");
    setTask(null);
  }
  const tools=<>
    <button className={secondary} disabled={busy} title="Create a task or schedule repeating work"
      onClick={()=>startTask(ticket ? "Follow up on support ticket" : "")}><ListPlus size={16}/> Task</button>
    {allowed && <button disabled={busy} className={secondary} onClick={()=>setSearch("")} title="Search catalog by SKU or description">
      <Package size={15}/> Product</button>}
  </>;
  const dialog=task ? <Dialog title="Add to Task List" close={()=>done(false)} busy={saving}>
    <ChatTask seed={task} done={done} saving={setSaving}/>
  </Dialog> : search!==null ? <Dialog title="Reference a product" close={()=>setSearch(null)}>
    {!allowed ? <p>Products access is required to search the catalog.</p> :
      (cmd?.type!=="product" && draft.length>(ticket ? 3900 : 4900)) ? <p>Shorten your message to make room for a product link.</p> :
      <ProductPicker initial={search} choose={p=>{
        const base=cmd?.type==="product" ? "" : draft.trimEnd();
        edit((base ? base+"\n" : "")+productUrl(p.part)+"\n");
        setSearch(null);
      }}/>}
  </Dialog> : null;
  return {tools,dialog,startTask,label,run};
}
