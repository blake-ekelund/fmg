import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Monitor, Smartphone, Sparkles, X } from "lucide-react";
import { renderBlocksToEmailHtml } from "@/lib/email/renderBlocks";
import { emailBlocks } from "@/lib/studio/email";
import type { EmailProgress } from "@/lib/studio/emailStream";
import { blockNames, type Design } from "@/lib/studio/design";
import s from "./studio.module.css";

export function EmailPreview({design, live = false}:{design:Design; live?:boolean}) {
  const [phone, toggle] = useState(false);
  const html = renderBlocksToEmailHtml(emailBlocks(design), {previewText:design.copy})
    .replace(/ href="[^"]*"/g,"");
  return <div className={s.emailPreview}>
    <div className={s.row}>
      <div className={s.inbox}><strong>{design.headline || "Subject"}</strong><small>{design.copy || "Preview text"}</small></div>
      <button className={s.icon} aria-label="Desktop preview" aria-pressed={!phone} onClick={()=>toggle(false)}><Monitor size={17}/></button>
      <button className={s.icon} aria-label="Phone preview" aria-pressed={phone} onClick={()=>toggle(true)}><Smartphone size={17}/></button>
    </div>
    <iframe title="Email preview" srcDoc={html} sandbox="allow-same-origin" referrerPolicy="no-referrer"
      style={{width:phone ? 375 : "100%"}} onLoad={e=>{
        const doc = e.currentTarget.contentDocument;
        if (!live || !doc || design.blocks.length < 2) return;
        const rows = doc.querySelectorAll("body > table > tbody > tr > td > table > tbody > tr");
        const last = rows[rows.length-2];
        if (last && doc.scrollingElement) {
          const bottom = last.getBoundingClientRect().bottom;
          doc.scrollingElement.scrollTop = Math.max(0,bottom-e.currentTarget.clientHeight+8);
        }
      }}/>
  </div>;
}

type Build = { design?:Design; href?:string; ended?:boolean; minimized?:boolean };

export default function LiveEmail() {
  const [build, show] = useState<Build>();
  useEffect(()=>{
    const handle = (event:Event) => {
      const item = (event as CustomEvent<EmailProgress>).detail;
      show(old=>{
        if (item.step === "lookup") return {minimized:old?.ended ? false : old?.minimized};
        if (item.step === "preview") return {design:item.design,minimized:old?.ended ? false : old?.minimized};
        if (!old || old.ended) return old;
        if (item.step === "saved") return old.design ? {...old,href:item.href,ended:true} : undefined;
        return old.design ? {...old,ended:true} : undefined;
      });
    };
    window.addEventListener("fmg:studio-email",handle);
    return ()=>window.removeEventListener("fmg:studio-email",handle);
  },[]);
  if (!build) return null;
  const {design,href,ended,minimized} = build;
  const count = design?.blocks.length ?? 0;
  const status = href ? "Draft saved" : ended ? "Preview only · check Sage’s reply" :
    !design ? "Looking up products and photos…" : count ? "Added " + blockNames[design.blocks[count-1].type].toLowerCase() + " · " + count + (count===1?" block":" blocks") : "Setting the subject and preview";
  return <aside className={s.live} aria-label="Sage email builder">
    <div className={s.row}>
      <Sparkles size={18}/>
      <div className={s.inbox}><strong>{ended ? "Sage · Email" : "Sage is building"}</strong><small role="status">{status}</small></div>
      {href && <a className={s.primary} href={href}>Open draft</a>}
      {design && <button className={s.icon} aria-label={minimized?"Show preview":"Minimize preview"}
        onClick={()=>show({...build,minimized:!minimized})}>{minimized?<ChevronUp size={17}/>:<ChevronDown size={17}/>}</button>}
      {ended && <button className={s.icon} aria-label="Close preview" onClick={()=>show(undefined)}><X size={17}/></button>}
    </div>
    {design && !minimized && <EmailPreview design={design} live={!ended}/>}
  </aside>;
}
