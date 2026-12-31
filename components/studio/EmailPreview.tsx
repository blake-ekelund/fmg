import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Monitor, Smartphone, Sparkles, X } from "lucide-react";
import { renderBlocksToEmailHtml } from "@/lib/email/renderBlocks";
import { emailBlocks } from "@/lib/studio/email";
import { renderRawHtmlEmail } from "@/lib/email/rawHtml";
import type { EmailProgress } from "@/lib/studio/emailStream";
import { blockNames, type Design } from "@/lib/studio/design";
import s from "./studio.module.css";
import { articleStats } from "@/lib/studio/blog";
import { blogHtml } from "@/lib/studio/blogOutput";
import { escapeHtml } from "@/lib/blog/render";
import SlidePreview, { SlideFonts } from "@/components/marketing/social/SlidePreview";
import { slideFor } from "@/lib/studio/design";
import { disclosure } from "@/lib/studio/social";

function SocialPreview({design:d}:{design:Design}){
  const n=d.blocks.length;
  return <div style={{padding:16,maxHeight:"60dvh",overflowY:"auto",overflowWrap:"anywhere"}}>
    <SlideFonts/>
    <div style={{display:"flex",flexWrap:"wrap",gap:16}}>
      {n>0 && <SlidePreview slide={slideFor(d.blocks[n-1],n-1)} brand={d.brand} width={230} index={n} total={n}/>}
      <div style={{flex:"1 1 230px",whiteSpace:"pre-wrap",minWidth:0}}>
        <strong>Instagram</strong><p>{d.copy}</p><br/>
        <strong>Facebook</strong><p>{d.facebook}</p><br/>
        <small>{disclosure(d)}</small>
      </div>
    </div>
  </div>;
}

export function BlogPreview({design:d,live=false}:{design:Design;live?:boolean}) {
  const [phone,toggle]=useState(false);
  const ni=d.brand==="NI";
  const cover=d.article?.image ? '<img style="width:100%;max-height:360px;object-fit:contain" alt="'+
    escapeHtml(d.article.alt)+'" src="'+escapeHtml(d.article.image)+'">' : "";
  const html='<!doctype html><html><head><meta charset="utf-8"><style>body{background:white;overflow-wrap:anywhere;margin:0 auto;padding:7%;max-width:700px;color:'+
    (ni?"#385348":"#532238")+';font:16px/1.6 Arial,sans-serif}small{letter-spacing:.16em;text-transform:uppercase}h1{font:'+
    (ni?"normal 2.25em/1.15 Georgia,serif":"800 2.1em/1.05 Arial,sans-serif")+'}a{color:inherit}</style></head><body><small>'+
    (ni?"Natural Inspirations · Journal":"Sassy+Co")+'</small><h1>'+escapeHtml(d.headline||"Article title")+'</h1>'+cover+
    blogHtml(d).replace(/ href="[^"]*"/g,"")+'</body></html>';
  return <div className={s.emailPreview}>
    <div className={s.row}>
      <div className={s.inbox}><strong>{ni?"NI journal":"Sassy+Co blog"}</strong><small>{articleStats(d).words} words</small></div>
      <button className={s.icon} aria-label="Desktop preview" aria-pressed={!phone} onClick={()=>toggle(false)}><Monitor size={17}/></button>
      <button className={s.icon} aria-label="Phone preview" aria-pressed={phone} onClick={()=>toggle(true)}><Smartphone size={17}/></button>
    </div>
    <iframe title="Article preview" srcDoc={html} sandbox="allow-same-origin" referrerPolicy="no-referrer"
      style={{width:phone ? 375 : "100%"}} onLoad={e=>{
        const doc=e.currentTarget.contentDocument;
        if(!live || !doc?.scrollingElement || d.blocks.length<2)return;
        doc.scrollingElement.scrollTop=doc.scrollingElement.scrollHeight;
      }}/>
  </div>;
}

