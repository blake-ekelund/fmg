"use client";

import { useState } from "react";
import { listImages } from "@/components/image-library/api";
import type { LibraryImage } from "@/components/image-library/types";
import { isReference } from "@/lib/images/higgsfield";
import HiggsfieldStudio from "@/components/image-library/HiggsfieldStudio";
import type { PhotoPlan } from "@/lib/assistant/work";

export default function ReviewPhoto({plan}:{plan:PhotoPlan}){
  const [data,show]=useState<{images:LibraryImage[];picked:Set<string>}>();
  const [busy,setBusy]=useState(false);
  const [error,fail]=useState("");
  const [saved,done]=useState(false);
  async function review(){
    setBusy(true);fail("");
    try{
      const {images}=await listImages();
      const picked=new Set(plan.refs.map(url=>images.find(img=>img.url===url && img.source!=="unsplash" && isReference(img.path))?.path??""));
      if(picked.has(""))throw new Error("This reference changed. Ask Sage for a current product photo.");
      show({images,picked});
    }catch(e){fail(e instanceof Error?e.message:"Could not load the Image Library.")}
    finally{setBusy(false)}
  }
  return <div className="grid justify-items-start gap-2 py-2 text-sm text-ink">
    {saved?<a href="/marketing/ai-images" target="_blank" rel="noreferrer">Open AI Images ↗</a>:
      <button className="glass-btn glass-btn-primary" type="button" onClick={review} disabled={busy}>{busy?"Checking references…":"Review one image in Higgsfield"}</button>}
    <small>{saved?"Move the selected photo to the Image Library before using it in Studio.":"Generation uses credits only when you confirm in Higgsfield."}</small>
    {error && <p role="alert">{error}</p>}
    {data && <HiggsfieldStudio {...data} initial={{title:plan.title,prompt:plan.prompt,ratio:plan.ratio,count:1}}
      onArchived={()=>done(true)} close={()=>show(undefined)}/>}
  </div>;
}
