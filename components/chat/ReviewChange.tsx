"use client";
import type { DirectReview } from "@/lib/assistant/direct";
import {primary,secondary} from "./ui";

function Value({value}:{value:unknown}){
  if(Array.isArray(value))return <ol className="list-decimal space-y-1 pl-5">{value.map((item,i)=><li key={i}><Value value={item}/></li>)}</ol>;
  if(value && typeof value==="object")return <dl className="space-y-1">
    {Object.entries(value).map(([key,v])=><div key={key}>
      <dt className="font-semibold capitalize text-brand-800">{key.replaceAll("_"," ")}</dt>
      <dd className="whitespace-pre-wrap pl-2 [overflow-wrap:anywhere]"><Value value={v}/></dd></div>)}
  </dl>;
  return <>{value===null?"None":typeof value==="boolean"?value?"Yes":"No":String(value)}</>;
}

export default function ReviewChange({label,review,disabled,working,choose}:{
  label:string;review:DirectReview;disabled:boolean;working:boolean;choose:(accept:boolean)=>void;
}){
  return <section className="w-full max-w-lg space-y-2 rounded-xl border border-line bg-surface p-3 text-sm">
    <strong className="text-brand-900">{label}</strong>
    <details open={!review.state && (review.details.design as {kind?:string}|undefined)?.kind!=="social"}>
      <summary className="cursor-pointer text-xs text-ink-muted">Review details</summary>
      <div className="my-2 max-h-56 overflow-y-auto rounded-lg bg-brand-50 p-3"><Value value={review.details}/></div>
    </details>
    {review.state?<p role="status" className={review.state==="failed"?"text-critical":"text-ink-secondary"}>{review.result}</p>:<>
      <p className="text-xs leading-5 text-ink-muted">This changes the destination app and may be visible to others. Review expires at {new Date(review.expires).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"})}.</p>
      <div className="flex flex-wrap gap-2">
        <button className={primary} disabled={disabled} onClick={()=>choose(true)}>{working?"Working…":label}</button>
        <button className={secondary} disabled={disabled} onClick={()=>choose(false)}>Cancel</button>
      </div>
    </>}
  </section>;
}
