"use client";

import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { ImagePlus, Plus, X, ArrowUp, ArrowDown, Copy, Trash2, GripVertical } from "lucide-react";
import SlidePreview, { SlideFonts } from "@/components/marketing/social/SlidePreview";
import PlatformPreview from "@/components/marketing/social/PlatformPreview";
import { SLIDE_THEMES } from "@/lib/social/theme";
import { isReference } from "@/lib/images/higgsfield";
import { listImages } from "@/components/image-library/api";
import type { LibraryImage } from "@/components/image-library/types";
import { block, blocksFor, blockNames, limits, slideFor, type Block, type Design } from "@/lib/studio/design";
import { message } from "./api";
import GeneratedPhotos from "./GeneratedPhotos";
import { masthead, palette } from "@/lib/studio/email";
import { knownLogoSize } from "@/lib/email/brandLogo";
import { EmailPreview, BlogPreview } from "./EmailPreview";
import { EmailCopy } from "./EmailCopy";
import { isNi, niFont, pairStart } from "@/lib/studio/ni";
import { NiSection, NiMasthead, NiFooter } from "@/lib/studio/niEmail";
import { isSassy, sassyFont } from "@/lib/studio/sassy";
import { SassySection, SassyFooter } from "@/lib/studio/sassyEmail";
import s from "./studio.module.css";

const FormatEmail = lazy(()=>import("./FormatEmail"));

export function LibraryGrid<T extends {path:string;url:string;thumb?:string;title?:string|null;productPart?:string|null}>({items,choose,selected}:{
  items:T[];choose?:(p:T)=>void;selected?:string;
}){
  return <div className={s.photos}>{items.map(p=><button type="button" key={p.path} disabled={!choose}
    data-chosen={!!selected && selected===p.url} onClick={()=>choose?.(p)}>
    <img src={p.thumb || p.url} alt="" loading="lazy"/>{p.title || p.productPart || p.path.split("/").pop()}
  </button>)}</div>;
}

export function Library({ reference, choose, close }: {
  reference: boolean; choose: (image: Pick<LibraryImage,"title"|"url"|"altText">) => void; close: () => void;
}) {
  const [photos, set] = useState<LibraryImage[]>();
  const [generated, toggle] = useState(false);
  const [moving, pending] = useState(false);
  const [query, search] = useState("");
  const [error, fail] = useState("");
  const [count, increase] = useState(40);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    let live = true;
    listImages().then(data => { if (live) set(data.images); }).catch(e => { if (live) fail(message(e)); });
    return () => { live = false; el.close(); };
  }, []);
  const matches = photos?.filter(p => p.source !== "unsplash" && (!reference || isReference(p.path)) &&
    query.toLowerCase().trim().split(/\s+/).every(word => [p.path, p.title, p.productPart, p.altText, p.folder].join(" ").toLowerCase().includes(word)));
  return <dialog className={s.library} ref={dialog} onCancel={e => { e.preventDefault(); if (!moving) close(); }}>
    <div className={s.row}><h2>Choose a photo</h2><button className={s.icon} disabled={moving} aria-label="Close" onClick={close}><X size={18}/></button></div>
    <div className={s.tabs}>
      <button disabled={moving} onClick={() => toggle(false)} aria-pressed={!generated}>Image Library</button>
      <button disabled={moving} onClick={() => toggle(true)} aria-pressed={generated}>AI Images</button>
    </div>
    {generated ? <GeneratedPhotos choose={choose} moving={moving} pending={pending}/> : <>
    <input type="search" placeholder="Search by product, SKU, folder or title" aria-label="Search Image Library" value={query}
      onChange={e => { search(e.target.value); increase(40); }}/>
    {error ? <p role="alert">{error}</p> : !matches ? <p>Loading photos…</p> : !matches.length ? <p>No matching photos.</p> : <>
      <LibraryGrid items={matches.slice(0,count)} choose={choose}/>
      {count < matches.length && <button className={s.secondary} onClick={() => increase(count + 40)}>Show more photos</button>}
    </>}
    </>}
  </dialog>;
}

