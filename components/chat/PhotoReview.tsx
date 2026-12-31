"use client";

import {useEffect,useState} from "react";
import type {StudioState} from "@/lib/images/higgsfield";
import type {Project,Source} from "@/lib/chatProject";
import {chatFetch} from "./TeamChatProvider";
import {errorText,primary,secondary} from "./ui";
import Dialog from "./Dialog";

const endpoint="/api/images/higgsfield";
type Result={stage:string;batch?:{saved:number;failed:number}};

// A project owns one submission id. The existing Higgsfield API owns the
// connection, limit, reservation, resumption, and private AI Images results.
export default function PhotoReview({project,source,close}:{project:Project;source:Source;close:()=>void}){
  const [account,setAccount]=useState<StudioState|null>(null);
  const [status,setStatus]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const d=project.draft;
  const current=account?.personal || account?.team;
  const job=account?.job;
  const resume=job?.id===project.id;
  const remaining=current?current.limit-current.used:0;
  useEffect(()=>{
    let live=true;
    void chatFetch<StudioState>(endpoint).then(result=>{if(live)setAccount(result);})
      .catch(e=>{if(live)setError(errorText(e));});
    return ()=>{live=false;};
  },[]);
  async function generate(){
    if(!account || !current || busy || status || error || (job && !resume))return;
    setBusy(true);
    try{
      const state=resume?account:await chatFetch<StudioState>(endpoint,{
        action:"start",id:project.id,tag:current.tag,title:d.title,prompt:d.prompt,ratio:d.ratio,
        count:d.count,confirmedCount:d.count>1?d.count:undefined,photos:d.photos.map(path=>"media-kit:"+path),
      });
      if(state.job?.id!==project.id)throw new Error("Check AI Images for the existing request.");
      // Up to ten variations, submitted in groups of three. After submission
      // FMG's collector can finish the job with the browser closed.
      for(let i=0;i<6;i++){
        const result=await chatFetch<Result>(endpoint,{action:state.job.batch?"advanceBatch":"advance",id:project.id});
        if(result.stage==="poll" || result.stage==="ready"){
          setStatus("Submitted. Completed photos will appear in AI Images.");return;
        }
        if(result.stage==="archived"){setStatus("Saved to AI Images.");return;}
        if(result.stage==="finished" && result.batch){
          setStatus(result.batch.saved+" saved to AI Images · "+result.batch.failed+" failed.");return;
        }
        if(result.stage==="failed")throw new Error("Generation failed. Check Higgsfield.");
      }
      setStatus("Processing. Resume the request in AI Images.");
    }catch(e){setError(errorText(e)+" Check AI Images before retrying.");}
    finally{setBusy(false);}
  }
  return <Dialog title="Review in Higgsfield" close={close} busy={busy}>
    <div className="space-y-4 text-sm leading-6">
      <strong className="block">{d.title}</strong>
      <div className="flex flex-wrap gap-2">{d.photos.map(path=>
        // eslint-disable-next-line @next/next/no-img-element -- standard catalog reference
        <img key={path} src={source.refs.find(r=>r.path===path)?.url} alt="Selected reference" className="size-16 rounded-lg object-contain"/>)}</div>
      <p className="max-h-40 overflow-y-auto whitespace-pre-wrap">{d.prompt}</p>
      {error ? <p role="alert" className="text-critical">{error}</p> : status ? <p role="status">{status}</p> :
        !account ? <p>Checking the connection…</p> : !current || !account.ready ? <p>Connect Higgsfield in AI Images first.</p> :
        job && !resume ? <p>Complete the other pending request in AI Images first.</p> :
        resume ? <p>Continue the previously confirmed request using its original references and settings.</p> :
        <div className="rounded-xl bg-accent-50 p-3">
          <p>{current.scope==="team"?"FMG shared":"My connection"} · {remaining} daily slots remaining</p>
          <strong>{d.count} paid {d.ratio} {d.count===1?"image":"variations"} · Estimated ${(d.count/100).toFixed(2)} total</strong>
          <p>Higgsfield receives {d.photos.length} reference {d.photos.length===1?"photo":"photos"} and the image instructions. Confirm you can use the photos. One batch per project. Outputs stay in AI Images for review.</p>
        </div>}
      <div className="flex flex-wrap gap-2">
        <a className={secondary} href="/marketing/ai-images" target="_blank" rel="noreferrer">AI Images ↗</a>
        {!error && !status && account?.ready && current && (!job || resume) && <button className={primary} disabled={busy || (!resume && remaining<d.count)}
          onClick={generate}>{busy?"Submitting…":resume?"Resume saved request":remaining<d.count?"Not enough daily slots":"Generate "+d.count+(d.count===1?" image":" images")}</button>}
      </div>
    </div>
  </Dialog>;
}
