import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/chat/route";
import { boardRequest, canReadRoom, membersFor, mergeMessages, type ChatMessage } from "@/lib/chat";
import { canOpenPath } from "@/components/navConfig";

const { auth, from, rpc, generate } = vi.hoisted(() => ({ auth: vi.fn(), from: vi.fn(), rpc: vi.fn(), generate: vi.fn() }));
vi.mock("@/lib/email/server-auth", () => ({requireInternalUser: auth}));
vi.mock("@/lib/supabaseServer", () => ({supabaseServer: {from, rpc}}));
vi.mock("@anthropic-ai/sdk", () => ({ default: class { beta = { messages: {create: generate} }; } }));
vi.mock("@/lib/assistant/brain", () => ({brainReference: async () => "Approved brand guidance"}));

const [a,b,c,d,roomId,key] = [1,2,3,4,5,6].map(n => "823b5d23-7a41-433f-aa67-cbc2d2c5bba" + n);
const people = [a,b,c,d];
const url = "https://fmg.example/api/chat";
const send = (action: string, values: Record<string,unknown> = {}) => POST(new Request(url, {
  method:"POST", body:JSON.stringify({action, room:roomId, requestId:key, ...values}),
}));
const get = (params: string) => GET(new Request(url + "?" + params));
const room = (kind: string) => ({id:roomId, title:"Board", members:[a,b], kind});

function query(data: unknown, error: unknown = null) {
  const result = {data,error};
  return {
    ...result, select:vi.fn().mockReturnThis(), eq:vi.fn().mockReturnThis(), gt:vi.fn().mockReturnThis(),
    lt:vi.fn().mockReturnThis(), in:vi.fn().mockReturnThis(), order:vi.fn().mockReturnThis(), range:vi.fn().mockReturnThis(),
    limit:vi.fn().mockReturnThis(), insert:vi.fn().mockReturnThis(), update:vi.fn().mockReturnThis(), contains:vi.fn().mockReturnThis(),
    single:vi.fn().mockResolvedValue(result), maybeSingle:vi.fn().mockResolvedValue(result),
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  auth.mockResolvedValue({access:"owner",id:a});
});

describe("role and conversation boundaries", () => {
  it("gives staff access without exposing chat to external users", async () => {
    for (const role of ["owner","admin","user","sales","operations","marketing"] as const) {
      expect(canOpenPath(role,"/chat")).toBe(true);
      expect(canOpenPath(role,"/customer-service")).toBe(true);
    }
    for (const who of [null,{access:"rep"},{access:"investor"},{access:null}]) {
      auth.mockResolvedValue(who);
      expect((await get("tickets=1")).status).toBe(403);
      expect((await send("inbox")).status).toBe(403);
    }
    expect(from).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });
  it("normalizes private membership and only accepts existing staff", () => {
    expect(membersFor("direct",b,[a,b],people)).toEqual([a,b]);
    expect(membersFor("direct",a,[a],people)).toBeNull();
    expect(membersFor("direct",a,[b,c],people)).toBeNull();
    expect(membersFor("group",a,[b,b],people)).toBeNull();
    expect(membersFor("group",a,[b,c],people)).toEqual([a,b,c]);
    expect(membersFor("group",a,[b,key],people)).toBeNull();
    expect(membersFor("board",a,[b],people)).toBeNull();
    expect(canReadRoom({kind:"board",members:[]},d)).toBe(true);
  });
  it("an owner cannot use another person's room id to read, write or request a draft", async () => {
    auth.mockResolvedValue({access:"owner",id:c});
    from.mockImplementation(() => query(room("direct")));
    expect((await get("room="+roomId)).status).toBe(403);
    expect((await send("send",{body:"test",author:a})).status).toBe(403);
    expect((await send("preview",{body:"test"})).status).toBe(403);
    expect(from.mock.calls.every(([name])=>name === "fmg_chat_rooms")).toBe(true);
    expect(generate).not.toHaveBeenCalled();
  });
  it("inbox cannot be switched by supplying an actor", async () => {
    rpc.mockResolvedValue({data:{}});
    await send("inbox",{actor:b,readRoom:roomId,readId:12});
    expect(rpc).toHaveBeenCalledWith("fmg_chat_inbox",{p_actor:a,p_read_room:roomId,p_read_id:12});
  });
  it("reuses the same direct conversation on simultaneous starts", async () => {
    rpc.mockResolvedValue({data:{people:people.map(id=>({id}))}});
    const existing = query({id:roomId});
    from.mockReturnValueOnce(query(null,{code:"23505"})).mockReturnValueOnce(existing);
    const response = await send("create",{kind:"direct",members:[b]});
    expect(await response.json()).toEqual({id:roomId});
    expect(existing.contains).toHaveBeenCalledWith("members",[a,b]);
  });
  it("always stores the real author and ignores attempts to impersonate Sage", async () => {
    const insert = query({id:9});
    from.mockReturnValueOnce(query(room("board"))).mockReturnValueOnce(insert);
    expect((await send("send",{body:"hello",author:b,sage:true})).status).toBe(200);
    expect(insert.insert).toHaveBeenCalledWith(expect.objectContaining({author:a,sage:false,body:"hello"}));
  });
  it("rejects a reply referring to a different conversation", async () => {
    const parent = query(null);
    from.mockReturnValueOnce(query(room("direct"))).mockReturnValueOnce(parent);
    expect((await send("send",{replyTo:23,body:"hello"})).status).toBe(400);
    expect(parent.eq).toHaveBeenCalledWith("room_id",roomId);
    expect(parent.insert).not.toHaveBeenCalled();
  });
  it("merges overlapping history and live messages once", () => {
    const m = (id: number) => ({id} as ChatMessage);
    expect(mergeMessages([m(4),m(5)],[m(3),m(4)]).map(x=>x.id)).toEqual([3,4,5]);
  });
});

