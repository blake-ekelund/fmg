"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useStudioConfirm } from "./StudioConfirm";
import { ArrowLeft, ArrowRight, Check, History, Redo2, Sparkles, Undo2 } from "lucide-react";
import { openHelpAssistant } from "@/components/HelpAssistant";
import { isNi, niWarnings } from "@/lib/studio/ni";
import ProjectLink from "@/components/projects/ProjectLink";
import { isSassy, sassyWarnings } from "@/lib/studio/sassy";
import PageMeta from "@/components/PageMeta";
import {useSageApp} from "@/components/sage/liveApp";
import HiggsfieldStudio from "@/components/image-library/HiggsfieldStudio";
import { listImages } from "@/components/image-library/api";
import type { LibraryImage } from "@/components/image-library/types";
import { actions, block, brands, formats, kinds, stages, stored, starter, reviewProblem, StudioError,
  type Action, type Brand, type Design, type Kind, type RecordView, type Version } from "@/lib/studio/design";
import { message, studio } from "./api";
import Canvas, { Library } from "./Canvas";
import { articleSlug, articleStats, newArticle } from "@/lib/studio/blog";
import { disclosure, socialHandoff, socialPhotos, socialTips } from "@/lib/studio/social";
import { blogHtml, blogMarkdown } from "@/lib/studio/blogOutput";
import Inspector, { Text } from "./Inspector";
import s from "./studio.module.css";

