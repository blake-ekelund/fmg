import ExcelJS from "exceljs";
import type { ExistingRecord } from "./engine";
import { NEW_PRODUCT_FIELDS } from "./newProductRules";

/**
 * The Excel file people fill in to add products: one row per product, read
 * back by Sage (kind new_products) from its headings. Drop-downs come from the
 * products there are today, and take a new value with a warning.
 */

/** Columns in the order people fill them; the rest of the fields still work if someone adds the heading. */
const COLUMNS: { key: string; width: number; tip: string }[] = [
  { key: "part", width: 16, tip: "Required. The new part number, like 102-00-03. It can't already be in use." },
  { key: "copy_from", width: 16, tip: "Optional. A product to copy: everything you leave blank on this row comes from it, except the UPC." },
  { key: "copy_photos", width: 13, tip: "Yes to bring the copied product's own photos too. Leave blank for new packaging. Shared scent photos come by themselves." },
  { key: "brand", width: 10, tip: "Required unless you copy from a product." },
  { key: "product_name", width: 22, tip: "Sassy only, e.g. Bougie Babe. Leave blank for Natural Inspirations." },
  { key: "product_form", width: 28, tip: "Required unless you copy. What it is, e.g. Hand + Face Wash." },
  { key: "is_tester", width: 10, tip: "Yes if it's a tester." },
  { key: "fragrance", width: 20, tip: "Pick one, or type a new one." },
  { key: "size", width: 11, tip: "e.g. 12oz" },
  { key: "barcode", width: 17, tip: "12 digits. Each product needs its own; a UPC already in use is refused." },
  { key: "msrp", width: 13, tip: "Retail price in dollars." },
  { key: "wholesale_price", width: 16, tip: "Wholesale price in dollars." },
  { key: "case_pack", width: 11, tip: "Units in a case." },
  { key: "moq", width: 11, tip: "Smallest quantity a shopper can order. Blank means 1." },
  { key: "weight_oz", width: 13, tip: "Shipping weight in ounces." },
  { key: "lead_time_months", width: 19, tip: "Months from ordering it to having it." },
  { key: "subtitle", width: 26, tip: "Optional line under the name." },
  { key: "note_top", width: 24, tip: "Top fragrance notes, separated by commas." },
  { key: "note_mid", width: 24, tip: "Middle fragrance notes." },
  { key: "note_dry", width: 24, tip: "Dry-down fragrance notes." },
  { key: "short_description", width: 44, tip: "One or two sentences." },
  { key: "long_description", width: 56, tip: "The full description shoppers read." },
  { key: "benefits", width: 44, tip: "One per line (Alt+Enter for a new line)." },
  { key: "ingredients_text", width: 56, tip: "The full ingredient list." },
  { key: "how_to_use", width: 40, tip: "Directions." },
];

const ROWS = 300;
const LISTS = "Lists";

const letter = (i: number): string => (i < 26 ? "" : letter(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));

export async function buildProductTemplate(existing: ExistingRecord[]): Promise<Buffer> {
  const label = new Map(NEW_PRODUCT_FIELDS.map((f) => [f.key, f.label]));
  const distinct = (key: string, split = false) => {
    const seen = new Map<string, string>();
    for (const r of existing) {
      for (const v of split ? (r.values[key] ?? "").split(",") : [r.values[key] ?? ""]) {
        const t = v.trim();
        if (t && !/^n\/?a$/i.test(t) && !seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t);
      }
    }
    return [...seen.values()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  };
  const lists: Record<string, string[]> = {
    copy_from: existing.map((r) => r.id).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    copy_photos: ["Yes", "No"],
    brand: ["NI", "Sassy"],
    product_form: distinct("product_form"),
    is_tester: ["Yes", "No"],
    fragrance: distinct("fragrance", true),
    size: distinct("size"),
  };

  const wb = new ExcelJS.Workbook();
  wb.creator = "FMG";
  const ws = wb.addWorksheet("New products", { views: [{ state: "frozen", ySplit: 1, xSplit: 1 }] });
  ws.columns = COLUMNS.map((c) => ({ key: c.key, header: label.get(c.key)!, width: c.width }));
  ws.getRow(1).height = 24;
  ws.getRow(1).eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF10293A" } };
    cell.alignment = { vertical: "middle" };
  });

  // Hidden, so it only feeds the drop-downs; Sage skips hidden sheets.
  const ls = wb.addWorksheet(LISTS, { state: "hidden" });
  const listKeys = Object.keys(lists);
  listKeys.forEach((k, i) => {
    ls.getCell(1, i + 1).value = label.get(k)!;
    lists[k].forEach((v, j) => (ls.getCell(j + 2, i + 1).value = v));
  });

  COLUMNS.forEach((c, ci) => {
    const text = !["msrp", "wholesale_price", "case_pack", "moq", "weight_oz", "lead_time_months"].includes(c.key);
    const at = listKeys.indexOf(c.key);
    for (let r = 2; r <= ROWS + 1; r++) {
      const cell = ws.getCell(r, ci + 1);
      // Text, so Excel can't turn a UPC into 8.16E+11 or a part number into a date.
      if (text) cell.numFmt = "@";
      const prompt = { showInputMessage: true, promptTitle: label.get(c.key)!.slice(0, 32), prompt: c.tip.slice(0, 255) };
      if (at >= 0 && lists[c.key].length) {
        const closed = c.key === "brand" || c.key === "copy_photos" || c.key === "is_tester" || c.key === "copy_from";
        cell.dataValidation = {
          type: "list",
          allowBlank: true,
          formulae: [`${LISTS}!$${letter(at)}$2:$${letter(at)}$${lists[c.key].length + 1}`],
          showErrorMessage: true,
          errorStyle: closed ? "stop" : "warning",
          errorTitle: closed ? "Pick from the list" : "Not in the list",
          error: closed ? "Please pick one of the choices in the list." : "This isn't used on any product yet. Keep it?",
          ...prompt,
        };
      } else {
        cell.dataValidation = { type: "custom", allowBlank: true, formulae: ["TRUE"], ...prompt };
      }
    }
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
