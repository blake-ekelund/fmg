"use client";

import {createContext,useContext,useEffect} from "react";
import type {AppView} from "@/lib/assistant/work";

export const SageApp=createContext<{view:AppView;paused:boolean}|undefined>(undefined);
export const useSageApp=()=>useContext(SageApp);

// The same controlled input and filters as a person uses in the app.
// No route changes, saved filters or synthetic document events.
export function useSageSearch(app:"Products"|"Image Library",query:string,change:(q:string)=>void){
  const live=useSageApp();
  const target=live?.view.app===app?live.view.query:undefined;
  useEffect(()=>{
    if(target===undefined || live?.paused || query===target)return;
    const handle=setTimeout(()=>{
      const next=target.startsWith(query)?target.slice(0,query.length+1):"";
      change(next);
    },Math.min(64,1800/Math.max(1,target.length)));
    return ()=>clearTimeout(handle);
  },[change,target,query,live?.paused]);
  const matches=live?.view.app===app?live.view.items:undefined;
  return {active:target!==undefined,ready:query===target,matches};
}