describe("Sage comments and support visibility", () => {
  it("only recognizes a deliberate leading mention", () => {
    expect(boardRequest("@Sage, draft this")).toBe(true);
    expect(boardRequest("Thanks @Sage")).toBe(false);
    expect(boardRequest("@sagebrush")).toBe(false);
  });
  it("even a participant cannot ask Sage into a private room", async () => {
    from.mockImplementation(() => query(room("group")));
    expect((await send("preview",{body:"hello"})).status).toBe(403);
    expect((await send("postSage")).status).toBe(403);
    expect(generate).not.toHaveBeenCalled();
  });
  it("drafts a bounded board preview without posting or accessing private messages", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY","test-only");
    try {
      rpc.mockResolvedValue({data:key});
      generate.mockResolvedValue({stop_reason:"end_turn",content:[{type:"text",text:"Suggested reply"}]});
      const posts = query([{id:1,body:"board message",sage:false}]);
      const previews = query({id:key});
      from.mockReturnValueOnce(query(room("board"))).mockReturnValueOnce(posts).mockReturnValueOnce(previews);
      expect(await (await send("preview",{body:"Suggest a caption"})).json()).toEqual({id:key,body:"Suggested reply"});
      expect(posts.eq).toHaveBeenCalledWith("room_id",roomId);
      expect(posts.limit).toHaveBeenCalledWith(15);
      expect(posts.insert).not.toHaveBeenCalled();
      expect(generate.mock.calls[0][0].tools).toBeUndefined();
      expect(previews.update).toHaveBeenCalledWith({body:"Suggested reply"});
    } finally { vi.unstubAllEnvs(); }
  });
  it("publishes only the server draft for this requester and board", async () => {
    const previews = query({body:"Original",reply_to:null});
    const insert = query({id:1});
    from.mockReturnValueOnce(query(room("board"))).mockReturnValueOnce(previews).mockReturnValueOnce(insert);
    expect((await send("postSage",{body:"Forged"})).status).toBe(200);
    expect(previews.eq).toHaveBeenCalledWith("person",a);
    expect(previews.eq).toHaveBeenCalledWith("room_id",roomId);
    expect(previews.gt).toHaveBeenCalledOnce();
    expect(insert.insert).toHaveBeenCalledWith(expect.objectContaining({body:"Original",sage:true,author:a}));
  });
  it("refuses expired or unauthorized previews", async () => {
    from.mockReturnValueOnce(query(room("board"))).mockReturnValueOnce(query(null));
    expect((await send("postSage")).status).toBe(410);
    expect(from).toHaveBeenCalledTimes(2);
  });
  it("uses the existing ticket ids for all open statuses without filtering by agent or brand", async () => {
    const rows = query([{id:a,status:"bot"},{id:b,status:"human"},{id:b,status:"human"}]);
    from.mockReturnValue(rows);
    const {tickets} = await (await get("tickets=1")).json();
    expect(tickets).toHaveLength(2);
    expect(from).toHaveBeenCalledWith("support_conversations");
    expect(rows.in).toHaveBeenCalledWith("status",["needs_human","human","bot"]);
    expect(rows.eq).not.toHaveBeenCalled();
    expect(rows.insert).not.toHaveBeenCalled();
  });
});
