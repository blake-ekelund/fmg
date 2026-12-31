"use client";
import { useEffect, useState } from "react";
import { ImagePlus } from "lucide-react";
import { MAX_VARIATIONS, ratios } from "@/lib/images/higgsfield";
import { aligns, block, blockNames, layouts, tones, type Block, type Design, type SiteContent, type SiteOption } from "@/lib/studio/design";
import type { Editing } from "./Canvas";
import { campaigns, isNi } from "@/lib/studio/ni";
import { sassyCampaigns, isSassy } from "@/lib/studio/sassy";
import { message, studio } from "./api";
import s from "./studio.module.css";

export function Text({ label, value, change, rows, max, placeholder }: {
  label: string; value: string; change: (value: string) => void; rows?: number; max: number; placeholder?: string;
}) {
  const props = { value, maxLength: max, placeholder };
  return <label className={s.field}>{label}{rows ?
    <textarea {...props} rows={rows} onChange={e => change(e.target.value)}/> :
    <input {...props} onChange={e => change(e.target.value)}/>}</label>;
}
function Options<T extends string>({ label, value, options, change }: {
  label: string; value: T; options: readonly T[]; change: (v: T) => void;
}) {
  return <label className={s.field}>{label}<select aria-label={label} value={value} onChange={e => change(e.target.value as T)}>
    {options.map(o => <option key={o} value={o}>{o.charAt(0).toUpperCase() + o.slice(1)}</option>)}
  </select></label>;
}
function Website({ d, edit }: { d: Design; edit: Editing["edit"] }) {
  const [pages, setPages] = useState<SiteOption[]>([]);
  const [site, load] = useState<(SiteContent & { page: string })>();
  const [error, fail] = useState("");
  const [tick, retry] = useState(0);
  useEffect(() => {
    let live = true;
    const brand = "?brand=" + d.brand;
    Promise.all([studio<SiteOption[]>(brand), studio<SiteContent>(brand + "&page=" + encodeURIComponent(d.page))])
      .then(([options, content]) => {
        if (live) { setPages(options); load({ ...content, page: d.page }); fail(""); }
      }).catch(e => { if (live) fail(message(e)); });
    return () => { live = false; };
  }, [d.brand, d.page, tick]);
  const available = pages.find(p => p.slug === d.page);
  const ready = site && site.page === d.page;
  if (error) return <p className={s.error}>{error} <button type="button" onClick={() => retry(tick+1)}>Retry</button></p>;
  if (!ready || !available) return <p>Loading website sections…</p>;
  const stale = d.base && site.base !== d.base;
  return <>
    <label className={s.field}>Storefront page<select value={d.page} onChange={e => edit({ page: e.target.value, target: "", base: "" })}>
      {pages.map(p => <option value={p.slug} key={p.slug}>{p.label}</option>)}
    </select></label>
    <label className={s.field}>Section<select value={d.target ? "edit:" + d.target : "add:" + d.blocks[0].type}
      onChange={e => {
        const v = e.target.value;
        const target = site.sections.find(p => "edit:" + p.id === v);
        edit({ base: site.base, target: target?.id ?? "", blocks: [target?.block ?? block(available.types.find(t => "add:" + t === v)!)] });
      }}>
      {available.types.map(t => <option value={"add:" + t} key={t}>New {blockNames[t].toLowerCase()}</option>)}
      {site.sections.map(p => <option key={p.id} value={"edit:" + p.id}>Edit · {p.block.text || p.id}</option>)}
    </select></label>
    {stale && <p className={s.muted}>The website draft changed. Check the current section below before keeping your edits.</p>}
    {d.target && <div className={s.muted}>Current section · {site.sections.find(p => p.id === d.target)?.block.text || "Unavailable"}</div>}
    {(!d.base || stale) && <button className={s.secondary} onClick={() => edit({ base: site.base })}>{stale ? "Keep edits on current page" : "Use this page"}</button>}
  </>;
}

