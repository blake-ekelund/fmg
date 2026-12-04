import { describe, expect, it } from "vitest";
import { autoMap, COL_APPLY, COL_ID, parseTable, planImport, reviewSheet, type ExistingRecord, type FieldDef } from "../imports/engine";

const FIELDS: FieldDef[] = [
  { key: "name", label: "Name", aliases: ["rep", "rep name"] },
  { key: "email", label: "Email", aliases: ["e-mail"], type: "email" },
  { key: "address", label: "Street address", aliases: ["address", "street"] },
  { key: "city", label: "City", aliases: [] },
  { key: "state", label: "State", aliases: ["st"], type: "state" },
  { key: "zip", label: "Zip", aliases: ["zip code", "postal code"], type: "zip" },
];

const REPS: ExistingRecord[] = [
  { id: "a", label: "Tana Erickson", sub: "Blonde Comet", values: { name: "Tana Erickson", email: "tana@x.com", address: "8941 Audubon Rd", city: "Chanhassen", state: "MN", zip: "55317" } },
  { id: "b", label: "Jill Rowley", sub: "Blonde Comet", values: { name: "Jill Rowley", email: "jill@x.com", address: "", city: "Mitchell", state: "SD", zip: "57301" } },
  { id: "c", label: "Jill Hauch", sub: "Blonde Comet", values: { name: "Jill Hauch", email: "", address: "8167 Arrowwood Lane", city: "Maple Grove", state: "MN", zip: "55369" } },
  { id: "d", label: "Carol Seward", sub: "Seward", values: { name: "Carol Seward", email: "", address: "19 Shipley Circle", city: "Westford", state: "MA", zip: "01886" } },
];

function plan(csv: string, decisions?: Parameters<typeof planImport>[0]["decisions"]) {
  const table = parseTable(csv);
  const { mapping } = autoMap(table.columns, FIELDS);
  return planImport({ table, mapping, fields: FIELDS, existing: REPS, matchBy: ["name", "email"], createNeeds: "name", decisions, noun: "rep" });
}

describe("parseTable", () => {
  it("reads quoted cells with commas and steps over a title line", () => {
    const t = parseTable('Rep roster 2026\nName,Address\n"Erickson, Tana","8941 Audubon Rd, Apt 2"\n');
    expect(t.columns).toEqual(["Name", "Address"]);
    expect(t.rows).toEqual([["Erickson, Tana", "8941 Audubon Rd, Apt 2"]]);
  });
  it("reads tab-separated text", () => {
    expect(parseTable("Name\tZip\nA\t55317").rows).toEqual([["A", "55317"]]);
  });
});

describe("autoMap", () => {
  it("recognises common headings and reports the rest", () => {
    const { mapping, unmapped } = autoMap(["Rep Name", "Street", "ZIP Code", "ST", "Favorite color"], FIELDS);
    expect(mapping).toEqual({ "Rep Name": "name", Street: "address", "ZIP Code": "zip", ST: "state" });
    expect(unmapped).toEqual(["Favorite color"]);
  });
  it("reads our own review file back", () => {
    const { mapping, unmapped } = autoMap(["Row", "Apply?", "What will happen", "Record", "Record ID", "Zip (current)", "Zip (new)", "Notes"], FIELDS);
    expect(mapping).toEqual({ "Apply?": COL_APPLY, "Record ID": COL_ID, "Zip (new)": "zip" });
    expect(unmapped).toEqual([]);
  });
});

describe("planImport", () => {
  it("changes only what differs, and a blank cell never erases", () => {
    const { rows, counts } = plan("Name,Address,City,Zip\nTana Erickson,123 Main St,,55317\n");
    expect(counts.change).toBe(1);
    expect(rows[0].id).toBe("a");
    expect(rows[0].changes).toEqual({ address: { from: "8941 Audubon Rd", to: "123 Main St" } });
  });
  it("matches regardless of case and spacing, and reports no change", () => {
    const { rows } = plan("Name,City\n  tana   ERICKSON ,Chanhassen\n");
    expect(rows[0].status).toBe("same");
  });
  it("falls back to email when the name is different", () => {
    const { rows } = plan("Name,Email,City\nJillian Rowley,JILL@x.com,Pierre\n");
    expect(rows[0].id).toBe("b");
    expect(rows[0].changes.city.to).toBe("Pierre");
    expect(rows[0].changes.name.to).toBe("Jillian Rowley");
  });
  it("holds a near-miss for a decision instead of guessing or adding a duplicate", () => {
    const { rows, counts } = plan("Name,City\nJill Rowly,Pierre\n");
    expect(counts.unsure).toBe(1);
    expect(rows[0].candidates?.map((c) => c.id)).toContain("b");
  });
  it("applies the person's decision", () => {
    expect(plan("Name,City\nJill Rowly,Pierre\n", [{ row: 1, record_id: "b" }]).rows[0]).toMatchObject({ status: "change", id: "b" });
    expect(plan("Name,City\nJill Rowly,Pierre\n", [{ row: 1, action: "new" }]).rows[0]).toMatchObject({ status: "create", label: "Jill Rowly" });
    expect(plan("Name,City\nJill Rowly,Pierre\n", [{ row: 1, action: "skip" }]).rows[0].status).toBe("skip");
  });
  it("adds someone with no lookalike as new", () => {
    const { rows } = plan("Name,City,State\nZed Quimby,Fargo,nd\n");
    expect(rows[0]).toMatchObject({ status: "create", values: { name: "Zed Quimby", city: "Fargo", state: "ND" } });
  });
  it("restores a zip's leading zero and says so", () => {
    const { rows } = plan("Name,Zip\nTana Erickson,1886\n");
    expect(rows[0].changes.zip.to).toBe("01886");
    expect(rows[0].notes.join(" ")).toMatch(/leading zero/);
  });
  it("does not report a zip change when only the leading zero was lost", () => {
    expect(plan("Name,Zip\nCarol Seward,1886\n").rows[0].status).toBe("same");
  });
  it("skips lines marked No in a returned review file, and matches by record id", () => {
    const { rows } = plan("Apply?,Record ID,Zip (current),Zip (new)\nNo,a,55317,55318\nYes,b,57301,57302\n");
    expect(rows[0].status).toBe("skip");
    expect(rows[1]).toMatchObject({ status: "change", id: "b", changes: { zip: { from: "57301", to: "57302" } } });
  });
});

describe("reviewSheet", () => {
  it("shows current beside new, and can be fed straight back in", () => {
    const first = plan("Name,Address\nTana Erickson,123 Main St\n");
    const sheet = reviewSheet(first.rows, FIELDS, REPS);
    expect(sheet[0]).toEqual(["Row", "Apply?", "What will happen", "Record", "Record ID", "Street address (current)", "Street address (new)", "Notes"]);
    expect(sheet[1].slice(0, 7)).toEqual(["1", "Yes", "Will change", "Tana Erickson", "a", "8941 Audubon Rd", "123 Main St"]);
    const csv = sheet.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n");
    const again = plan(csv);
    expect(again.rows[0]).toMatchObject({ status: "change", id: "a", changes: first.rows[0].changes });
  });
});
