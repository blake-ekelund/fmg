import { describe, expect, it, vi, beforeEach } from "vitest";
import { GET, PUT } from "@/app/api/brain/route";
import { getNavForRole, canOpenPath } from "@/components/navConfig";
import { appDirectory } from "@/lib/appDirectory";
import { topics, type BrainRow } from "@/lib/assistant/brainTopics";
import { referenceText } from "@/lib/assistant/brain";

const { auth, from, insert } = vi.hoisted(() => ({
  auth: vi.fn(), from: vi.fn(), insert: vi.fn(),
}));
vi.mock("@/lib/email/server-auth", () => ({ requireInternalUser: auth }));
vi.mock("@/lib/supabaseServer", () => ({ supabaseServer: { from } }));

const url = "https://test.invalid/api/brain";
it("shows all six Studio skills from Sage with a separate approval scope per brand and format",()=>{
  const skills=topics.filter(t=>t.builtIn);
  expect(skills.map(s=>s.id)).toEqual(["ni-email","ni-blog","ni-social","sassy-email","sassy-blog","sassy-social"]);
  expect(skills.every(s=>s.starter==="" && s.section==="Skills" && s.builtIn!.length>1800)).toBe(true);
  expect(skills[1].builtIn).not.toContain("The cast is fixed");
  expect(skills[5].builtIn).not.toContain("NI SOCIAL •");
  const rows=[{topic:"sassy-blog",approved:"A private brand note"},{topic:"ni-email",approved:null}];
  const prompt=referenceText(rows);
  expect(prompt).toContain("Sassy+Co · Blog");
  expect(prompt).toContain("A private brand note");
  expect(prompt).not.toContain("STUDIO BLOGS");
  expect(referenceText(rows,{brand:"Sassy + Co"})).toBe("");
});
const starter = topics[0].starter;
const retired=["email-design","email-writing","social"];
it("groups the nine remaining skills and only reads active topics",()=>{
  const skills=topics.filter(t=>t.section==="Skills");
  expect(skills.map(t=>t.skillGroup)).toEqual([
    ...Array(3).fill("Natural Inspirations"),...Array(3).fill("Sassy+Co"),...Array(3).fill("Shared skills"),
  ]);
  expect(skills.filter(t=>!t.builtIn).map(t=>t.id)).toEqual(["photo","copy","catalog"]);
  expect(referenceText(retired.map(topic=>({topic,approved:"Old approved guidance"})))).toBe("");
  for(const brand of ["ni","sassy"]){
    const email=skills.find(t=>t.id===brand+"-email")?.builtIn;
    expect(email).toContain("ART DIRECTION AND MERCHANDISING");
    expect(email).toContain("With images blocked");
    const social=skills.find(t=>t.id===brand+"-social")?.builtIn;
    expect(social).toContain("one audience and one goal");
    expect(social).toContain("Check offer dates");
  }
});
const send = (action: string, content = starter, revision = 0) => PUT(new Request(url, {
  method: "PUT", body: JSON.stringify({ action, content, revision, topic: topics[0].id, approved: "forged" }),
}));

describe("parallel navigation", () => {
  it.each(["owner", "admin", "user", "sales", "operations", "marketing"] as const)("keeps %s navigation and access aligned", role => {
    for (const payments of [true, false]) {
      const sections = getNavForRole(role, payments);
      const roots = sections[0].items.map(i => i.href);
      const studio = ["owner", "admin", "marketing"].includes(role);
      const tail = ["/task-list", "/brain", "/apps", "/chat", ...(studio ? ["/studio"] : [])];
      expect(roots.slice(-tail.length)).toEqual(tail);
      expect(canOpenPath(role, "/studio")).toBe(studio);
      expect(canOpenPath(role, "/apps")).toBe(true);
      const paths = appDirectory(sections).flatMap(g => g.items.map(i => i.href));
      expect(paths).toEqual(sections.flatMap(s => s.items.map(i => i.href)).filter(p => p !== "/apps"));
      expect(paths.every(p => canOpenPath(role, p, payments))).toBe(true);
      expect(paths.includes("/accounting/amazon-payments")).toBe(payments && ["owner", "admin"].includes(role));
    }
  });
  it("does not surface hidden pages or roles", () => {
    for (const role of [null, "rep", "investor"] as const) {
      expect(canOpenPath(role, "/brain")).toBe(false);
      expect(canOpenPath(role, "/apps")).toBe(false);
    }
    expect(appDirectory(getNavForRole("operations"), "", "Higgsfield")).toEqual([]);
    expect(appDirectory(getNavForRole("marketing"), "Marketing", "higgsfield AI")[0].items[0].href).toBe("/marketing/ai-images");
    expect(appDirectory(getNavForRole("owner"), "", "reports")).toEqual([]);
  });
});