export default function Inspector({ design: d, selected, edit, library, locked }: Editing) {
  const b = d.blocks[selected];
  const email = d.kind === "email", blog = d.kind === "blog", web = d.kind === "website", social = d.kind === "social";
  const panel = b && ["hero", "spotlight"].includes(b.type);
  const ni=isNi(d);
  const sassy=isSassy(d);
  const hasPhoto = b && (panel || ["image", "reference", "feature"].includes(b.type) || (social && ["photo", "cover", "product"].includes(b.layout)));
  const update = (patch: Partial<Block>) => edit({ blocks: d.blocks.map((v, i) => i === selected ? { ...v,
    ...(patch.text!==undefined && {textRuns:undefined}), ...(patch.detail!==undefined && {detailRuns:undefined}), ...patch } : v) });
  return <fieldset disabled={locked} className={s.inspector}>
    {web && <Website d={d} edit={edit}/>}
    {email && <label className={s.field}>Email layout<select value={d.emailEngine ?? "blocks"} onChange={e => edit({emailEngine:e.target.value as Design["emailEngine"]})}>
      <option value="react">React Email</option><option value="blocks">Templates blocks</option>
    </select></label>}
    {email && d.brand==="NI" && d.emailEngine==="react" && <label className={s.field}>NI email style
      <select aria-label="NI email style" value={d.niCampaign??""} onChange={e=>edit({niCampaign:(e.target.value||undefined) as Design["niCampaign"]})}>
        <option value="">Classic</option>
        {campaigns.map(c=><option value={c} key={c}>NI · {c==="bestsellers"?"Best sellers":c[0].toUpperCase()+c.slice(1)}</option>)}
      </select></label>}
    {email && d.brand==="Sassy" && d.emailEngine==="react" && <label className={s.field}>Sassy+Co email style
      <select aria-label="Sassy+Co email style" value={d.sassyCampaign??""} onChange={e=>edit({sassyCampaign:(e.target.value||undefined) as Design["sassyCampaign"]})}>
        <option value="">Classic</option>
        {sassyCampaigns.map(c=><option value={c} key={c}>Sassy+Co · {c[0].toUpperCase()+c.slice(1)}</option>)}
      </select></label>}
    {email && <label className={s.field}>Audience<select value={d.audience} onChange={e => edit({ audience: e.target.value as Design["audience"] })}>
      <option value="d2c">Consumers</option><option value="wholesale">Wholesale</option><option value="both">Both</option>
    </select></label>}
    {(email || blog) && <Text label={email ? "Subject" : "Article title"} value={d.headline} change={headline => edit({headline})} max={240}/>}
    {(ni||sassy) && <details><summary>Alternate subjects</summary>{[0,1].map(i=>{
      const options=[d.alternates?.[0]??"",d.alternates?.[1]??""];
      return <div key={i}><Text label={"Option "+(i+1)} value={options[i]} max={120}
        change={v=>edit({alternates:options.map((item,n)=>n===i?v:item)})}/>
        {options[i] && <button type="button" className={s.textLink} onClick={()=>edit({headline:options[i],alternates:options.map((v,n)=>n===i?d.headline.slice(0,120):v)})}>Use this subject</button>}</div>;
    })}</details>}
    {!web && <Text label={email ? "Preview text" : blog ? "Introduction" : social ? "Caption" : "Higgsfield scene"}
      value={d.copy} change={copy => edit({copy})} rows={email ? 2 : d.kind === "image" ? 6 : 3} max={social ? 1800 : 2000}/>}
    {d.kind === "image" && <>
      <Options label="Crop" value={d.ratio} options={ratios} change={ratio => edit({ ratio })}/>
      <Options label="Images requested" value={String(d.imageCount ?? 1)}
        options={Array.from({length: MAX_VARIATIONS}, (_, i) => String(i + 1))}
        change={value => edit({ imageCount: Number(value) })}/>
    </>}
    {b && <>
      <h3>{blockNames[b.type]} {d.blocks.length > 1 && <small> · {selected+1} of {d.blocks.length}</small>}</h3>
      {social && <Options label="Layout" options={layouts} value={b.layout} change={layout => update({layout})}/>}
      {ni && (b.type==="spotlight" || b.type==="text") && <Options label="Block style"
        options={b.type==="spotlight"?["standard","pair"] as const:["standard","scent","step","ingredient","signoff"] as const}
        value={b.treatment??"standard"} change={treatment=>update({treatment})}/>}
      {ni && (b.treatment==="step" || b.treatment==="ingredient") &&
        <Text label={b.treatment==="step"?"Step title":"Ingredient"} value={b.kicker} change={kicker=>update({kicker})} max={60}/>}
      {sassy && ["spotlight","text","button"].includes(b.type) && <Options label="Block style"
        options={b.type==="spotlight"?["standard","pair"] as const:b.type==="button"?["standard","pick"] as const:["standard","chat","fact"] as const}
        value={b.treatment??"standard"} change={treatment=>update({treatment})}/>}
      {sassy && (b.treatment==="chat" || b.treatment==="fact") &&
        <Text label={b.treatment==="chat"?"Speaker":"Number or fact"} value={b.kicker} change={kicker=>update({kicker})} max={60}/>}
      {(ni||sassy) && b.treatment==="pair" && <small>Place two Pair products together to show them side by side.</small>}
      {(panel || web || (social && b.layout !== "photo")) && <Text label="Eyebrow" value={b.kicker} change={kicker => update({kicker})} max={web && b.type !== "statement" ? 40 : 60}/>}
      {!["reference", "image", "divider"].includes(b.type) && <Text
        label={b.type === "button" ? "Button label" : b.type === "text" ? "Body" : "Headline"}
        value={b.text} change={text => update({text})} rows={b.type === "text" ? 6 : 2}
        max={panel ? 100 : social ? 140 : web ? b.type === "feature" ? 100 : 160 : b.type === "button" ? 80 : b.type === "heading" ? 300 : 6000}/>}
      {(panel || (social && !["quote","photo"].includes(b.layout)) || b.type === "feature" || b.type === "statement") &&
        <Text label="Supporting text" value={b.detail} change={detail => update({detail})} rows={3} max={b.type === "statement" ? 600 : web ? 1200 : 400}/>}
      {(panel || (web && b.type !== "statement") || (social && ["quote", "product", "cta"].includes(b.layout))) && <Text
        label={panel || web ? "Button label" : b.layout === "quote" ? "Attribution" : b.layout === "product" ? "Price" : "Call to action"}
        value={b.label} change={label => update({label})} max={web ? 40 : 80}/>}
      {(panel || b.type === "button" || (web && b.type !== "statement") || (email && b.type === "image")) &&
        <Text label="Link" placeholder="https://… or /shop" value={b.href} change={href => update({href})} max={500}/>}
      {hasPhoto && <>
        <button className={s.secondary} onClick={() => library(selected)}><ImagePlus size={16}/>{b.image ? "Replace photo" : "Choose a photo"}</button>
        {b.type==="hero" && b.image && <button className={s.secondary} onClick={()=>update({image:"",alt:""})}>Remove photo</button>}
        {(panel || b.type === "image" || b.type === "feature") && <Text label="Alt text" value={b.alt} change={alt => update({alt})} max={200}/>}
      </>}
      <div className={s.row}>
        {((web && b.type !== "statement") || social || (email && b.type !== "image")) && <Options label="Tone" options={tones} value={b.tone} change={tone => update({tone})}/>}
        {email && !["image","divider","spotlight"].includes(b.type) && <Options label="Alignment" options={aligns} value={b.align} change={align => update({align})}/>}
        {(b.type === "feature" || b.type === "spotlight") && <Options label="Image side" options={["left","right"] as const} value={b.align === "right" ? "right" : "left"} change={align => update({align})}/>}
      </div>
    </>}
    <details><summary>Creative brief</summary><Text label="Notes for Sage and the team" value={d.brief} change={brief => edit({ brief })} rows={4} max={4000}/></details>
  </fieldset>;
}
