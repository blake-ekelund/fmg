import { useLayoutEffect, useRef, useState } from "react";
import { Archive, ArrowUpRight, Copy, ExternalLink, Link2, RotateCcw, Send, Trash2 } from "lucide-react";
import { stored, type Card, type RecordView, type Version } from "@/lib/studio/design";
import { message, studio } from "./api";
import { useStudioConfirm } from "./StudioConfirm";
import s from "./studio.module.css";

export type Placement = { card: Card; x: number; y: number };

export default function DesignMenu({card, x, y, close}: Placement & {close: (notice?: string) => void}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const {id, stage, name, revision, kind} = card;
  const confirmation=useStudioConfirm(card);
  const href = "/studio/" + id;
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    function place() {
      dialog.style.left = Math.max(6, Math.min(x, innerWidth - dialog.offsetWidth - 8)) + "px";
      dialog.style.top = Math.max(6, Math.min(y, innerHeight - dialog.offsetHeight - 8)) + "px";
    }
    const observer = new ResizeObserver(place);
    observer.observe(dialog);
    place();
    window.addEventListener("resize",place);
    return () => { observer.disconnect(); window.removeEventListener("resize",place); dialog.close(); };
  }, [x,y]);

  async function run(action: "copy" | "duplicate" | "archive" | "trash" | "restore" | "submit" | "transfer") {
    if (busy) return;
    if (action!=="copy" && !(await confirmation.ask(action)))return;
    setBusy(true);
    setError("");
    try {
      if (action === "copy") {
        await navigator.clipboard.writeText(new URL(href, location.href).href);
        close("Design link copied.");
      } else if (action === "duplicate") {
        const {current} = await studio<RecordView>("?id="+id);
        if (current.revision !== revision) throw new Error("Refresh designs before duplicating this version.");
        const copy = await studio<Version>("", {action:"save",design:{...current.design,name:("Copy of "+name).slice(0,120)}});
        location.assign("/studio/"+copy.id);
      } else if (action === "transfer") {
        const result = await studio<{href:string}>("",{action,id,revision});
        location.assign(result.href);
      } else {
        await studio("",{action,id,revision});
        close("“"+name+"” " + ({submit:"is in review.",trash:"moved to Trash.",archive:"was archived.",restore:"was restored to Draft."})[action]);
      }
    } catch (e) { setError(message(e)); setBusy(false); }
  }
  return <><dialog ref={ref} className={s.menu} aria-label={"Design actions for "+name} aria-busy={busy}
    onCancel={e=>{e.preventDefault(); if (!busy) close();}}
    onClick={e=>{if(e.target===e.currentTarget && !busy) close();}}
    onKeyDown={e=>{
      if (!["ArrowDown","ArrowUp","Home","End"].includes(e.key)) return;
      e.preventDefault();
      const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("a,button:enabled"));
      const i = buttons.indexOf(document.activeElement as HTMLElement);
      const next = e.key==="Home" ? 0 : e.key==="End" ? buttons.length-1 : i+(e.key==="ArrowDown"?1:-1);
      buttons[(next+buttons.length)%buttons.length]?.focus();
    }}>
    <strong>{name}</strong>
    {!busy && <a href={href}><ArrowUpRight size={16}/>Open design</a>}
    {stored(stage) ? <button disabled={busy} onClick={()=>run("restore")}><RotateCcw size={16}/>Restore as draft</button> : <>
      <button disabled={busy} onClick={()=>run("duplicate")}><Copy size={16}/>Duplicate</button>
      <button disabled={busy} onClick={()=>run("copy")}><Link2 size={16}/>Copy link</button>
      {(stage==="draft" || stage==="changes") && <button disabled={busy} onClick={()=>run("submit")}><Send size={16}/>Request review…</button>}
      {stage==="approved" && (kind==="image" ? !busy && <a href={href}><ExternalLink size={16}/>Review in Higgsfield…</a> :
        <button disabled={busy} onClick={()=>run("transfer")}><ExternalLink size={16}/>{kind==="email" ? "Open in Templates…" : "Publish…"}</button>)}
      <button disabled={busy} onClick={()=>run("archive")}><Archive size={16}/>Archive</button>
    </>}
    {stage!=="trash" && <button className={s.danger} disabled={busy} onClick={()=>run("trash")}><Trash2 size={16}/>Delete…</button>}
    {error && <p role="alert">{error}</p>}
  </dialog>{confirmation.modal}</>;
}
