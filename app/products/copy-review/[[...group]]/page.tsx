"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Check, Copy, ArrowLeft } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { productName } from "@/lib/productImageNames";
import { copySkillId } from "@/lib/assistant/productCopySkills";
import { channels, audienceFor, checkCopy, fieldLabels, plain, type Draft, type Facts, type Fields } from "@/lib/assistant/copyReview";

type Review={facts:Facts;drafts:Draft[];canEdit:boolean};
type Recent=Pick<Draft,"channel"|"part"|"approved_at"|"group_id">&{created_at:string};
const base="inline-flex min-h-[48px] items-center gap-2 rounded-xl px-4 py-2 text-[length:max(16px,1rem)] font-semibold disabled:opacity-50";
const secondary=base+" border border-line-strong bg-surface text-brand-800 hover:bg-brand-50";
const primary=base+" bg-brand-700 text-white hover:bg-brand-800";
const panel="rounded-2xl border border-line bg-surface p-4 shadow-card sm:p-6";
const input="mt-2 block w-full rounded-xl border border-line-strong bg-surface p-3 text-[length:max(18px,1.125rem)] leading-relaxed text-ink focus:outline-brand-600";
async function request<T>(query:string,body?:object):Promise<T>{
  const {data}=await supabaseBrowser().auth.getSession();
  if(!data.session)throw new Error("Sign in again to review this copy.");
  const response=await fetch("/api/products/copy-review"+query,{
    method:body?"POST":"GET",headers:{"Content-Type":"application/json",Authorization:"Bearer "+data.session.access_token},
    body:body?JSON.stringify(body):undefined,cache:"no-store",
  });
  const result=await response.json();
  if(!response.ok)throw new Error(result.error||"Could not open this draft.");
  return result;
}