describe("shared draft lifecycle", () => {
  let row: BrainRow | null;
  beforeEach(() => {
    vi.resetAllMocks();
    row = null;
    auth.mockResolvedValue({ access: "owner", id: "real-staff-id" });
    from.mockImplementation((name: string) => name === "sage_brain_current" ? {
      select: () => ({ data: row ? [row] : [], eq: () => ({ maybeSingle: () => ({ data: row }) }) }),
    } : { insert });
    insert.mockImplementation((next: BrainRow) => ({ select: () => ({ single: () => {
      row = next;
      return { data: row };
    } }) }));
  });

  it.each(retired)("removes %s from Brain and rejects edits from stale clients", async topic=>{
    const result=await (await GET(new Request(url))).json();
    expect(result.pages.map((p:{id:string})=>p.id)).not.toContain(topic);
    expect((await PUT(new Request(url,{method:"PUT",body:JSON.stringify({
      topic,action:"draft",revision:0,content:"Old open tab",
    })}))).status).toBe(400);
    expect(insert).not.toHaveBeenCalled();
  });
  it("starts with reviewable, inactive topics and never trusts client approval fields", async () => {
    const result = await (await GET(new Request(url))).json();
    expect(result.pages).toHaveLength(topics.length);
    expect(result.pages.every((page: { current: unknown }) => !page.current)).toBe(true);
    auth.mockResolvedValue({ access: "marketing", id: "staff" });
    expect((await send("draft", "My edit")).status).toBe(200);
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ approved: null, actor: "staff" }));
    expect((await send("approve", "My edit", 1)).status).toBe(403);
    expect((await send("pause", "My edit", 1)).status).toBe(403);
  });
  it("keeps the owner-approved version through a staff edit and allows pausing", async () => {
    expect((await send("approve", "unseen text")).status).toBe(409);
    expect((await send("approve")).status).toBe(200);
    auth.mockResolvedValueOnce({ access: "admin", id: "admin" });
    expect((await send("draft", "New wording", 1)).status).toBe(200);
    expect(row).toMatchObject({ approved: starter, content: "New wording", revision: 2 });
    expect((await send("pause", "New wording", 2)).status).toBe(200);
    expect(row).toMatchObject({ approved: null, content: "New wording" });
  });
  it("rejects stale saves and conflicting simultaneous writes", async () => {
    expect((await send("draft", "Changed", 1)).status).toBe(409);
    expect(insert).not.toHaveBeenCalled();
    insert.mockReturnValueOnce({ select: () => ({ single: () => ({ error: { code: "23505" } }) }) });
    expect((await send("draft")).status).toBe(409);
  });
  it("denies non-staff and rejects malformed changes", async () => {
    auth.mockResolvedValueOnce(null).mockResolvedValueOnce({ access: "rep" });
    expect((await GET(new Request(url))).status).toBe(403);
    expect((await send("draft")).status).toBe(403);
    expect((await send("draft", "  ")).status).toBe(400);
    expect((await send("draft", "x".repeat(1801))).status).toBe(400);
    expect((await send("activate")).status).toBe(400);
    expect(from).not.toHaveBeenCalled();
  });
});

it("keeps drafts, other brands and unrelated skills out of a photo brief", () => {
  const rows = topics.map(t => ({ topic: t.id, approved: "approved-" + t.id + "." }));
  expect(referenceText([])).toBe("");
  expect(referenceText([{topic: "company", approved: null}])).toBe("");
  expect(referenceText(rows)).toContain("approved-ni-social.");
  expect(referenceText(rows)).toContain("approved-sassy-social.");
  const ni = referenceText(rows, { brand: "Natural Inspirations" });
  expect(ni).toContain("approved-ni.");
  expect(ni).toContain("approved-photo.");
  expect(ni).not.toContain("approved-sassy");
  expect(ni).not.toContain("approved-ni-social.");
  expect(referenceText(rows, { brand: "Sassy + Co" })).not.toContain("approved-ni.");
  expect(referenceText(rows, {})).not.toContain("approved-ni.");
});