export function EmailPreview({design, live = false}:{design:Design; live?:boolean}) {
  const [phone, toggle] = useState(false);
  const [frame,setFrame] = useState<{source:Design;html:string;error?:boolean}>();
  const react=design.emailEngine==="react";
  useEffect(()=>{
    if (!react) return;
    let active=true;
    import("@/lib/studio/reactEmail")
      .then(m=>m.renderStudioEmail({...design,name:design.name||"Untitled email"}))
      .then(raw=>{if(active) setFrame({source:design,html:renderRawHtmlEmail(raw,{previewText:design.copy})});})
      .catch(()=>{if(active) setFrame({source:design,html:"",error:true});});
    return ()=>{active=false;};
  },[design,react]);
  const html = (react ? (frame?.source===design || live ? frame?.html ?? "" : "") :
    renderBlocksToEmailHtml(emailBlocks(design), {previewText:design.copy})).replace(/ href="[^"]*"/g,"");
  return <div className={s.emailPreview}>
    <div className={s.row}>
      <div className={s.inbox}><strong>{design.headline || "Subject"}</strong><small>{design.copy || "Preview text"}</small></div>
      <button className={s.icon} aria-label="Desktop preview" aria-pressed={!phone} onClick={()=>toggle(false)}><Monitor size={17}/></button>
      <button className={s.icon} aria-label="Phone preview" aria-pressed={phone} onClick={()=>toggle(true)}><Smartphone size={17}/></button>
    </div>
    {!html ? <p className={s.empty} role="status">{frame?.source===design && frame.error ? "Preview unavailable. Check your photo and link fields." : "Rendering React Email…"}</p> :
    <iframe title="Email preview" srcDoc={html} sandbox="allow-same-origin" referrerPolicy="no-referrer"
      style={{width:phone ? 375 : "100%"}} onLoad={e=>{
        const doc = e.currentTarget.contentDocument;
        if (!live || !doc || design.blocks.length < 2) return;
        const rows = doc.querySelectorAll("body > table > tbody > tr > td > table > tbody > tr");
        const last = doc.querySelector('[data-studio-block="'+(design.blocks.length-1)+'"]') ?? rows[rows.length-2];
        if (last && doc.scrollingElement) {
          const bottom = last.getBoundingClientRect().bottom;
          doc.scrollingElement.scrollTop = Math.max(0,bottom-e.currentTarget.clientHeight+8);
        }
      }}/>}
  </div>;
}

type Build = { starting?:boolean; design?:Design; href?:string; ended?:boolean; minimized?:boolean; proposal?:string };

export default function LiveEmail({channel="fmg:studio-email"}:{channel?:string}) {
  const [build, show] = useState<Build>();
  useEffect(()=>{
    // A network packet can contain several actual completed blocks. Keep
    // those frames readable without inventing any work or saving partials.
    const queue:EmailProgress[]=[];
    let timer:ReturnType<typeof setTimeout>|undefined;
    const advance = () => {
      timer=undefined;
      const item=queue.shift();
      if (!item) return;
      show(old=>{
        if (item.step==="start") return {starting:true};
        if (item.step === "lookup") return {minimized:old?.ended ? false : old?.minimized};
        if (item.step === "preview") return {design:item.design,minimized:old?.ended ? false : old?.minimized};
        if (item.step==="resolved") {
          if (!old || old.proposal!==item.id) return old;
          return item.href ? {...old,proposal:undefined,href:item.href} : undefined;
        }
        if (!old || old.ended) return old;
        if (item.step==="proposal") return old.design ? {...old,proposal:item.id,ended:true} : undefined;
        if (item.step === "saved") return old.design ? {...old,href:item.href,ended:true} : undefined;
        return old.design ? {...old,ended:true} : undefined;
      });
      if(item.step==="preview") timer=setTimeout(advance,Math.max(100,920/(1+queue.length/5)));
      else if(queue.length) advance();
    };
    const handle = (event:Event) => {
      const item=(event as CustomEvent<EmailProgress>).detail;
      if(item.step==="reset"){clearTimeout(timer);timer=undefined;queue.length=0;show(undefined);return;}
      if(item.step==="start" || item.step==="lookup") void import("@/lib/studio/reactEmail").catch(()=>{});
      if(item.step==="start"){clearTimeout(timer);timer=undefined;queue.length=0;}
      queue.push(item);
      if (!timer) advance();
    };
    window.addEventListener(channel,handle);
    return ()=>{clearTimeout(timer);window.removeEventListener(channel,handle);};
  },[channel]);
  if (!build) return null;
  const {design,href,ended,minimized} = build;
  const count = design?.blocks.length ?? 0;
  const blog=design?.kind==="blog";
  const social=design?.kind==="social";
  const status = href ? "Saved in Studio" : build.proposal ? "Review in Chat to save in Studio" : ended ? "Preview only · check Sage’s reply" :
    build.starting ? "Reading your brief…" : !design ? "Looking up products and photos…" : social ? (count?"Drawing slide "+count:"Writing captions") : count ? "Added " + blockNames[design.blocks[count-1].type].toLowerCase() + " · " + count + (count===1?" block":" blocks") : blog ? "Writing the introduction" : "Setting the subject and preview";
  return <aside className={s.studio+" "+s.live} aria-label={social?"Sage social builder":blog?"Sage blog builder":"Sage email builder"}>
    <div className={s.row}>
      <Sparkles size={18}/>
      <div className={s.inbox}><strong>{ended ? (social?"Sage · Social":blog?"Sage · Blog":"Sage · Email") : "Sage is building"}</strong><small role="status">{status}</small></div>
      {href && <a className={s.primary} href={href}>Open draft</a>}
      {design && <button className={s.icon} aria-label={minimized?"Show preview":"Minimize preview"}
        onClick={()=>show({...build,minimized:!minimized})}>{minimized?<ChevronUp size={17}/>:<ChevronDown size={17}/>}</button>}
      {(ended || !design) && <button className={s.icon} aria-label="Close preview" onClick={()=>show(undefined)}><X size={17}/></button>}
    </div>
    {design && !minimized && (social?<SocialPreview design={design}/>:blog?<BlogPreview design={design} live={!ended}/>:<EmailPreview design={design} live={!ended}/>)}
  </aside>;
}
