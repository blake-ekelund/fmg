"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { Copy, FileText, Printer } from "lucide-react";
import { briefParts, briefText } from "@/lib/assistant/brandBrief";
import { skillParts } from "@/lib/assistant/skillSections";

const button="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-brand-300 bg-surface px-4 py-2 text-base font-semibold text-brand-800 hover:bg-brand-50";

export default function BrandBrief({title,live,approved}:{title:string;live:string;approved:boolean}) {
  const [open,setOpen]=useState(false);
  const [message,setMessage]=useState("");
  const parts=skillParts(live);
  async function copy(){
    try {
      await navigator.clipboard.writeText(title+"\n\n"+briefText(parts));
      setMessage("Brief copied.");
    } catch {setMessage("Select the brief text below and copy it manually.");}
  }
  const sheet=<div className="space-y-4 text-lg leading-relaxed text-ink [overflow-wrap:anywhere]">
    <h3 className="text-2xl font-semibold">{title}</h3>
    {briefParts(parts).map(p=><section key={p.title}>
      <h4 className="font-semibold text-brand-900">{p.title}</h4>
      <p>{p.body}</p>
    </section>)}
  </div>;
  return <div className="mt-4 rounded-xl border border-line p-4">
    <button className={button} aria-expanded={open} aria-controls="brand-brief" onClick={()=>{setOpen(!open);setMessage("");}}>
      <FileText size={19}/>{open?"Close brief":"One-page brief"}
    </button>
    <span className="mt-2 block text-base text-ink-secondary">From {approved?"the approved":"the original"} guide Sage uses now. Draft changes stay private to Brain.</span>
    <div hidden={!open} id="brand-brief">
      <div className="my-4 flex flex-wrap gap-2">
        <button className={button} onClick={copy}><Copy size={18}/>Copy brief</button>
        <button className={button} onClick={()=>window.print()}><Printer size={18}/>Print or save PDF</button>
      </div>
      {message && <p role="status" className="mb-3 text-base">{message}</p>}
      {sheet}
    </div>
    {open && createPortal(<div id="brand-handout">
      <style>{`
        #brand-handout {display:none}
        @media print {
          @page {size:portrait;margin:16mm}
          html, body {height:auto!important; overflow:visible!important; background:white!important}
          body > :not(#brand-handout) {display:none!important}
          #brand-handout {display:block!important; width:100%}
          #brand-handout * {color:#212121; margin:0; font:11pt/1.35 Arial,sans-serif}
          #brand-handout h3 {font-size:20pt;font-weight:bold;border-bottom:2px solid #495639;padding-bottom:6pt}
          #brand-handout h4 {color:#495639;font-weight:bold;font-size:12pt;margin:10pt 0 2pt}
        }
      `}</style>
      {sheet}
    </div>,document.body)}
  </div>;
}
