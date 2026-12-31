"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, ChevronRight, ImagePlus, LayoutPanelTop, Mail, Newspaper, PanelsTopLeft, RefreshCw, Search, Sparkles } from "lucide-react";
import { FragranceHero, hueVars, useFragrance } from "@/components/dashboard/DashboardHero";
import { useUser } from "@/components/UserContext";
import { canOpenPath } from "@/components/navConfig";
import { openHelpAssistant } from "@/components/HelpAssistant";
import PageMeta from "@/components/PageMeta";
import { brands, formats, kinds, stages, stored, type Brand, type Card, type Kind, type Stage } from "@/lib/studio/design";
import DesignMenu, { type Placement } from "./DesignMenu";
import { message, studio } from "./api";
import Editor from "./Editor";
import LiveEmail from "./EmailPreview";
import s from "./studio.module.css";

const icons = { email: Mail, social: LayoutPanelTop, image: ImagePlus, website: PanelsTopLeft, blog: Newspaper };
const samples = {
  email: "A welcome email for new customers with a short introduction to the brand…",
  social: "A three-slide Instagram carousel about a weekend ritual…",
  image: "A sunlit product photo on a limestone shelf with soft shadows…",
  blog: "An article that answers our customers’ most common questions…",
  website: "A homepage section for our new collection…",
};

// Small format illustrations, separate from the team’s saved work.
function Cover({ kind }: { kind: Kind }) {
  const color = { email: "#385348", social: "#933c54", image: "#a05932", blog: "#595082", website: "#295a78" }[kind];
  const id = useId();
  return <svg viewBox="0 0 200 100" aria-hidden className={s.coverArt} style={{ color: `var(--cover-ink, ${color})` }}>
    <defs><g id={id}>
      <rect x="-7" y="-27" width="14" height="12" rx="2" fill="currentColor" />
      <rect x="-15" y="-17" width="30" height="51" rx="7" fill="#fffaf2" stroke="currentColor" strokeWidth=".7" />
      <rect x="-11" y="-3" width="22" height="21" rx="1" fill="currentColor" opacity=".16" />
      <path d="M-7 4h14m-11 4h8" stroke="currentColor" strokeWidth="1.2" />
    </g></defs>
    {kind === "email" ? <g transform="rotate(-6 100 55)">
      <rect x="52" y="13" width="96" height="104" rx="4" fill="#fffefb" />
      <path d="M83 23h34" stroke="currentColor" strokeWidth="3" />
      <rect x="59" y="31" width="82" height="41" fill="var(--cover-mid, #b5c8b0)" />
      <circle cx="114" cy="50" r="15" fill="var(--cover-pale, #f4d89d)" />
      <use href={"#" + id} transform="translate(96 50) scale(.58)" />
      <path d="M74 81h52m-42 6h32" stroke="currentColor" strokeWidth="2" />
    </g> : kind === "social" ? <g>
      <rect x="83" y="16" width="65" height="82" rx="4" fill="var(--cover-mid, #d68291)" transform="rotate(12 115 57)" />
      <g transform="rotate(-8 90 54)"><rect x="55" y="9" width="67" height="84" rx="4" fill="currentColor"/>
        <circle cx="88" cy="54" r="24" fill="var(--cover-mid, #f0b9ae)" /><use href={"#" + id} transform="translate(89 51) scale(.9)" />
        <path d="M63 18h22" stroke="#fff" strokeWidth="2"/></g>
    </g> : kind === "image" ? <g>
      <circle cx="112" cy="51" r="40" fill="var(--cover-mid, #f9ca8c)" />
      <ellipse cx="98" cy="94" rx="68" ry="13" fill="var(--cover-deep, #d0a583)" />
      <path d="M60 85Q48 66 52 38Q71 58 60 85M61 80Q61 55 78 44Q80 67 61 80" fill="var(--cover-ink, #818665)"/>
      <use href={"#" + id} transform="translate(105 46) scale(1.16)" />
      <path d="m144 20 3 9 9 3-9 3-3 9-3-9-9-3 9-3z" fill="#fff"/>
    </g> : kind === "blog" ? <g transform="rotate(6 105 50)">
      <rect x="46" y="11" width="108" height="100" rx="2" fill="#fffefb"/>
      <text x="56" y="32" fill="currentColor" fontSize="17" fontFamily="Georgia">The Journal</text>
      <path d="M56 39h87" stroke="currentColor" />
      <rect x="56" y="46" width="40" height="45" fill="var(--cover-mid, #b0abc9)" />
      <path d="M102 50h39m-39 7h34m-34 7h39m-39 7h36m-36 7h39m-39 7h26" stroke="currentColor" strokeWidth="2" opacity=".55"/>
    </g> : <g>
      <rect x="31" y="10" width="138" height="85" rx="5" fill="#fff"/>
      {[39,44,49].map(x => <circle key={x} cx={x} cy="17" r="1.5" fill="currentColor" />)}
      <rect x="36" y="23" width="128" height="55" fill="var(--cover-mid, #99bed0)"/>
      <path d="M47 40h38m-38 7h32" stroke="currentColor" strokeWidth="4" />
      <rect x="47" y="56" width="22" height="7" fill="#fff"/>
      <use href={"#" + id} transform="translate(126 48) scale(.78)" />
    </g>}
  </svg>;
}

