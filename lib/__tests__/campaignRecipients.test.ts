import { beforeEach, describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";
import { GET } from "@/app/api/email/campaign-results/recipients/route";
import { datasetsForRole, runQuery } from "@/lib/assistant/dataCatalog";
import { suppressionSources } from "@/lib/email/unsubscribe";
import type { UnsentRecipient } from "@/lib/email/campaignRecipients";

const { from, auth } = vi.hoisted(() => ({ from: vi.fn(), auth: vi.fn() }));
vi.mock("@/lib/email/server-auth", () => ({ requireInternalUser: auth }));
vi.mock("@/lib/supabaseServer", () => ({ supabaseServer: { from } }));

const id = "8d10e556-4742-4f77-a822-d75301d84d6e";
const campaign = { id, subject_template: "Gift sets", brand: "both", campaign_date: "2026-12-28", is_test: false, status: "completed" };
const request = (extra = "") => new Request("https://example.test/api/email/campaign-results/recipients?campaign=" + id + extra);
function mockQuery(data: unknown, error: object | null = null) {
  const chain = () => vi.fn().mockReturnThis();
  return { data, error, select: chain(), order: chain(), limit: chain(), gt: chain(), eq: chain(),
    in: chain(), range: chain(), maybeSingle: chain(), count: Array.isArray(data) ? data.length : 1 };
}
const fixture: UnsentRecipient[] = Array.from({ length: 562 }, (_, i) => ({
  recipient_id: "10000000-0000-4000-b000-" + String(i).padStart(12, "0"),
  customer_name: i === 0 ? "=1+1" : "Customer " + i, customer_type: "wholesale", customer_ref: "00" + i,
  email: i < 28 ? "bad-" + i : i === 28 ? "Test@Example.org" : i === 29 ? "test@example.org" : i === 30 ? "shared@example.org" : null,
  status: i < 28 ? "failed" : "skipped", reason: i < 28 ? "Invalid recipient" : "Skipped",
  reason_source: "Send log", detail: i < 28 ? "Rejected 422" : "Skipped", also_sent: i > 30 ? null : i === 30,
}));

beforeEach(() => {
  vi.resetAllMocks();
  auth.mockResolvedValue({ id: "staff", access: "marketing" });
});

describe("Campaign Results", () => {
  it("requires the page permission in the API and in Sage", async () => {
    auth.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "staff", access: "sales" });
    expect((await GET(request())).status).toBe(401);
    expect((await GET(request("&format=xlsx"))).status).toBe(403);
    expect((await GET(request("&after=bad"))).status).toBe(400);
    expect(datasetsForRole("sales")).not.toContain("email_campaign_exceptions");
    expect(datasetsForRole("marketing")).toContain("email_campaign_exceptions");
    await expect(runQuery({ dataset: "email_campaign_exceptions" }, "sales", { maxRows: 10 })).rejects.toThrow();
    expect(from).not.toHaveBeenCalled();
  });

  it("queries one campaign through Sage in stable recipient order", async () => {
    const q = mockQuery(fixture.slice(0, 2));
    from.mockReturnValueOnce(q);
    const result = await runQuery({ dataset: "email_campaign_exceptions", columns: ["email", "status", "reason"],
      filters: [{ column: "campaign_id", op: "eq", value: id }] }, "owner", { maxRows: 10 });
    expect(result.rows).toHaveLength(2);
    expect(q.eq).toHaveBeenCalledWith("campaign_id", id);
    expect(q.order).toHaveBeenCalledWith("recipient_id", { ascending: true });
    expect(from).toHaveBeenCalledWith("email_campaign_exceptions");
  });

  it("pages without losing the first row after the cursor and refuses partial workbooks", async () => {
    const first = mockQuery(fixture.slice(0, 501));
    from.mockReturnValueOnce(mockQuery(campaign)).mockReturnValueOnce(first);
    const response = await GET(request());
    const body = await response.json();
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(body.rows).toHaveLength(500);
    expect(body.next).toEqual(fixture[499].recipient_id);
    expect(first.eq).toHaveBeenCalledWith("campaign_id", id);
    const second = mockQuery(fixture.slice(500));
    from.mockReturnValueOnce(mockQuery(campaign)).mockReturnValueOnce(second);
    const page = await (await GET(request("&after=" + body.next))).json();
    expect(second.gt).toHaveBeenCalledWith("recipient_id", body.next);
    expect(page.rows[0]).toEqual(fixture[500]);
    expect(page.next).toBeNull();
    from.mockReturnValueOnce(mockQuery(campaign)).mockReturnValueOnce(first).mockReturnValueOnce(mockQuery(null, { message: "offline" }));
    expect((await GET(request("&format=xlsx"))).status).toBe(500);
  });

  it("exports every customer, keeps blanks and literal text, and excludes shared sends from the unique tab", async () => {
    from.mockReturnValueOnce(mockQuery(campaign)).mockReturnValueOnce(mockQuery(fixture.slice(0, 501)))
      .mockReturnValueOnce(mockQuery(fixture.slice(500)));
    const res = await GET(request("&format=xlsx"));
    expect(res.status).toBe(200);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await res.arrayBuffer());
    const [all, unique] = workbook.worksheets;
    expect(all.rowCount).toBe(563);
    expect(all.getCell("A2").value).toBe("=1+1");
    expect(all.getCell("G2").value).toBe("Rejected 422");
    expect(all.getCell("H2").value).toBe("000");
    expect(all.getColumn(3).values.filter(v => v === "failed")).toHaveLength(28);
    expect(all.getColumn(3).values.filter(v => v === "skipped")).toHaveLength(534);
    expect(all.getColumn(2).values.filter(Boolean)).toHaveLength(32);
    expect(unique.rowCount).toBe(30);
    expect(unique.getColumn(1).values).not.toContain("shared@example.org");
    expect(unique.getColumn(2).values).toContain(2);
  });

  it("looks up the source at send time and never treats lookup failure as consent", async () => {
    const q = mockQuery([{email:"a@example.org",source:"bounce"},{email:"b@example.org",source:"complaint"}]);
    from.mockReturnValueOnce(q).mockReturnValueOnce(mockQuery(null, { message: "offline" }));
    const sources = await suppressionSources([" A@example.org ", "a@example.org", "b@example.org"]);
    expect(q.in).toHaveBeenCalledWith("email", ["a@example.org","b@example.org"]);
    expect(sources.get("a@example.org")).toBe("bounce");
    expect(sources.get("b@example.org")).toBe("complaint");
    await expect(suppressionSources(["a@example.org"])).rejects.toThrow("verify");
  });
});
