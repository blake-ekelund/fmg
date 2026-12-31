"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import type { AIGallery, AIPhoto } from "@/lib/images/higgsfield";
import type { LibraryImage } from "@/components/image-library/types";
import { studio, message } from "./api";
import { useStudioConfirm } from "./StudioConfirm";
import s from "./studio.module.css";

const endpoint = "/api/images/ai-library";
export default function GeneratedPhotos({choose, moving, pending}: {
  choose: (image: Pick<LibraryImage,"title"|"url"|"altText">) => void; moving: boolean; pending: (value: boolean) => void;
}) {
  const [page, go] = useState(0);
  const [gallery, show] = useState<AIGallery>();
  const [photo, review] = useState<AIPhoto>();
  const confirmation=useStudioConfirm({name:photo?.title||"AI image",kind:"image",cover:photo?.preview??undefined});
  const [loaded, ready] = useState(false);
  const [error, fail] = useState("");
  const [tick, refresh] = useState(0);
  useEffect(() => {
    let live = true;
    studio<AIGallery>("?page=" + page, undefined, endpoint).then(result => {
      if (live) show(result);
    }).catch(e => { if (live) fail(message(e)); });
    return () => { live = false; };
  }, [page, tick]);

  function reset(next: number) {
    fail(""); ready(false); review(undefined); show(undefined); go(next); refresh(n => n + 1);
  }
  async function move() {
    if (!photo || !loaded || moving) return;
    if(!await confirmation.ask("move"))return;
    pending(true); fail("");
    try {
      const result = await studio<{libraryPath?: string}>("", {action:"move",confirmed:true,id:photo.id}, endpoint);
      if (!result.libraryPath) throw new Error("Moved to the library. Reopen the photo picker to find it there.");
      const path = result.libraryPath;
      const url = supabase.storage.from("email-assets").getPublicUrl(path).data.publicUrl;
      // Only the public URL of a verified move may become part of a shared draft.
      choose({url, title:photo.title, altText:null});
    } catch (e) { fail(message(e)); }
    finally { pending(false); }
  }
  return <>
    {confirmation.modal}
    {error && <p role="alert" className={s.error}>{error} <button disabled={moving} onClick={() => reset(page)}>Refresh</button></p>}
    {photo ? <>
      {photo.preview && <img src={photo.preview} alt={photo.title} className={s.preview} onLoad={() => ready(true)}
        onError={() => { ready(false); fail("Could not load the photo for review."); }}/>}
      <h3>{photo.title}</h3>
      <p className={s.muted}>Check the packaging, label and colors. Moving this {photo.scope === "personal" ? "personal" : "team"} image
        removes it from AI Images and makes it available to the team and anyone with the file link.</p>
      <div className={s.row}>
        <button className={s.secondary} disabled={moving} onClick={() => { ready(false); review(undefined); fail(""); }}>Back</button>
        <button className={s.primary} disabled={!loaded || moving} onClick={() => void move()}>{moving ? "Moving…" : "Move to Image Library & use"}</button>
      </div>
    </> : gallery ? <>
      <div className={s.photos}>
        {gallery.images.map(p => <button key={p.id} disabled={!p.preview} onClick={() => review(p)}>
          {p.preview && <img src={p.preview} alt="" loading="lazy"/>}{p.title}
        </button>)}
      </div>
      {!gallery.images.length && <p>No images awaiting review.</p>}
      <div className={s.row}>
        {page > 0 && <button className={s.secondary} onClick={() => reset(page-1)}>Previous</button>}
        {gallery.hasMore && <button className={s.secondary} onClick={() => reset(page+1)}>Next</button>}
      </div>
    </> : !error && <p>Loading AI Images…</p>}
  </>;
}