function Photo({ b, ratio }: { b: Block; ratio?: string }) {
  return b.image ? <img style={ratio ? { aspectRatio: ratio.replace(":", "/"), objectFit: "contain" } : undefined}
    src={b.image} alt={b.alt} /> : <span className={s.placeholder}><ImagePlus size={24}/> Choose a photo</span>;
}
export function Slide({ design, i }: { design: Design; i: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(300);
  useEffect(() => {
    const observer = new ResizeObserver(entries => setWidth(entries[0].contentRect.width));
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  return <div ref={ref}><SlidePreview slide={slideFor(design.blocks[i], i)} brand={design.brand} width={width} index={i+1} total={design.blocks.length}/></div>;
}

function Content({ design, index }: { design: Design; index: number }) {
  if(isNi(design))return <NiSection d={design} i={index} canvas/>;
  if(isSassy(design))return <SassySection d={design} i={index} canvas/>;
  const b = design.blocks[index];
  const email = design.kind === "email";
  const p = palette(design.brand,b.tone);
  const colors = email ? p : SLIDE_THEMES[design.brand].tones[b.tone];
  const style = { textAlign: b.align, color: colors.ink, background: colors.bg };
  const cta = (label: string) => <span className={s.cta} style={{ background: colors.accent, color: colors.onAccent, borderRadius:email?p.radius:undefined }}>{label || "Button label"}</span>;
  if (b.type === "hero" || b.type === "spotlight") {
    const split = b.type === "spotlight";
    return <div className={split ? s.section : s.intro} style={{...style, textAlign:split?"left":b.align,flexDirection:b.align==="right"?"row-reverse":"row"}}>
      {(split || b.image) && <Photo b={b}/>}
      <div>{b.kicker && <small style={{color:p.small}}>{b.kicker.toUpperCase()}</small>}
        <h3 style={{fontSize:split ? 26 : 36}}>{b.text ? <EmailCopy b={b}/> : "Your headline"}</h3>
        {b.detail && <p><EmailCopy b={b} field="detail"/></p>}{b.label && cta(b.label)}
      </div>
    </div>;
  }
  if (b.type === "slide") return <Slide design={design} i={index}/>;
  if (b.type === "image" || b.type === "reference") return <Photo b={b} ratio={b.type === "reference" ? design.ratio : undefined}/>;
  if (b.type === "divider") return <div className={s.line}><hr/></div>;
  if (b.type === "feature" || b.type === "banner" || b.type === "statement") return <div className={s.section} style={{ ...style, flexDirection: b.align === "right" ? "row-reverse" : "row", textAlign: "left" }}>
    {b.type === "feature" && <Photo b={b}/>}
    <div>{b.kicker && <small>{b.kicker}</small>}<h3>{b.text || "Your headline"}</h3>{b.detail && <p>{b.detail}</p>}{b.label && cta(b.label)}</div>
  </div>;
  const blog = design.kind === "blog";
  return <div className={s.block} style={blog ? { color: SLIDE_THEMES[design.brand].tones.light.ink, background: "#fff" } : style}>
    {b.type === "button" ? cta(b.text) : b.type === "heading" ? <h3>{b.text ? <EmailCopy b={b}/> : "Your headline"}</h3> : <p>{b.text ? <EmailCopy b={b}/> : "Write your copy here"}</p>}
  </div>;
}

export type Editing = {
  design: Design; selected: number; select: (i: number) => void; edit: (patch: Partial<Design>) => void;
  locked: boolean; library: (i: number) => void;
};

export default function Canvas({ design: d, selected, select, edit, locked, library, children }: Editing & { children?: ReactNode }) {
  const [drag, setDrag] = useState<number>();
  const [typing, setTyping] = useState<number>();
  const [format, setFormat] = useState<Block>();
  const [preview, toggle] = useState(false);
  const logo = masthead(d.brand);
  const ni=isNi(d);
  const sassy=isSassy(d);
  const footer = palette(d.brand,"dark");
  const single = d.kind === "social" || d.kind === "image";
  const full = d.blocks.length >= limits[d.kind];
  const theme = SLIDE_THEMES[d.brand];
  const active = d.blocks[selected];
  function openBlock(i: number) {
    if (locked) return;
    const b = d.blocks[i];
    if (d.kind==="email" && (b.type==="hero" || b.type==="spotlight" || b.textRuns?.length)) setFormat(b);
    else if (b.type === "image" || b.type === "reference") library(i);
    else if (["text", "heading", "button"].includes(b.type)) setTyping(i);
  }
  function move(from: number, to: number) {
    if (from === to || from < 0 || to < 0 || to >= d.blocks.length) return;
    const blocks = [...d.blocks];
    blocks.splice(to, 0, ...blocks.splice(from, 1));
    edit({ blocks }); select(to);
  }
  function add(b: Block) {
    if (full) return;
    const next = Math.min(selected + 1, d.blocks.length);
    const blocks = [...d.blocks];
    blocks.splice(next, 0, b);
    edit({ blocks }); select(next);
  }
  const options = blocksFor[d.kind];
  return <>
    <SlideFonts/>
    {d.socialMode && d.blocks.length>0 && <div className={s.tabs}>
      <button type="button" onClick={()=>toggle(true)}>{d.socialMode==="reel"?"Preview storyboard":"Preview both platforms"}</button>
      <PlatformPreview open={preview} onClose={()=>toggle(false)} brand={d.brand} platforms={["instagram","facebook"]}
        slides={d.blocks.map(slideFor)} media={[]} postType={d.blocks.length>1?"carousel":"image"}
        caption={d.copy} facebookCaption={d.facebook} igHandle={d.brand==="NI"?"NI · preview":"Sassy+Co · preview"}
        fbName={d.brand==="NI"?"Natural Inspirations · preview":"Sassy+Co · preview"}/>
    </div>}
    {format && !locked && format===active && <Suspense fallback={<p role="status">Opening React Email…</p>}>
      <FormatEmail block={format} cancel={()=>setFormat(undefined)} commit={updated=>{
        edit({blocks:d.blocks.map((b,i)=>i===selected?updated:b)});setFormat(undefined);
      }}/>
    </Suspense>}
    {(d.kind==="email" || d.kind==="blog") && <div className={s.tabs}>
      <button aria-pressed={!preview} onClick={()=>toggle(false)}>Canvas</button>
      <button aria-pressed={preview} onClick={()=>toggle(true)}>{d.kind==="blog"?"Article preview":"Email preview"}</button>
      {d.kind==="email" && !locked && !preview && active && ["hero","spotlight","heading","text"].includes(active.type) &&
        <button onClick={()=>setFormat(active)}>Format copy</button>}
    </div>}
    {d.kind==="blog" && preview ? <BlogPreview design={d}/> : d.kind==="email" && preview ? <EmailPreview design={d}/> : <>
    {!locked && d.kind !== "website" && <div className={s.toolbar}>
      {options.map(type => <button key={type} disabled={full} onClick={() => {
        if (type === "reference" || type === "image") library(-1);
        else add(block(type, ni||sassy ? {} : type==="hero" ? {align:"center"} : type==="spotlight" ? {tone:"tint"} : {}));
      }}><Plus size={14}/>{blockNames[type]}</button>)}
      {active && <div className={s.tools}>
        <button aria-label="Move earlier" title="Move earlier" disabled={!selected} onClick={() => move(selected, selected - 1)}><ArrowUp size={16}/></button>
        <button aria-label="Move later" title="Move later" disabled={selected >= d.blocks.length - 1} onClick={() => move(selected, selected + 1)}><ArrowDown size={16}/></button>
        {d.kind !== "image" && <button aria-label="Duplicate" title="Duplicate" disabled={full} onClick={() => add({ ...active })}><Copy size={16}/></button>}
        <button aria-label="Remove" title="Remove" onClick={() => {
          edit({blocks: d.blocks.filter((_, i) => i !== selected)}); select(Math.max(0, selected-1));
        }}><Trash2 size={16}/></button>
      </div>}
    </div>}
    <div className={s.stage}>
      {single && d.blocks.length > 0 && <div className={s.tabs}>{d.blocks.map((b, i) =>
        <button key={i} aria-pressed={i === selected} onClick={() => select(i)}>{blockNames[b.type]} {i + 1}</button>)}</div>}
      <div className={s.paper} data-format={d.kind} data-brand={d.brand} style={{ color: theme.tones.light.ink, fontFamily: ni?niFont:sassy?sassyFont:d.kind==="email"?"Arial,sans-serif":theme.bodyFont }}>
        {ni?<NiMasthead canvas/>:d.kind === "email" && <div className={s.wordmark} style={{background:logo.bg,color:logo.ink}}>
          <img src={logo.url} width={knownLogoSize(logo.url)?.w} style={{maxWidth:"100%",margin:"auto"}} alt={logo.name}/>
        </div>}
        {d.kind === "blog" && <header><small>{theme.wordmark}</small><h3>{d.headline || "Article title"}</h3>
          {d.article?.image && <img src={d.article.image} alt={d.article.alt} style={{width:"100%",maxHeight:360,objectFit:"contain"}}/>}
          <p>{d.copy || "Introduction"}</p></header>}
        {d.kind === "website" && <div className={s.wordmark}>{theme.site} / {d.page}</div>}
        {d.blocks.map((b, i) => single && i !== selected ? null : !locked && typing === i && selected === i ?
          <textarea key={i} className={s.inline} aria-label="Edit on canvas" autoFocus
            value={b.text} placeholder={b.type === "text" ? "Write your copy" : "Type here"}
            maxLength={b.type === "text" ? 6000 : b.type === "heading" ? 300 : 80}
            rows={b.type === "text" ? Math.max(3, b.text.split("\n").length) : 1}
            style={{textAlign: b.align, fontSize: b.type === "heading" ? "2rem" : "1.0625rem",
              fontFamily: b.type === "heading" ? "Georgia, serif" : "inherit",
              background:theme.tones[b.tone].bg, color:theme.tones[b.tone].ink}}
            onChange={e => edit({blocks: d.blocks.map((row, j) => i === j ? {...row,text:e.target.value,textRuns:undefined} : row)})}
            onBlur={() => setTyping(undefined)} onKeyDown={e => {
              if (e.key === "Escape" || (e.key === "Enter" && b.type === "button")) { e.preventDefault(); setTyping(undefined); }
            }}/> :
          <div key={i} className={s.layer} data-active={selected === i && !locked}
            data-pair={(ni||sassy) && (pairStart(d.blocks,i)||pairStart(d.blocks,i-1))}
            role="button" tabIndex={0} aria-label={blockNames[b.type] + " " + (i+1)}
            title={locked || !["text","heading","button","image","reference"].includes(b.type) ? undefined : "Double-click to edit"}
            onDoubleClick={() => openBlock(i)}
            draggable={!locked && !single && d.kind !== "website"}
            onDragStart={e => { e.dataTransfer.setData("text/plain", String(i)); setDrag(i); }}
            onDragOver={e => { if (drag !== undefined) e.preventDefault(); }}
            onDragEnd={() => setDrag(undefined)}
            onDrop={e => { e.preventDefault(); if (drag !== undefined) move(drag, i); setDrag(undefined); }}
            onClick={() => select(i)} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(i); if (e.key === "Enter") openBlock(i); } }}>
            {!locked && !single && d.kind !== "website" && <GripVertical className={s.grip} size={17}/>}
            <Content design={d} index={i}/>
          </div>)}
        {!d.blocks.length && (d.kind === "image" ? <button className={s.placeholder} disabled={locked} onClick={() => library(-1)}>
          <ImagePlus size={32}/> Choose a reference photo</button> : <p className={s.empty}>Add a block above to begin.</p>)}
        {ni?<NiFooter d={d} canvas/>:sassy?<SassyFooter canvas/>:d.kind === "email" && <div style={{background:footer.bg,color:footer.ink,textAlign:"center",fontSize:13,padding:24}}>You’re receiving emails from {logo.name}. <u>Unsubscribe</u></div>}
      </div>
      {single && d.copy && <div className={s.below}>{d.socialMode && <strong>Instagram<br/></strong>}{d.copy}</div>}
      {d.socialMode && d.facebook && <div className={s.below}><strong>Facebook<br/></strong>{d.facebook}</div>}
      {children}
    </div>
    </>}
  </>;
}
