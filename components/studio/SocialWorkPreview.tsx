"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { brands, slideFor, type Design } from "@/lib/studio/design";
import SlidePreview, { SlideFonts } from "@/components/marketing/social/SlidePreview";
import s from "@/components/sage/watch.module.css";

export function SocialWorkPreview({design:d}:{design:Design}){
  const [selected,setSelected]=useState<number>();
  const [facebook,toggle]=useState(false);
  const n=d.blocks.length;
  const index=Math.min(n-1,selected??n-1);
  const block=d.blocks[index];
  const caption=facebook?d.facebook:d.copy;
  return <div className={s.draft}>
    <div className={s.byline}>{brands[d.brand]} · {d.audience==="wholesale"?"Wholesale":d.audience==="both"?"D2C & wholesale":"D2C"} · {d.socialMode==="reel"?"Storyboard":n>1?"Carousel":"Feed"}</div>
    <div className={s.spread}>
      {block && <div className={s.photo}>
        <SlideFonts/>
        <div className={s.slide} role="img" aria-label={block.alt||block.text||"Slide "+(index+1)}>
          <SlidePreview slide={slideFor(block,index)} brand={d.brand} width={160} index={index+1} total={n}/>
        </div>
        {n>1 && <div className={s.arrows}>
          <button type="button" onClick={()=>setSelected(index-1)} disabled={index===0} aria-label="Previous slide"><ChevronLeft size={15}/></button>
          {index+1} / {n}
          <button type="button" onClick={()=>setSelected(index+1)} disabled={index>=n-1} aria-label="Next slide"><ChevronRight size={15}/></button>
        </div>}
      </div>}
      <div className={s.words}>
        <div role="group" aria-label="Caption" className={s.tabs}>
          <button type="button" aria-pressed={!facebook} onClick={()=>toggle(false)}>Instagram</button>
          <button type="button" aria-pressed={facebook} onClick={()=>toggle(true)}>Facebook</button>
        </div>
        <p>{caption||"No caption yet"}</p>
      </div>
    </div>
  </div>;
}