function Version({initial,facts,canEdit}:{initial:Draft;facts:Facts;canEdit:boolean}){
  const [row,setRow]=useState(initial);
  const [fields,setFields]=useState(row.proposed);
  const [evidence,setEvidence]=useState("");
  const [confirm,setConfirm]=useState(false);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [error,setError]=useState("");
  const dirty=JSON.stringify(fields)!==JSON.stringify(row.proposed);
  const approved=!!row.approved_at;
  const store=row.channel==="shopper";
  const listing=row.channel==="faire"||row.channel==="markettime";
  const title=channels[row.channel];
  const action=store?"Approve and publish":"Approve "+(listing?title:title.toLowerCase())+" copy";
  const changes=(Object.keys(fields) as (keyof Fields)[]);
  const {errors,checks}=checkCopy(facts,row.channel,fields);
  const description=store?"This updates the shared storefront fields for "+row.part+". "+
    (facts.storefront_channel==="both"?"Both retail and wholesale visitors may see those fields. ":"Check the current storefront channel before publishing. ")+
    "No marketplace listing will be sent.":listing?"This sets the "+title+" description in FMG. Use the Marketplaces tab to review and send it separately. The suggested title stays here.":
    "This approves the text for handoff. It does not change a live page or send anything.";
  useEffect(()=>{
    if(!dirty)return;
    function warn(e:BeforeUnloadEvent){e.preventDefault();e.returnValue="";}
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  },[dirty]);
  async function submit(kind:"save"|"approve"){
    setBusy(true);setError("");setMessage("");setConfirm(false);
    try{
      const next=await request<Draft>("",{id:row.id,revision:row.revision,action:kind,channel:row.channel,
        ...(kind==="save"?{proposed:fields}:{evidence,confirm:true})});
      setRow(next);setFields(next.proposed);setEvidence("");
      setMessage(kind==="save"?"Draft saved. Review the saved wording before approval.":store?"Storefront fields updated.":"Approved for "+title+".");
    }catch(e){setError(e instanceof Error?e.message:"Please try again.");}finally{setBusy(false);}
  }
  async function copy(){
    try{await navigator.clipboard.writeText(changes.map(k=>fields[k]).join("\n\n"));setMessage("Copied to clipboard.");}
    catch{setError("Select the approved wording to copy it.");}
  }
  return <article className={panel+" space-y-5"} aria-label={title}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-2xl font-semibold text-brand-900">{title}</h2>
      <span className="font-semibold text-brand-800">{approved?(store?"Published":"Approved"):dirty?"Unsaved changes":"Draft for review"}</span>
    </div>
    <p className="text-[length:max(18px,1.125rem)] text-ink-secondary">{description}</p>
    {changes.map(k=><div key={k} className="grid min-w-0 gap-4 border-t border-line pt-4 lg:grid-cols-2">
      <div className="min-w-0"><h3 className="font-semibold">{fieldLabels[k]} · {store?"On file when drafted":"Previously approved"}</h3>
        <p className="mt-2 whitespace-pre-wrap text-[length:max(18px,1.125rem)] leading-relaxed text-ink-secondary">{plain(row.original[k])||"No earlier wording on file."}</p>
      </div>
      {approved || !canEdit?<div><h3 className="font-semibold">{fieldLabels[k]} · {approved?"Approved":"Proposed"}</h3>
        <p className="mt-2 whitespace-pre-wrap text-[length:max(18px,1.125rem)] leading-relaxed">{fields[k]}</p></div>:
        <label className="min-w-0 font-semibold">{fieldLabels[k]} · Proposed
          <textarea aria-label={fieldLabels[k]+" · Proposed"} className={input+" font-normal"} disabled={busy} maxLength={12000} rows={Math.min(14,Math.max(3,Math.ceil((fields[k]?.length??0)/48)+1))}
            value={fields[k]} onChange={e=>{setFields({...fields,[k]:e.target.value});setEvidence("");setError("");setMessage("");}}/>
        </label>}
    </div>)}
    {!approved && errors.length>0 && <ul className="list-disc space-y-1 pl-5 text-[length:max(18px,1.125rem)] text-critical">{errors.map(e=><li key={e}>{e}</li>)}</ul>}
    {!approved && checks.length>0 && <div className="rounded-xl bg-surface-muted p-4">
      <h3 className="text-[length:max(18px,1.125rem)] font-semibold">Confirm before approval</h3>
      <ul className="my-2 list-disc space-y-1 pl-5">{checks.map(q=><li key={q}>{q}</li>)}</ul>
      {canEdit && <label className="block font-medium">What did you check, and where?
        <textarea aria-label="What did you check, and where?" className={input} rows={2} disabled={busy||dirty} value={evidence} maxLength={1200} onChange={e=>setEvidence(e.target.value)}/>
      </label>}
    </div>}
    {approved && row.evidence && <p>Verified against {row.evidence}</p>}
    {error && <p role="alert" className="text-[length:max(18px,1.125rem)] text-critical">{error}</p>}
    {message && <p role="status" className="text-[length:max(18px,1.125rem)] font-medium text-positive">{message}</p>}
    <div className="flex flex-wrap items-center gap-3">
      {canEdit && !approved && (dirty?<><button className={primary} disabled={busy} onClick={()=>submit("save")}>Save changes</button>
        <button className={secondary} disabled={busy} onClick={()=>{setFields(row.proposed);setError("");}}>Undo edits</button></>:
        <button className={primary} disabled={busy || !!errors.length || (!!checks.length && evidence.trim().length<10)} onClick={()=>setConfirm(true)}><Check size={20}/>{action}</button>)}
      {approved && <button className={secondary} onClick={copy}><Copy size={18}/>Copy approved text</button>}
      <Link className="text-brand-800 underline" href={"/brain?skill="+copySkillId(facts.brand,audienceFor(row.channel))}>View writing skill</Link>
    </div>
    {confirm && <dialog aria-label={action} ref={node=>{if(node&&!node.open)node.showModal();}} onCancel={()=>setConfirm(false)}
      className="fixed inset-0 m-auto w-[min(94vw,500px)] space-y-4 rounded-2xl bg-surface p-6 text-ink shadow-xl backdrop:bg-black/40">
      <h3 className="text-2xl font-semibold">{action}?</h3>
      <p className="text-[length:max(18px,1.125rem)]">{description}</p>
      <p className="font-medium">{changes.map(k=>fieldLabels[k]).join(" · ")}</p>
      <div className="flex flex-wrap gap-2"><button className={secondary} onClick={()=>setConfirm(false)}>Keep reviewing</button>
        <button className={primary} disabled={busy} onClick={()=>submit("approve")}>{store?"Publish storefront copy":"Confirm approval"}</button></div>
    </dialog>}
  </article>;
}