function Home() {
  const { hue } = useFragrance();
  const [brand, setBrand] = useState<Brand>("NI");
  const [kind, setKind] = useState<Kind>("email");
  const [brief, setBrief] = useState("");
  const [query, search] = useState("");
  const [stage, filter] = useState<Stage | "">("");
  const [cards, setCards] = useState<Card[]>();
  const [menu, open] = useState<Placement>();
  const [notice, notify] = useState("");
  const [error, setError] = useState("");
  const [tick, reload] = useState(0);
  useEffect(() => {
    const refresh = () => reload(n => n + 1);
    window.addEventListener("fmg:studio", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("fmg:studio", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  useEffect(() => {
    let live = true;
    studio<Card[]>().then(rows => { if (live) { setCards(rows); setError(""); } })
      .catch(e => { if (live) setError(message(e)); });
    return () => { live = false; };
  }, [tick]);
  const rows = (cards || []).filter(c => (stage ? stage === c.stage : !stored(c.stage)) &&
    [c.name, c.actor, formats[c.kind], brands[c.brand], c.brand, c.excerpt].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return <div className={s.home + " dash-ni"} style={hueVars(hue)}>
    <PageMeta description="Create with Sage and review designs with your team." />
    <FragranceHero hue={hue} className={s.hero}>
      <p className={s.eyebrow + " dash-ni-eyebrow"}><Sparkles size={17} aria-hidden /> Sage Studio</p>
      <h1 className="dash-ni-title">What would you like to create?</h1>
      <form className={s.composer} onSubmit={e => {
        e.preventDefault();
        if (kind==="email" && brief.trim()) window.dispatchEvent(new CustomEvent("fmg:studio-email",{detail:{step:"start"}}));
        if (brief.trim()) openHelpAssistant("Create a new Studio " + formats[kind] + " for " + brands[brand] +
          ". Save it as an editable Studio draft. My brief is\n" + brief.trim(), { fresh: true });
      }}>
        <textarea aria-label="Design brief for Sage" maxLength={4000} rows={2} placeholder={samples[kind]} value={brief} onChange={e => setBrief(e.target.value)} />
        <div className={s.briefActions}>
          <select className="glass-btn" aria-label="Brand" value={brand} onChange={e => setBrand(e.target.value as Brand)}>
            {(Object.keys(brands) as Brand[]).map(b => <option key={b} value={b}>{brands[b]}</option>)}
          </select>
          <select className="glass-btn" aria-label="Design format" value={kind} onChange={e => setKind(e.target.value as Kind)}>
            {kinds.map(k => <option key={k} value={k}>{formats[k]}</option>)}
          </select>
          <button type="submit" className="glass-btn glass-btn-primary" disabled={!brief.trim()}>Create with Sage <ArrowRight size={16} aria-hidden /></button>
        </div>
        {kind==="social" && <p className="mt-2 px-1 text-xs text-ink-muted">
          <strong>Watch Sage Work</strong> opens automatically with live captions, slides and skill checks.
        </p>}
      </form>
    </FragranceHero>
    <div className={s.row}><h2>Start from scratch</h2><span className={s.muted}>{brands[brand]}</span></div>
    <div className={s.choices}>
      {kinds.map(k => {
        const Icon = icons[k];
        return <Link className="glass-card" key={k} prefetch={false} href={"/studio/new?kind=" + k + "&brand=" + brand}>
          <div className={s.art}><Cover kind={k} /></div>
          <span><Icon size={17}/>{formats[k]}<ChevronRight size={16} /></span>
        </Link>;
      })}
    </div>
    <div className={s.row}>
      <h2>Team designs</h2>
      <label className={s.search + " glass-input"}><Search size={16}/><input type="search" placeholder="Search designs" aria-label="Search designs" value={query} onChange={e => search(e.target.value)} /></label>
      <button className="glass-btn" aria-label="Refresh designs" onClick={() => reload(n => n + 1)}><RefreshCw size={16}/></button>
    </div>
    <div className={s.filters}><div className="glass-seg" role="group" aria-label="Design status">
      {(["", "review", "changes", "draft", "approved", "archived", "trash"] as const).map(key => <button className="glass-btn" key={key} aria-pressed={stage === key} onClick={() => { filter(key); notify(""); }}>
        {key ? stages[key] : "All"} {cards && <span>{cards.filter(c => key ? c.stage === key : !stored(c.stage)).length}</span>}
      </button>)}
    </div></div>
    {menu && <DesignMenu {...menu} close={msg => { open(undefined); if (msg) { notify(msg); reload(n => n+1); } }}/>}
    {notice && <p role="status" className={s.notice}>{notice}<button aria-label="Dismiss" onClick={() => notify("")}>×</button></p>}
    {error && <p className={s.error} role="alert">{error} <button onClick={() => reload(n => n + 1)}>Retry</button></p>}
    {!error && !cards && <p className={s.empty}>Loading designs…</p>}
    {cards && !rows.length && <p className={s.empty}>{stage || query ? "No designs match this view." : "Your first saved design will appear here."}</p>}
    <div className={s.cards}>
      {rows.map(c => <article className="glass-card" key={c.id} onContextMenu={e => {
        e.preventDefault();
        open({card:c, x:e.clientX, y:e.clientY});
      }} onKeyDown={e => {
        if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          open({card:c,x:rect.left+12,y:rect.top+12});
        }
      }}>
        <Link href={"/studio/" + c.id} prefetch={false}>
        <div className={s.art} data-kind={c.kind}>
          {c.cover ? <img src={c.cover} alt="" loading="lazy"/> : c.excerpt ? <strong>{c.excerpt}</strong> : <Cover kind={c.kind}/>}
          <span className={s.status} data-stage={c.stage}>{c.stage === "approved" && <Check size={14}/>}{stages[c.stage]}</span>
        </div>
        <div className={s.caption}>
          <small>{formats[c.kind]} · {brands[c.brand]}</small>
          <h3>{c.name}</h3>
          <small>{c.sage ? "Sage for " : ""}{c.actor} · {new Date(c.at).toLocaleDateString(undefined, {month:"short",day:"numeric"})}</small>
        </div>
        </Link>
        <button className={s.more + " glass-btn"} aria-label={"Actions for " + c.name} aria-haspopup="dialog" onClick={e => {
          const rect = e.currentTarget.getBoundingClientRect();
          open({card:c, x:rect.right-216, y:rect.bottom+4});
        }}>•••</button>
      </article>)}
    </div>
  </div>;
}

export default function Studio({ id, kind = "email", brand = "NI" }: { id?: string; kind?: Kind; brand?: Brand }) {
  const { profile, viewingAs } = useUser();
  if (viewingAs || !canOpenPath(profile?.access ?? null, "/studio")) return <p className="p-6">Use your own Studio account to create and review designs.</p>;
  return <div className={s.studio}>
    <LiveEmail/>
    {id ? <Editor id={id} kind={kind} brand={brand} reviewer={profile?.access === "owner" || profile?.access === "admin"}/> : <Home/>}
  </div>;
}
