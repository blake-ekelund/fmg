import type { WorkEvent, WorkUpdate } from "./work";

export type LivePoint="skill"|"search"|"results"|"draft"|"save";
export type Gate={t:"gate";id:string;point:LivePoint};
export type Decision="continue"|"stop";

export function pointOf(change:WorkUpdate):LivePoint|undefined{
  if(change.kind==="preview" && change.existing)return "draft";
  if(change.kind!=="step")return;
  const s=change.step;
  if(s.beforeSave)return "save";
  if(s.search)return "search";
  if(s.view?.app==="Brain")return "skill";
  if(s.view?.app==="Products" || s.view?.app==="Image Library")return "results";
}
export interface Checkpoints{
  open:()=>Promise<string>;
  wait:(id:string)=>Promise<boolean>;
  close:(id:string)=>Promise<void>;
}

// Do not ask the generator for its next event until the actual app has
// acknowledged this one. In particular the write stays *after* the save gate.
export async function* controlled<T extends WorkEvent | {t:Exclude<string,"work">}>(
  source:AsyncIterable<T>,steps:Checkpoints,signal:AbortSignal
):AsyncGenerator<T|Gate|WorkEvent>{
  for await(const event of source){
    if(signal.aborted)return;
    yield event;
    if(event.t!=="work")continue;
    const point=pointOf((event as WorkEvent).v);
    if(!point)continue;
    let id="";
    let proceed=false;
    try{
      id=await steps.open();
      yield {t:"gate",point,id};
      proceed=await steps.wait(id);
    }finally{
      if(id)await steps.close(id).catch(()=>{});
    }
    if(!proceed || signal.aborted){
      yield {t:"work",v:{kind:"end",result:"cancelled"}};
      return;
    }
  }
}

export const readingMs:Record<LivePoint,number>={skill:3250,search:900,results:2400,draft:3000,save:8000};

// One in-flight handoff per run. The final handoff cannot be undone once sent.
export class LiveControl{
  signal=new AbortController();
  private gate?:Gate;
  private remaining=0;
  private paused=false;
  private committing=false;
  private stopped=false;
  constructor(private decide:(id:string,decision:Decision)=>Promise<void>,private changed:()=>void){}
  get state(){return {gate:this.gate,remaining:this.remaining,paused:this.paused,committing:this.committing,stopped:this.stopped}}
  hold(value:boolean){
    if(this.stopped || this.committing)return;
    this.paused=value;
    this.changed();
  }
  receive(gate:Gate){
    if(this.stopped || this.committing)return;
    this.gate=gate;
    this.remaining=readingMs[gate.point];
    this.changed();
  }
  tick(elapsed:number,id:string){
    if(this.paused || this.stopped || !this.gate || id!==this.gate.id)return;
    this.remaining=Math.max(0,this.remaining-elapsed);
    if(!this.remaining)this.advance(id);
  }
  advance(id:string){
    if(this.stopped || this.paused || !this.gate || this.gate.id!==id)return;
    this.committing=this.gate.point==="save";
    this.gate=undefined;
    this.changed();
    void this.decide(id,"continue").catch(()=>{
      if(this.stopped)return;
      this.stopped=true;
      this.changed();
      this.signal.abort();
    });
  }
  stop(){
    if(this.stopped || this.committing)return false;
    this.stopped=true;
    if(this.gate)void this.decide(this.gate.id,"stop").catch(()=>{});
    this.gate=undefined;
    this.signal.abort();
    this.changed();
    return true;
  }
}