export default function CopyReview(){
  const group=useParams<{group?:string[]}>().group?.[0];
  return <ReviewBody key={group??"list"} group={group}/>;
}
function ReviewBody({group}:{group?:string}){
  const [data,setData]=useState<Review|{recent:Recent[]}|null>(null);
  const [error,setError]=useState("");
  useEffect(()=>{
    let active=true;
    request<Review|{recent:Recent[]}>(group?"?group="+encodeURIComponent(group):"")
      .then(r=>{if(active){setData(r);setError("");}}).catch(e=>{if(active)setError(e.message);});
    return ()=>{active=false;};
  },[group]);
  if(error || !data)return <p role="status" className="p-7 text-[length:max(18px,1.125rem)]">{error||"Opening product copy…"}</p>;
  if("recent" in data)return <div className="mx-auto max-w-4xl space-y-4 p-5">
    <h1 className="text-3xl font-semibold text-brand-900">Product copy reviews</h1>
    <p className="text-[length:max(18px,1.125rem)]">Ask Sage for product copy by name or product number. Choose shoppers, wholesale or both.</p>
    {!data.recent.length && <p className={panel}>No recent drafts.</p>}
    {data.recent.map(r=><Link key={r.group_id+r.channel} href={"/products/copy-review/"+r.group_id} className={panel+" flex flex-wrap justify-between gap-3 text-[length:max(18px,1.125rem)]"}>
      <strong>{r.part} · {channels[r.channel]}</strong>
      <span>{new Date(r.created_at).toLocaleDateString()} · {r.approved_at?"Approved":"Needs review"}</span></Link>)}
  </div>;
  const {facts:f}=data;
  return <div className="mx-auto max-w-6xl space-y-5 p-4 text-[length:max(16px,1rem)] text-ink [overflow-wrap:anywhere] sm:p-7">
    <Link className={secondary} href="/products/copy-review"><ArrowLeft size={18}/>All reviews</Link>
    <div className={panel+" space-y-3"}>
      <p className="font-semibold text-brand-800">{f.brand==="NI"?"Natural Inspirations":"Sassy+Co"} · {f.part}</p>
      <h1 className="text-3xl font-semibold">{productName(f.display_name||f.product_name,f.fragrance,f.part)}</h1>
      <p className="text-[length:max(18px,1.125rem)]">When drafted · {f.size||"Size not listed"} · {f.msrp?"$"+f.msrp+" retail":"Retail price missing"} · {f.case_pack?"Pack of "+f.case_pack:"Pack unknown"} · Minimum {f.moq??"unknown"}</p>
      <details className="text-[length:max(18px,1.125rem)]"><summary className="cursor-pointer font-medium">Ingredients, fragrance and directions on file</summary>
        <p className="mt-2">{plain(f.copy.ingredients)||"No ingredients listed."}</p>
        <p className="mt-2">{Object.values(f.notes??{}).map(String).join(" · ")}</p>
        <p className="mt-2">{plain(f.copy.howToUse)||"No directions listed."}</p></details>
      <Link className="inline-block text-brand-800 underline" href={"/products/"+encodeURIComponent(f.part)}>Open product details</Link>
    </div>
    {data.drafts.map(row=><Version key={row.id} initial={row} facts={f} canEdit={data.canEdit}/>)}
  </div>;
}
