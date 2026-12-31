"use client";

import { useState } from "react";

// Render the editable paragraphs directly. Unstructured notes still display
// in full, and changing the approved text never requires a second roster.
function readCharacters(body:string){
  let collection="";
  return body.split(/\n\s*\n/).map((text,i)=>{
    if(/^(Everyday|Love|Holiday)$/i.test(text)){
      collection=text;
      return {type:"heading",text,i,collection} as const;
    }
    const [title,...lines]=text.split("\n");
    const [name,scent,code,...extra]=title.split(" · ");
    if(!name || !scent || !code || extra.length)return {type:"note",text,i,collection} as const;
    return {type:"card",text,i,collection,name,scent,code,lines} as const;
  });
}

export default function CharacterList({body}:{body:string}) {
  const [query,setQuery]=useState("");
  const search=query.trim().toLowerCase();
  const items=readCharacters(body);
  const matches=items.filter(item=>item.type==="card" && (item.collection+" "+item.text).toLowerCase().includes(search));
  const groups=new Set(matches.map(m=>m.collection));
  return <div className="space-y-4 text-[length:max(18px,1.125rem)] leading-relaxed text-ink [overflow-wrap:anywhere]">
    {items.filter(item=>item.type==="note" && !item.collection).map(note=>
      <p className="whitespace-pre-wrap" key={note.i}>{note.text}</p>)}
    {items.some(item=>item.type==="card") && <label className="block font-semibold">
      Find a character, scent or product number
      <input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Try Hot Mess"
        className="mt-2 block min-h-12 w-full rounded-xl border border-brand-300 bg-surface px-3 py-2 font-normal text-ink focus:outline-brand-600"/>
    </label>}
    {search && <div className="flex flex-wrap items-center justify-between gap-3">
      <span role="status">{matches.length===1?"1 character":matches.length+" characters"}</span>
      <button onClick={()=>setQuery("")} className="min-h-12 rounded-xl border border-line px-4 font-semibold text-brand-800">Show all</button>
    </div>}
    <div className="grid gap-3 xl:grid-cols-2">
      {items.map(item=>{
        if(item.type==="note")return item.collection?<p key={item.i} className="col-span-full whitespace-pre-wrap">{item.text}</p>:null;
        if(item.type==="heading")return !search || groups.has(item.collection)
          ? <h4 key={item.i} className="col-span-full mt-2 text-[length:max(22px,1.375rem)] font-semibold text-brand-900">{item.text}</h4>:null;
        if(!matches.includes(item))return null;
        return <section key={item.i} className="min-w-0 space-y-2 rounded-xl border border-line bg-surface p-4">
          <h5 className="text-[length:max(20px,1.25rem)] font-semibold text-brand-900">{item.name}</h5>
          <p>{item.scent} <span className="block text-[length:max(16px,1rem)] text-ink-secondary">{item.code}</span></p>
          {item.lines.map((line,n)=><p key={n} className={line.startsWith("“")?"text-[length:max(16px,1rem)] font-medium text-brand-800":""}>{line}</p>)}
        </section>;
      })}
    </div>
  </div>;
}
