import ExcelJS from "exceljs";
import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import { autoMap, parseTable, planImport, reviewSheet, type ExistingRecord } from "../imports/engine";
import { NEW_PRODUCT_FIELDS, cleanUpc, copiedValues, newProductRefiner, newProductRow, productValues } from "../imports/newProductRules";
import { buildProductTemplate } from "../imports/productTemplate";

const product = (part: string, over: Record<string, unknown> = {}, copy?: Record<string, unknown>): ExistingRecord => ({
  id: part,
  label: part,
  sub: part,
  values: productValues(
    { part, brand: "NI", product_form: "Hand + Face Wash", display_name: "Hand + Face Wash", is_tester: false, fragrance: "", size: "", moq: 1, lead_time_months: 0, storefront_channel: "off", metafields: {}, ...over },
    copy,
  ),
});

const LAV = product(
  "100-00-02",
  { fragrance: "Lavender", size: "12oz", barcode: "816141014444", msrp: 24, wholesale_price: 11, case_pack: 6, weight_oz: 12, lead_time_months: 3, avg_monthly_demand: 49, storefront_channel: "both", collection: "lavender-ylang", metafields: { notes: { top: "Lime", mid: "Rose", dry: "Musk" } } },
  { short_description: "Soft.", benefits: "• One\n• Two" },
);
const GRP = product("100-00-04", { fragrance: "Grapefruit", size: "12oz", barcode: "816141014451", storefront_channel: "both" }, { short_description: "Bright." });
const SHELL = product("102-00-02");
const ALL = [LAV, GRP, SHELL];

function plan(csv: string, opts: { replace?: boolean; existing?: ExistingRecord[] } = {}) {
  const existing = opts.existing ?? ALL;
  const table = parseTable(csv);
  const { mapping } = autoMap(table.columns, NEW_PRODUCT_FIELDS);
  return planImport({ table, mapping, fields: NEW_PRODUCT_FIELDS, existing, matchBy: ["part"], createNeeds: "part", exactOnly: true, refine: newProductRefiner(existing, opts), noun: "product" });
}

describe("copying pairs", () => {
  it("fills an existing blank product and creates a missing one, without the old UPC", () => {
    const { rows, counts } = plan("Part number,Copy from\n102-00-02,100-00-02\n102-00-04,100-00-04\n");
    expect(counts).toMatchObject({ change: 1, create: 1, unmatched: 0, unsure: 0 });
    expect(rows[0].changes).toMatchObject({ fragrance: { from: "", to: "Lavender" }, msrp: { from: "", to: "24" }, note_top: { from: "", to: "Lime" }, benefits: { from: "", to: "• One\n• Two" } });
    expect(rows[0].changes.barcode).toBeUndefined();
    expect(rows[1].values).toMatchObject({ part: "102-00-04", copy_from: "100-00-04", fragrance: "Grapefruit", short_description: "Bright." });
    expect(rows[1].values!.barcode).toBeUndefined();
  });
  it("names a missing source and still does the other lines", () => {
    const { rows, counts } = plan("Part number,Copy from\n102-00-04,100-00-99\n102-00-05,100-00-04\n");
    expect(counts).toMatchObject({ create: 1, unmatched: 1 });
    expect(rows[0].notes.join(" ")).toContain("no product 100-00-99");
  });
  it("keeps what is already filled in unless asked to replace", () => {
    const existing = [LAV, product("102-00-02", { size: "8oz", msrp: 30, storefront_channel: "both" })];
    expect(plan("Part number,Copy from\n102-00-02,100-00-02\n", { existing }).rows[0].changes.size).toBeUndefined();
    const replaced = plan("Part number,Copy from\n102-00-02,100-00-02\n", { existing, replace: true }).rows[0];
    expect(replaced.changes.size).toEqual({ from: "8oz", to: "12oz" });
    expect(replaced.changes.msrp).toBeUndefined();
    expect(replaced.changes.wholesale_price).toBeUndefined();
  });
  it("leaves scent details behind when the scent is different", () => {
    const { rows } = plan("Part number,Copy from,Fragrance\n102-00-04,100-00-02,Grapefruit\n");
    expect(rows[0].values).toMatchObject({ fragrance: "Grapefruit", size: "12oz" });
    expect(rows[0].values!.note_top).toBeUndefined();
    expect(rows[0].values!.collection).toBeUndefined();
  });
});

