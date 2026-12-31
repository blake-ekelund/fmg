"use client";

import { useEffect, type RefObject } from "react";
import { visibleInFeed, type ChatMessage, type Room } from "@/lib/chat";
import { useTeamChat } from "./TeamChatProvider";

// A collapsed thread summary is navigation, not a visible message. Observe only
// rendered bubbles, including when a thread was opened from search or a link.
export function useReadReceipts(feed:RefObject<HTMLDivElement|null>,room:Room,items:ChatMessage[],enabled=true){
  const {refresh}=useTeamChat();
  const ids=room.unreadIds?.join(",")??"";
  useEffect(()=>{
    const root=feed.current;
    if(!enabled || !root || !ids || !items.length)return;
    const unread=new Set(ids.split(",").map(Number));
    let timer:ReturnType<typeof setTimeout>|undefined;
    let live=true;
    const targets=Array.from(root.querySelectorAll<HTMLElement>("[data-message]"))
      .filter(el=>unread.has(Number(el.dataset.message)));
    if(!targets.length)return;
    function check(){
      if(timer)clearTimeout(timer);
      if(!live || !document.hasFocus() || document.hidden)return;
      timer=setTimeout(async()=>{
        if(!root || !live || !document.hasFocus() || document.hidden)return;
        if(document.querySelector('dialog[open],[aria-modal="true"]:not([hidden])'))return;
        const frame=root.getBoundingClientRect();
        const visible=targets.filter(el=>el.isConnected &&
          visibleInFeed(el.getBoundingClientRect(),frame,innerWidth,innerHeight)).map(el=>Number(el.dataset.message)).slice(0,100);
        if(visible.length)await refresh(room.id,visible);
      },350);
    }
    const observer=new IntersectionObserver(check,{root,threshold:[0,0.5,1]});
    targets.forEach(el=>observer.observe(el));
    check();
    root.addEventListener("scroll",check,{passive:true});
    const retry=setInterval(check,15000);
    document.addEventListener("close",check,true);
    window.addEventListener("focus",check);
    document.addEventListener("visibilitychange",check);
    return ()=>{
      live=false;clearTimeout(timer);observer.disconnect();
      root.removeEventListener("scroll",check);
      clearInterval(retry);
      document.removeEventListener("close",check,true);
      window.removeEventListener("focus",check);
      document.removeEventListener("visibilitychange",check);
    };
  },[feed,room.id,ids,items,refresh,enabled]);
}
