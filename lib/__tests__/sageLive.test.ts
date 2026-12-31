import {describe,it,vi,expect} from "vitest";
import {controlled,LiveControl,type Gate} from "@/lib/assistant/live";
import {work} from "@/lib/assistant/work";
import {EmailStream} from "@/lib/studio/emailStream";

const gate:Gate={id:"unique",t:"gate",point:"save"};
const ready=()=>work({kind:"step",step:{key:"write",label:"Saving",status:"running",beforeSave:true}});
describe("Sage live control",()=>{
  it("holds the next write, ignores stale timers and releases it just once",()=>{
    const answer=vi.fn(async()=>{});
    const c=new LiveControl(answer,()=>{});
    c.receive(gate);c.tick(4200,gate.id);c.hold(true);c.tick(15000,gate.id);
    expect(c.state.remaining).toBe(3800);
    c.advance(gate.id);
    c.hold(false);c.tick(9000,"old");
    expect(answer).not.toHaveBeenCalled();
    c.tick(3800,gate.id);c.advance(gate.id);
    expect(answer).toHaveBeenCalledTimes(1);expect(answer).toHaveBeenCalledWith(gate.id,"continue");
    expect(c.stop()).toBe(false);
  });
  it("stops in the middle of a request before a gate even arrives",()=>{
    const answer=vi.fn(async()=>{});
    const c=new LiveControl(answer,()=>{});
    expect(c.stop()).toBe(true);
    expect(c.signal.signal.aborted).toBe(true);
    c.receive(gate);c.tick(9999,gate.id);
    expect(answer).not.toHaveBeenCalled();
  });
  it("redirects while a save is pending without leaving an active timer",()=>{
    const answer=vi.fn(async()=>{});
    const c=new LiveControl(answer,()=>{});
    c.receive(gate);c.tick(7900,gate.id);c.stop();c.tick(500,gate.id);
    expect(answer).toHaveBeenCalledTimes(1);expect(answer).toHaveBeenCalledWith(gate.id,"stop");
  });
  it("fails closed if the browser disconnects after acknowledgement",async()=>{
    const abort=new AbortController(),write=vi.fn(),close=vi.fn(async()=>{});
    async function* events(){yield ready();write()}
    const run=controlled(events(),{open:async()=>"unique",close,wait:async()=>{abort.abort();return true}},abort.signal);
    for await(const e of run)expect(e).toBeDefined();
    expect(write).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledWith("unique");
  });
  it("closes the server checkpoint when the event stream is dropped",async()=>{
    const write=vi.fn(),close=vi.fn(async()=>{});
    async function* events(){yield ready();write()}
    const run=controlled(events(),{open:async()=>"unique",close,wait:async()=>true},new AbortController().signal);
    for await(const e of run)if(e.t==="gate")break;
    expect(write).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledWith("unique");
  });
  it("streams real caption fragments and excludes raw tool payload and brief",()=>{
    const reader=new EmailStream(true,true);
    const part=reader.push('{"action":"create","design":{"kind":"social","brand":"NI","name":"Pear","socialMode":"feed","brief":"private","copy":"A new');
    expect(part.at(-1)?.copy).toBe("A new");
    expect(JSON.stringify(part)).not.toContain("private");
    expect(reader.push(' bottle at the sink').at(-1)?.copy).toBe("A new bottle at the sink");
  });
});