describe("what is refused", () => {
  const why = (csv: string) => plan(csv).rows.at(-1)!;
  it("a UPC that belongs to another product, or is used twice in the file", () => {
    expect(why("SKU,Copy from,UPC\n102-00-05,100-00-04,816141014444\n").notes.join()).toContain("already belongs to 100-00-02");
    expect(why("SKU,Copy from,UPC\n102-00-05,100-00-04,816141018893\n102-00-06,100-00-04,816141018893\n").notes.join()).toContain("already belongs to 102-00-05");
  });
  it("a UPC mistyped or cut short by Excel", () => {
    expect(cleanUpc("816141018894")).toHaveProperty("problem");
    expect(cleanUpc("8.16141E+11")).toHaveProperty("problem");
    expect(cleanUpc(" 816141-018893 ")).toEqual({ value: "816141018893" });
  });
  it("the same part number twice, and a new one with too little said", () => {
    expect(why("SKU,Copy from\n102-00-05,100-00-04\n102-00-05,100-00-04\n").status).toBe("unmatched");
    expect(why("SKU,Weight\n102-00-07,12\n").notes.join()).toContain("needs brand and form");
    expect(why("SKU,Brand,Form\n123-00-09,Sassy,Mini Hand Crème\n").notes.join()).toContain("product name");
  });
  it("never lands a new part number on an old product with the same name or UPC", () => {
    const { rows } = plan("SKU,Brand,Form\n102-00-08,Natural Inspirations,Hand + Face Wash\n");
    expect(rows[0]).toMatchObject({ status: "create", id: null });
    expect(rows[0].values!.brand).toBe("NI");
  });
});

it("sets a UPC on an existing product but leaves its name and live prices alone", () => {
  const { rows } = plan("SKU,UPC,Form,Retail price\n100-00-04,816141018893,Other,99\n102-00-02,816141018879,,25\n", { existing: [LAV, product("100-00-04", { msrp: 24, storefront_channel: "both" }), SHELL] });
  expect(rows[0].changes).toEqual({ barcode: { from: "", to: "816141018893" } });
  expect(rows[0].notes.join()).toContain("form / format");
  expect(Object.keys(rows[1].changes).sort()).toEqual(["barcode", "msrp"]);
});

it("a new row is unpublished with no cost, demand or UPC carried over", () => {
  const row = newProductRow({ ...copiedValues(LAV.values), part: "102-00-02" }, "2026-12-16T00:00:00Z");
  expect(row).toMatchObject({ part: "102-00-02", display_name: "Hand + Face Wash", storefront_channel: "off", cogs: 0, avg_monthly_demand: 0, msrp: 24, case_pack: 6, is_tester: false, metafields: { notes: { top: "Lime", mid: "Rose", dry: "Musk" } } });
  expect(row.barcode).toBeUndefined();
});

it("the review file can be sent back unchanged", () => {
  const first = plan("Part number,Copy from\n102-00-02,100-00-02\n102-00-04,100-00-04\n");
  const csv = XLSX.utils.sheet_to_csv(XLSX.utils.aoa_to_sheet(reviewSheet(first.rows, NEW_PRODUCT_FIELDS, ALL)));
  const again = plan(csv);
  expect(again.counts).toEqual(first.counts);
  expect(again.rows[0].changes).toEqual(first.rows[0].changes);
  expect(again.rows[1].values).toEqual(first.rows[1].values);
});

it("a filled template is read back, and its lists stay hidden", async () => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await buildProductTemplate(ALL)) as unknown as ArrayBuffer);
  const ws = wb.getWorksheet("New products")!;
  const heads = (ws.getRow(1).values as string[]).slice(1);
  expect(autoMap(heads, NEW_PRODUCT_FIELDS).unmapped).toEqual([]);
  ws.getCell(2, heads.indexOf("Part number") + 1).value = "102-00-04";
  ws.getCell(2, heads.indexOf("Copy from") + 1).value = "100-00-04";
  ws.getCell(2, heads.indexOf("UPC") + 1).value = "816141018886";
  const book = XLSX.read(await wb.xlsx.writeBuffer(), { type: "buffer" });
  expect(book.SheetNames.filter((_, i) => !book.Workbook?.Sheets?.[i]?.Hidden)).toEqual(["New products"]);
  const { rows, counts } = plan(XLSX.utils.sheet_to_csv(book.Sheets["New products"], { blankrows: false }));
  expect(counts).toMatchObject({ create: 1, unmatched: 0 });
  expect(rows[0].values).toMatchObject({ barcode: "816141018886", product_form: "Hand + Face Wash" });
});