type Props = { id: string; kind: Kind; brand: Brand; reviewer: boolean };
const time = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export default function Editor({ id, kind, brand, reviewer }: Props) {
  const [view, setView] = useState<RecordView>();
  const [draft, setDraft] = useState<Design>(() => {
    const fresh=starter(kind,brand);
    if(kind==="blog")fresh.article=newArticle();
    if(kind==="social"){
      fresh.socialMode="feed";fresh.facebook="";
      fresh.blocks=[block("slide",{layout:brand==="NI"?"photo":"text",tone:"tint"})];
    }
    if(kind==="email"){
      if(brand==="NI")fresh.niCampaign="seasonal";
      else fresh.sassyCampaign="character";
      fresh.blocks=[block("hero"),block("text"),block("button")];
    }
    return fresh;
  });
  const [past, undo] = useState<Design[]>([]);
  const [future, redo] = useState<Design[]>([]);
  const [index, select] = useState(0);
  const [picking, library] = useState<number | null>(null);
  const [busy, work] = useState(false);
  const [error, fail] = useState("");
  const [conflict, warn] = useState(false);
  const [load, reload] = useState(0);
  const [note, comment] = useState("");
  const [request, ask] = useState("");
  const [adapt, setAdapt] = useState<Kind | "">("");
  const [history, show] = useState(false);
  const review = useRef<HTMLElement>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [preview, compare] = useState<Version>();
  const [href, link] = useState("");
  const [generation, generate] = useState<{ images: LibraryImage[]; picked: Set<string> }>();
  const current = view?.current;
  const [checkedVersion,checkVersion]=useState("");
  const versionKey=current?.id+"-"+current?.revision;
  const needsCheck=!!current?.design.socialMode && socialPhotos(current.design).length>0;
  const activeId = current?.id ?? id;
  const stage = current?.stage ?? "draft";
  const dirty = current ? JSON.stringify(current.design) !== JSON.stringify(draft) : past.length > 0;
  const frozen = stored(stage) || stage === "approved" || stage === "review";
  const locked = !!preview || busy || refreshing || frozen;
  const scene=useSageApp()?.view;
  const live=scene?.app==="Studio"?scene:undefined;
  const design = live?.design ?? preview?.design ?? draft;
  const router=useRouter();
  const confirmation=useStudioConfirm({name:design.name,kind:design.kind,revision:preview?.revision??current?.revision,
    cover:design.article?.image || design.blocks.find(b=>b.image)?.image,note});
  const selected = Math.max(0, Math.min(index, design.blocks.length - 1));
  const problem = reviewProblem(draft);

  useEffect(() => {
    if (id === "new" && !load) return;
    let live = true;
    studio<RecordView>("?id=" + encodeURIComponent(activeId)).then(data => {
      if (!live) return;
      setView(data); setDraft(data.current.design); undo([]); redo([]); compare(undefined);
      warn(false); fail(""); comment(""); link("");
    }).catch(e => { if (live) fail(message(e)); }).finally(() => { if (live) setRefreshing(false); });
    return () => { live = false; };
  }, [id, activeId, load]);

  useEffect(() => {
    const notify = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== "/studio/" + activeId) return;
      if (dirty || busy || note || picking !== null || confirmation.modal) warn(true);
      else { setRefreshing(true); reload(n => n + 1); }
    };
    const leave = (event: BeforeUnloadEvent) => { if (dirty) { event.preventDefault(); event.returnValue = true; } };
    window.addEventListener("fmg:studio", notify);
    window.addEventListener("beforeunload", leave);
    return () => {
      window.removeEventListener("fmg:studio", notify);
      window.removeEventListener("beforeunload", leave);
    };
  }, [activeId, busy, dirty, note, picking, confirmation.modal]);

  function edit(patch: Partial<Design>) {
    if (locked) return;
    undo(old => [...old.slice(-49), draft]); redo([]); setDraft({ ...draft, ...patch }); fail("");
  }
  async function run(fn: () => Promise<void>) {
    if (busy || refreshing) return;
    work(true); fail("");
    try { await fn(); }
    catch (e) {
      if (e instanceof StudioError && e.status === 409) warn(true);
      fail(message(e));
    } finally { work(false); }
  }

  async function save(action: Action, duplicate = false) {
    const target = duplicate ? undefined : current;
    const version = await studio<Version>("", {
      action, id: target?.id, revision: target?.revision, note: action === "save" ? "" : note,
      ...(action==="approve" && {labelsChecked:needsCheck && checkedVersion===versionKey}),
      design: action === "save" ? { ...draft, name: (duplicate ? "Copy of " : "") + (draft.name.trim() || brands[draft.brand] + " " + formats[draft.kind]) } : undefined,
    });
    if (!target) window.history.replaceState(null, "", "/studio/" + version.id);
    setView({ current: version, history: [version, ...(target ? view?.history ?? [] : [])] });
    setDraft(version.design); link(""); warn(false); compare(undefined); comment(""); undo([]); redo([]);
    return version;
  }
  function askSage() {
    if (!request.trim() && !adapt) return;
    void run(async () => {
      const version = dirty || !current ? await save("save") : current;
      const instruction = adapt ? "Use Studio to read this source and create a separate " + formats[adapt] +
        " draft in Studio, keeping its brand, verified facts and relevant imagery. Leave the source unchanged." :
        frozen ? "Review this Studio design and give suggestions only." :
        "Use Studio to read and revise this editable design, preserving unrelated blocks. Save the revision in Studio.";
      openHelpAssistant(instruction + " Design " + version.id + ", version " + version.revision + ", " +
        formats[design.kind] + ", selected block " + (selected + 1) + "." +
        ((adapt||design.kind)==="social"?" Use the "+design.brand+" Studio social skill. Include kind, brand, name, socialMode, copy and facebook before blocks.":
          (adapt||design.kind)==="blog"?" Use the "+design.brand+" Studio blog skill. For an article build include kind, brand, name, headline, copy and article before blocks.":
          !adapt && (isNi(design)||isSassy(design))?" Use the "+design.brand+" email skill and the selected "+(design.niCampaign??design.sassyCampaign)+" playbook.":"") + "\n" + request.trim(), { fresh: true });
      ask(""); setAdapt("");
    });
  }
  function choose(p: Pick<LibraryImage,"title"|"url"|"altText">) {
    const photo = { image: p.url, alt: (p.altText || p.title || "").slice(0, 200) };
    library(null);
    if (dIsImage && design.blocks.some((b, i) => i !== picking && b.image === p.url)) return fail("That reference is already selected.");
    const blocks = [...draft.blocks];
    if (picking === null) return;
    if (picking===-2 && design.kind==="blog") {
      edit({article:{...(design.article??newArticle()),...photo}});
      return;
    }
    if (picking < 0) {
      const at = dIsImage ? blocks.length : Math.min(selected + 1, blocks.length);
      blocks.splice(at, 0, block(dIsImage ? "reference" : "image", photo)); select(at);
    } else blocks[picking] = { ...blocks[picking], ...photo,...(design.socialMode && {origin:"unknown" as const}) };
    edit({blocks});
  }
  const dIsImage = design.kind === "image";
  const editing = { design, selected:live?.index??selected, select, edit, locked:!!live||locked, library };
  if(live)return <div data-sage-ready="true" className={s.editor+" "+s.liveEditor}>
    <div className={s.top}><strong>{design.name}</strong><small>{brands[design.brand]} · Unsaved social draft</small></div>
    <div className={s.workspace}>
      <div className={s.canvas+" glass-card"}><Canvas {...editing}/></div>
      <aside className={s.panel+" glass-card"}><Inspector {...editing}/></aside>
    </div>
  </div>;
  const changeNote = view?.history.find(h => h.action === "changes");
  if (id !== "new" && !view) return <p className={s.empty}>{error || "Opening design…"} {error && <button onClick={() => reload(n => n+1)}>Retry</button>}</p>;

  return <div className={s.editor}>
    {confirmation.modal}
    <PageMeta title="Studio" description={brands[design.brand] + " · " + formats[design.kind]} />
    <div className={s.top}>
      <Link className={s.icon} aria-label="All designs" href="/studio" onClick={e => {
        if (!dirty || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        void confirmation.ask("leave").then(leave=>{if(leave)router.push("/studio")});
      }}><ArrowLeft size={18}/></Link>
      <input aria-label="Design name" placeholder="Name your design" value={design.name} maxLength={120} disabled={locked} onChange={e => edit({name:e.target.value})}/>
      <span className={s.status} data-stage={stage}>{stages[stage]}</span>
      {current && <ProjectLink kind="design" target={current.id} />}
      <small aria-live="polite">{busy ? "Working…" : dirty ? "Unsaved" : current ? "Saved · v" + current.revision : "New"}</small>
      {!frozen && <>
        <button className={s.icon} aria-label="Undo" disabled={locked || !past.length} onClick={() => {
          redo([draft, ...future]); setDraft(past[past.length-1]); undo(past.slice(0,-1));
        }}><Undo2 size={17}/></button>
        <button className={s.icon} aria-label="Redo" disabled={locked || !future.length} onClick={() => {
          undo([...past, draft]); setDraft(future[0]); redo(future.slice(1));
        }}><Redo2 size={17}/></button>
      </>}
      <button className={s.icon} aria-label="Version history" title="Version history" disabled={!view} aria-pressed={history} onClick={() => { show(!history); compare(undefined); }}><History size={17}/></button>
      {!frozen && <button className={s.primary} disabled={locked || (!dirty && !!current)} onClick={() => void run(async () => { await save("save"); })}>Save draft</button>}
      {stored(stage) && !preview && <button className={s.primary} disabled={busy || refreshing}
        onClick={() => void run(async () => { if(await confirmation.ask("restore")) await save("restore"); })}>Restore as draft</button>}
      {!preview && !stored(stage) && <button className={frozen ? s.primary : s.secondary}
        onClick={() => { review.current?.scrollIntoView({block:"center"}); review.current?.focus({preventScroll:true}); }}>
        {stage === "approved" ? "Next steps" : "Review"} <ArrowRight size={15}/>
      </button>}
    </div>
    {error && <p className={s.error} role="alert">{error}</p>}
    {conflict && <div className={s.row}>A newer version may be available.
      {dirty && <button className={s.secondary} onClick={() => void run(async () => { await save("save", true); })}>Save my edits as a copy</button>}
      <button className={s.secondary} disabled={busy} onClick={async () => {
        if (!dirty || await confirmation.ask("reload")) { setRefreshing(true); reload(n => n + 1); }
      }}>Load latest</button></div>}
    {history && <section className={s.timeline + " glass-card"}>
      <div className={s.row}><h3>Version history</h3>{preview && <button className={s.secondary} onClick={() => compare(undefined)}>Return to current</button>}</div>
      <div>{view?.history.map(h => <button key={h.revision} aria-pressed={(preview ?? current)?.revision === h.revision} disabled={busy}
        onClick={() => void run(async () => {
          compare(h.revision === current?.revision ? undefined : await studio<Version>("?id=" + h.id + "&revision=" + h.revision));
          select(0);
        })}>v{h.revision} · {actions[h.action]}<small>{h.sage ? "Sage for " : ""}{h.actor} · {time(h.at)}</small>{h.note && <p>{h.note}</p>}</button>)}</div>
    </section>}
    {preview && <div className={s.row}>Viewing version {preview.revision}
      {!frozen && <button className={s.secondary} onClick={async () => {
        if(!await confirmation.ask("version"))return;
        undo([...past, draft]); setDraft(preview.design); redo([]); compare(undefined);
      }}>Use this version as my draft</button>}</div>}
    <div className={s.workspace}>
      <div className={s.canvas + " glass-card"}>
        <Canvas {...editing}/>
      </div>
      <aside className={s.panel + " glass-card"}>
        {!preview && !stored(stage) && <>
          {stage === "changes" && changeNote && <p className={s.feedback}><strong>{changeNote.actor} requested changes</strong>{changeNote.note}</p>}
          {stage === "review" && current?.note && <p className={s.feedback}><strong>{current.actor} wrote</strong>{current.note}</p>}
          <form className={s.ask} onSubmit={e => {e.preventDefault(); askSage();}}>
            {current && <select className={s.adapt} aria-label="What should Sage do?" value={adapt} onChange={e => setAdapt(e.target.value as Kind | "")}>
              <option value="">{frozen ? "Check this design" : "Edit this design"}</option>
              {kinds.filter(k => k !== design.kind).map(k => <option key={k} value={k}>Adapt to {formats[k].toLowerCase()}</option>)}
            </select>}
            <textarea rows={2} aria-label="Ask Sage" value={request} maxLength={2000} placeholder={adapt ? "Optional direction for the new draft…" : frozen ? "Ask Sage to check this design…" : "Tell Sage what to create or change…"} onChange={e => ask(e.target.value)}/>
            <button className={s.secondary} disabled={busy || (!request.trim() && !adapt)}><Sparkles size={15}/>{dirty ? "Save & ask Sage" : adapt ? "Create with Sage" : "Ask Sage"}</button>
          </form>
        </>}
        <div className={s.row}><h2>{formats[design.kind]}</h2>
          {!current ? <select aria-label="Brand" disabled={locked} value={draft.brand} onChange={async e => {
            const brand = e.target.value as Brand;
            if (draft.kind === "website" && dirty && !await confirmation.ask("brand")) return;
            edit(draft.kind === "website" ? starter("website", brand) : draft.kind==="email"?{brand,
              alternates:undefined,blocks:draft.blocks.map(b=>({...b,treatment:undefined})),
              sassyCampaign:brand==="Sassy" && draft.emailEngine==="react"?"character":undefined,
              niCampaign:brand==="NI" && draft.emailEngine==="react"?"seasonal":undefined}:{brand});
          }}>
            <option value="NI">Natural Inspirations</option><option value="Sassy">Sassy+Co</option>
          </select> : <small>{brands[design.brand]}</small>}
        </div>
        <Inspector {...editing}/>
        {design.socialMode && design.blocks.length>0 && <button className={s.secondary} type="button" disabled={busy}
          onClick={()=>void run(async()=>{
            const {image}=await studio<{image:string}>("",{action:"renderSlide",index:selected,design:{...design,name:design.name||"Social draft"}});
            const a=document.createElement("a");
            a.href=image;
            a.download=design.brand+"-"+(design.socialMode==="reel"?"shot":"slide")+"-"+(selected+1)+".jpg";
            a.click();
          })}>Download {design.socialMode==="reel"?"storyboard frame":"slide"} {selected+1} · JPG</button>}
        {design.kind==="blog" && <div className={s.row}>
          {(["Markdown","HTML"] as const).map(format=><button type="button" key={format} className={s.textLink}
            onClick={()=>{
              const md=format==="Markdown";
              const url=URL.createObjectURL(new Blob([md?blogMarkdown(design):blogHtml(design)],{type:md?"text/markdown":"text/html"}));
              const a=document.createElement("a");
              a.download=(articleSlug(design)||"article")+(md?".md":".html");
              a.href=url;
              a.click();
              setTimeout(()=>URL.revokeObjectURL(url),30000);
            }}>Download {format}</button>)}
        </div>}
        {dIsImage && !preview && !stored(stage) && <>
          <button className={s.secondary} disabled={busy || !design.blocks.length || !design.copy.trim()}
            onClick={() => void run(async () => {
              const { images } = await listImages();
              const picked = new Set(design.blocks.map(b => images.find(i => i.url === b.image)?.path ?? ""));
              if (picked.has("")) throw new Error("Choose a current reference from the Image Library.");
              generate({ images, picked });
            })}>Review in Higgsfield <ArrowRight size={16}/></button>
          <Link href="/marketing/ai-images" target="_blank" className={s.textLink}>Review generated photos</Link>
          <p className={s.muted}>Approval covers the brief. Choose AI Images in any Studio photo picker to review and use a result.</p>
        </>}
        {!preview && !stored(stage) && <section className={s.review} ref={review} tabIndex={-1}>
          <h3>Review</h3>
          {design.socialMode && <div className={s.niChecks}>
            <strong>{design.socialMode==="reel"?"Storyboard":design.blocks.length>1?"Carousel":"Single post"} · {disclosure(design)}</strong>
            {socialTips(design).map(tip=><p key={tip}>{tip}</p>)}
            {socialHandoff(design) && <small>{socialHandoff(design)}</small>}
            {stage==="review" && reviewer && needsCheck && <label><input type="checkbox" checked={checkedVersion===versionKey}
              onChange={e=>checkVersion(e.target.checked?versionKey:"")}/> I checked the photo origins, crop and product labels against the originals.</label>}
          </div>}
          {design.article && <div className={s.niChecks}>
            <strong>{design.brand==="NI"?"Natural Inspirations journal":"Sassy+Co blog"} · {articleStats(design).words} words</strong>
            {articleStats(design).warnings.map(w=><p key={w}>{w}</p>)}
            {design.article.checks && <p>{design.article.checks}</p>}
            <small>Confirm facts, photo descriptions and links before approval. The next step creates a separate draft in Blog Posts.</small>
            {!frozen && <button type="button" className={s.textLink} onClick={()=>comment(note || "For Brooke · Please review the article, sources, cover and links on desktop and phone.")}>Add a review note for Brooke</button>}
          </div>}
          {(isNi(design)||isSassy(design)) && <div className={s.niChecks}>
            <strong>{design.brand} · {design.niCampaign??design.sassyCampaign}</strong>
            {[...niWarnings(design),...sassyWarnings(design)].map(w=><p key={w}>{w}</p>)}
            {current?.sage && current.note && <p>Sage · {current.note}</p>}
            {stage!=="approved" && <small>Studio checks photos, shop links, stock and product prices at review. Confirm the offer, address and phone preview before approval.</small>}
            {!frozen && <button type="button" className={s.textLink} onClick={()=>comment(note || "For Brooke · Please review the copy, photography and shopping links on desktop and phone.")}>Add a review note for Brooke</button>}
          </div>}
          {stage !== "approved" && (!frozen || reviewer) && <Text label="Note for the team" rows={2} max={1500} value={note} change={comment}/>}
          {!frozen && <>
            {problem && <small>{problem}</small>}
            <button disabled={busy || !!problem} className={s.primary} onClick={() => void run(async () => {
              if(!await confirmation.ask("submit"))return;
              const v = dirty || !current ? await save("save") : current;
              const submitted = await studio<Version>("", { id: v.id, revision: v.revision, action: "submit", note });
              setView(old => ({ current: submitted, history: [submitted, ...(old?.history ?? [])] })); comment("");
            })}>Request review <ArrowRight size={16}/></button>
          </>}
          {stage === "review" && (reviewer ? <>
            <button className={s.primary} disabled={busy || (needsCheck && checkedVersion!==versionKey)} onClick={() => void run(async () => { if(await confirmation.ask("approve"))await save("approve"); })}><Check size={16}/> Approve this version</button>
            <button className={s.secondary} disabled={busy || !note.trim()} onClick={() => void run(async () => { if(await confirmation.ask("changes"))await save("changes"); })}>Request changes with note</button>
          </> : <small>Waiting for an owner or admin to review this version.</small>)}
          {stage === "approved" && current && <>
            <p className={s.muted}>Approved by {current.actor} · {time(current.at)}{current.note && " · " + current.note}</p>
            {!dIsImage && !socialHandoff(design) && <>
              <small>{design.kind === "email" && design.emailEngine === "react" ? "Create a React Email HTML draft in Templates. Visual edits stay in Studio." : design.kind === "website" ? "Copy this section to the current Website draft." : "Create an editable copy in " +
                ({ email:"Email Templates", blog:"Blog Posts", social:"Social Media" } as Record<string,string>)[design.kind] + "."} Nothing goes live here.</small>
              {href ? <Link href={href} className={s.primary}>Open draft <ArrowRight size={16}/></Link> :
                <button className={s.primary} disabled={busy} onClick={() => void run(async () => {
                  if(!await confirmation.ask("transfer"))return;
                  const result = await studio<{href: string}>("", {action:"transfer", id: current.id, revision:current.revision}); link(result.href);
                })}>{design.kind === "website" ? "Copy to Website draft" : "Create draft copy"}</button>}
            </>}
          </>}
          {frozen && <button className={s.secondary} disabled={busy} onClick={() => {
            void run(async () => { if(await confirmation.ask("reopen"))await save("reopen"); });
          }}>Reopen for editing</button>}
        </section>}
      </aside>
    </div>
    {picking !== null && <Library reference={dIsImage} choose={choose} close={() => library(null)}/>}
    {generation && <HiggsfieldStudio {...generation} initial={{ title: draft.name, prompt: draft.copy, ratio: draft.ratio, count: draft.imageCount }} close={() => generate(undefined)} />}
  </div>;
}
