"use client";

import { useState } from "react";
import { CheckCircle2, ExternalLink, ListPlus } from "lucide-react";
import { DEFAULT_REPEAT, RepeatFields } from "@/components/tasks/RecurringTasksModal";
import { addDays } from "@/lib/recurringTasks";
import { centralToday, scheduleFor } from "@/lib/chatActions";
import { chatFetch, useTeamChat } from "./TeamChatProvider";
import { errorText, field, primary, secondary } from "./ui";

type Saved = { id:string; first:string | null };
export type TaskSeed = { text:string; repeat:boolean; ticket?:string; owner?:string; id?:string };
const nice = (day:string) => new Date(day+"T12:00:00").toLocaleDateString("en-US",{
  month:"short",day:"numeric",year:"numeric",
});

export default function ChatTask({seed,done,saving}:{seed:TaskSeed; done:(saved:boolean)=>void; saving:(value:boolean)=>void}) {
  const {inbox} = useTeamChat();
  const [id] = useState(() => seed.id || crypto.randomUUID());
  const firstLine = seed.text.trim().split("\n")[0];
  const short = firstLine.length <= 180 && !firstLine.includes("https://");
  const [name,setName] = useState(short ? firstLine : "");
  const [description,setDescription] = useState([
    short ? seed.text.trim().slice(firstLine.length).trim() : seed.text.trim(),
    seed.ticket ? "https://app.fragrancemarketinggroup.com/customer-service?open="+seed.ticket : "",
  ].filter(Boolean).join("\n\n"));
  const [owner,setOwner] = useState(seed.owner || "");
  const [priority,setPriority] = useState("Medium");
  const [repeat,setRepeat] = useState(seed.repeat);
  const [due,setDue] = useState("");
  const today = centralToday();
  const tomorrow = addDays(today,1);
  const [start,setStart] = useState(tomorrow);
  const [days,setDays] = useState("0");
  const [cycle,setCycle] = useState(DEFAULT_REPEAT);
  const [busy,setBusy] = useState(false);
  const [saved,setSaved] = useState<Saved | null>(null);
  const [error,setError] = useState("");
  const rule = {...cycle,due_days:days==="" ? null : Number(days)};
  const schedule = repeat ? scheduleFor(rule,start,today) : null;
  const valid = !!name.trim() && (!repeat || schedule) && description.length<=5000;

  async function save() {
    if (!valid || busy || saved) return;
    setBusy(true); saving(true); setError("");
    try {
      const result = await chatFetch<Saved>("/api/chat/tasks",{
        id,name,description,owner,priority,mode:repeat?"repeat":"once",due,start,rule,
      });
      setSaved(result);
    } catch(e) { setError(errorText(e)); }
    finally { setBusy(false); saving(false); }
  }

  if (saved) return <div className="space-y-4">
    <div role="status" className="flex gap-2 rounded-xl bg-brand-50 p-4 text-sm leading-6 text-brand-800">
      <CheckCircle2 size={18} className="mt-0.5 shrink-0"/>
      <div className="min-w-0">
        <strong className="block break-words">{name}</strong>
        {saved.first ? "Scheduled. The first task appears "+nice(saved.first)+". Manage it under Task List → Repeating."
          : "Added to the shared Task List."}
      </div>
    </div>
    <div className="flex flex-wrap justify-end gap-2">
      <a className={secondary} href={saved.first?"/task-list":"/task-list/"+saved.id} target="_blank" rel="noreferrer">
        {saved.first ? "Task List" : "Open task"} <ExternalLink size={14}/></a>
      <button className={primary} onClick={()=>done(true)}>Done</button>
    </div>
  </div>;

  return <fieldset disabled={busy} className="min-w-0 space-y-4 text-sm">
    <p className="rounded-xl bg-accent-50 p-3 text-xs leading-5 text-ink-secondary">
      Tasks are shared on Task List. Review private details before saving. Assignees may receive task alerts.
    </p>
    <div className="flex gap-2">
      <button aria-pressed={!repeat} className={!repeat ? primary : secondary} onClick={()=>setRepeat(false)}>One time</button>
      {!seed.id && <button aria-pressed={repeat} className={repeat ? primary : secondary} onClick={()=>setRepeat(true)}>Repeating</button>}
    </div>
    <label className="block">Task name
      <input autoFocus className={field+" mt-1"} maxLength={180} value={name} placeholder="What needs to happen?" onChange={e=>setName(e.target.value)} />
    </label>
    <label className="block">Details
      <textarea className={field+" mt-1"} rows={2} maxLength={5000} value={description} onChange={e=>setDescription(e.target.value)}/>
    </label>
    <div className="grid grid-cols-2 gap-3">
      <label>Assign to
        <select className={field+" mt-1"} value={owner} onChange={e=>setOwner(e.target.value)}>
          <option value="">Unassigned</option>
          {inbox?.people.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <label>Priority
        <select className={field+" mt-1"} value={priority} onChange={e=>setPriority(e.target.value)}>
          {["Low","Medium","High"].map(p=><option key={p}>{p}</option>)}
        </select>
      </label>
    </div>
    {!repeat ? <label className="block">Due date (optional)
      <input type="date" className={field+" mt-1"} value={due} onChange={e=>setDue(e.target.value)}/>
    </label> : <>
      <RepeatFields value={cycle} onChange={setCycle}/>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="min-w-0">Start on or after
          <input type="date" className={field+" mt-1"} min={tomorrow} value={start} onChange={e=>setStart(e.target.value)}/>
        </label>
        <label>Days until due
          <input type="number" min={0} max={365} className={field+" mt-1"} value={days} onChange={e=>setDays(e.target.value)}/>
        </label>
      </div>
      <p className="text-sm text-brand-700" role="status">{schedule ?
        "First task "+nice(schedule.first)+" · Due "+nice(schedule.due)+" (Central time)"
        : "Start after today and choose 0 to 365 days until due."}</p>
    </>}
    {error && <p role="alert" className="text-critical">{error}</p>}
    <div className="flex flex-wrap justify-end gap-2">
      <button className={secondary} onClick={()=>done(false)}>Cancel</button>
      <button className={primary} onClick={save} disabled={!valid}><ListPlus size={16}/>{busy ? "Saving…" : repeat ? "Schedule task" : "Create task"}</button>
    </div>
  </fieldset>;
}
