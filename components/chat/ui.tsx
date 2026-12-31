import { ChevronLeft, Sparkles } from "lucide-react";
import { useState } from "react";

export const button = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50";
export const primary = button + " bg-brand-700 text-white hover:bg-brand-800";
export const secondary = button + " border border-line-strong bg-surface text-brand-700 hover:bg-brand-50";
export const field = "block w-full rounded-xl border border-line-strong bg-surface px-3 py-2.5 text-base text-ink focus:outline-brand-500";
export const errorText = (e: unknown) => e instanceof Error ? e.message : "Please try again.";

export function Avatar({ name, photo, online, sage, status }: { name: string; photo?:string|null; online?: boolean; sage?: boolean; status?: string }) {
  const [broken,setBroken]=useState("");
  const label=status || (online===undefined ? "" : online ? "Online" : "Offline");
  const tone=label==="Online" ? "bg-positive" : label==="Busy" ? "bg-critical" : label==="Away" ? "bg-warning" : label==="PTO" ? "bg-violet-500" : "bg-line-strong";
  return <span className="inline-flex shrink-0 items-center gap-2">
    <span style={{borderRadius:"50%"}} className={"grid size-9 aspect-square place-items-center overflow-hidden text-sm font-semibold " +
      (sage ? "bg-accent-100 text-brand-800" : "bg-brand-100 text-brand-700")}>
      {sage ? <Sparkles size={17} /> : photo && broken!==photo ?
        // eslint-disable-next-line @next/next/no-img-element -- staff-uploaded thumbnail
        <img src={photo} onError={()=>setBroken(photo)} alt="" referrerPolicy="no-referrer" className="size-9 object-cover" style={{borderRadius:"50%"}}/> :
        name.slice(0,1).toUpperCase()}
    </span>
    {label && <span aria-label={label} title={label} className={"size-2 shrink-0 rounded-full " + tone} />}
  </span>;
}

export function Back({ onClick }: {onClick: () => void}) {
  return <button type="button" onClick={onClick} className="grid size-10 shrink-0 place-items-center rounded-xl text-brand-700 hover:bg-brand-50" aria-label="Back to conversations">
    <ChevronLeft size={20} />
  </button>;
}

export function Body({ text }: {text: string}) {
  return <p className="whitespace-pre-wrap text-[15px] leading-6 text-ink [overflow-wrap:anywhere]">
    {text.split(/(https?:\/\/[^\s<>"]+)/i).map((part, i) => i % 2
      ? <a key={i} className="text-brand-600 underline" href={part} target="_blank" rel="noreferrer">{part}</a>
      : part.split(/((?<![^\s(])@[\p{L}\d_'-]+(?=$|[\s,.!?:;)]))/u).map((s,j)=>j%2 ?
        <mark key={j} className="rounded bg-accent-100 px-1 font-medium text-brand-900">{s}</mark>:s))}
  </p>;
}
