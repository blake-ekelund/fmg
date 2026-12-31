// One stream per assistant turn. An app supplies its own typed preview and
// renderer. Only send display fields, never tool payloads or model internals.
import type { Design } from "@/lib/studio/design";

export type WorkPreview = { app:"social"; design:Design };
export type AssetMatch={title:string;url?:string;part?:string};
export type PhotoPlan={title:string;prompt:string;ratio:"4:5"|"9:16";refs:string[]};
export type AppView=
  | {app:"Higgsfield";plan:PhotoPlan}
  | {app:"Brain";id:string;title:string;text:string;focus?:string}
  | {app:"Products"|"Image Library";query:string;items:AssetMatch[]}
  | {app:"Studio";design:Design;index:number;layer:"empty"|"photo"|"slide"|"instagram"|"facebook"|"complete"};
export type WorkStep = {
  search?:{app:"Products"|"Image Library";query:string};
  beforeSave?:boolean;
  view?:AppView;
  key:string;
  label:string;
  detail?:string;
  status:"running"|"done"|"attention"|"failed";
  rule?:string;
};
export type WorkResult = "input"|"review"|"saved"|"finished"|"failed"|"cancelled";
export type WorkUpdate =
  | {kind:"start"; title:string}
  | {kind:"step"; step:WorkStep}
  | {kind:"photo"; plan:PhotoPlan}
  | {kind:"preview"; preview:WorkPreview; existing?:boolean}
  | {kind:"end"; result:WorkResult; reviewId?:string};
export type WorkEvent = { t:"work"; v:WorkUpdate };
export type WorkState = {
  app?:AppView;
  plan?:PhotoPlan;
  title:string;
  steps:WorkStep[];
  preview?:WorkPreview;
  result?:WorkResult;
  reviewId?:string;
};

export const work=(v:WorkUpdate):WorkEvent=>({t:"work",v});
export function updateWork(previous:WorkState|undefined, change:WorkUpdate):WorkState|undefined{
  if(change.kind==="start")return {title:change.title,steps:[]};
  if(!previous || previous.result)return previous;
  if(change.kind==="photo")return {...previous,app:undefined,preview:undefined,plan:change.plan};
  if(change.kind==="preview")return {...previous,preview:change.preview,app:{app:"Studio",design:change.preview.design,
    layer:"complete",index:Math.max(0,change.preview.design.blocks.length-1)}};
  if(change.kind==="step"){
    const {search,view,beforeSave}=change.step;
    const app:AppView|undefined=search?{...search,items:[]}:beforeSave && previous.preview?
      {app:"Studio",design:previous.preview.design,index:0,layer:"complete"}:view??previous.app;
    const steps=previous.steps.filter(step=>step.key!==change.step.key);
    return {...previous,app,steps:[...steps.slice(-23),change.step]};
  }
  return {...previous,result:change.result,reviewId:change.reviewId,
    steps:previous.steps.map(step=>step.status==="running"?
      {...step,status:"attention",detail:"Stopped before completion."}:step)};
}

// A pause is an exclusive, read-only tool. Check the entire batch before
// executing anything, even if the provider bundled a write before the question.
export const askTool={
  name:"ask_for_input",
  description:"Only when blocked. Ask one short, necessary question and stop. Optional concise answer choices. Never request credentials or replace a confirmation card.",
  input_schema:{type:"object" as const,required:["question"],properties:{
    question:{type:"string",maxLength:280},choices:{type:"array",maxItems:4,items:{type:"string",maxLength:65}}
  }}
};
export function workQuestion(input:unknown){
  const data=input as {question?:unknown;choices?:unknown}|null;
  const clean=(s:unknown,n:number)=>typeof s==="string"?s.replace(/[\[\]|\r\n]/g," ").trim().slice(0,n):"";
  const question=clean(data?.question,280)||"What detail should I use to finish this draft?";
  const choices=Array.isArray(data?.choices)?[...new Set(data.choices.map(c=>clean(c,65)).filter(Boolean))].slice(0,4):[];
  return question+(choices.length?"\n[[next: "+choices.join(" | ")+"]]":"");
}

export function socialRequest(text:string){
  return /\b(?:social|instagram|facebook|reels?|carousels?|(?:ig|fb) (?:posts?|caption)|(?:ni|sassy) post|posts? for (?:ni|sassy|natural inspirations))\b/i.test(text);
}
export function watchSocial(history:{role:string;content:string}[]){
  const recent=history.filter(m=>m.role==="user").slice(-5).reverse();
  for(const {content} of recent){
    if(/\b(?:blogs?|newsletters?|emails?|tasks?|projects?|orders?|reports?|inventory|discount code|payments?|support tickets?|invoices?|customers?|catalog|product copy)\b/i.test(content) && !socialRequest(content))return false;
    if(socialRequest(content))return !/^(?:how (?:can|do)|where|why|what (?:is|are))\b/i.test(content.trim()) &&
      /\b(?:make|write|create|new|draft|design|build|put together|need|want|post|revise|edit|rewrite|update|caption|carousel|reel|adapt|prepare|generate|change)\b/i.test(content);
    if(!/^(?:yes|no|ok|ni\b|d2c\b|natural inspirations|sassy|go ahead|make|keep|use|try|more|less|switch|replace|show|change|edit|shorten|revise|update|continue|build|do it|instead|swap|add|remove|give|can (?:we|you) (?:make|use|change|add|keep))\b/i.test(content.trim()) &&
       (content.length>90 || /[?]/.test(content)))return false;
  }
  return false;
}
