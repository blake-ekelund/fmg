import ExcelJS from "exceljs";
import { NEW_PRODUCT_FIELDS, productValues } from "./newProductRules";
import { pageAll, text } from "./rows";

/**
 * Every detail we keep on a product, shop text included, one row per product.
 * The headings are the ones Sage's imports read, so the file can be edited and
 * attached back (kind products). Columns an import can't change (prices on
 * existing products, stock settings) are read for reference and ignored.
 */

/** On the product but not among the fields a person fills in when adding one. */
const EXTRA: { key: string; label: string; number?: true }[] = [
  { key: "product_type", label: "Finished good or part" },
  { key: "storefront_channel", label: "Published on" },
  { key: "storefront_in_stock", label: "Shown in stock" },
  { key: "is_forecasted", label: "In forecast" },
  { key: "compare_at_price", label: "Compare-at price", number: true },
  { key: "cogs", label: "Unit cost", number: true },
  { key: "min_qty", label: "Min qty", number: true },
  { key: "max_qty", label: "Max qty", number: true },
  { key: "avg_monthly_demand", label: "Avg monthly demand", number: true },
];
const CHANNEL: Record<string, string> = { d2c: "Shoppers", wholesale: "Wholesale", both: "Shoppers and wholesale", off: "Not published" };
/** The name the rest of the app shows; the import matches on it. */
const NAME = { key: "display_name", label: "Product name" };
const LONG = new Set(["short_description", "long_description", "benefits", "ingredients_text", "how_to_use", "retailer_notes"]);

export type SheetWanted = { parts?: string[]; prefixes?: string[] };

export const sheetColumns = (): { key: string; label: string; number: boolean }[] => {
  const fields = NEW_PRODUCT_FIELDS.filter((f) => !f.control).map((f) => ({ key: f.key, label: f.label, number: f.type === "number" }));
  return [fields[0], { ...NAME, number: false }, ...fields.slice(1), ...EXTRA.map((e) => ({ key: e.key, label: e.label, number: !!e.number }))];
};

/** The rows asked for, by exact part number or by the start of it. Neither = every product. */
export async function productRows(want: SheetWanted): Promise<Record<string, string>[]> {
  const parts = new Set((want.parts ?? []).map((p) => p.trim().toUpperCase()).filter(Boolean));
  const prefixes = (want.prefixes ?? []).map((p) => p.trim().toUpperCase()).filter(Boolean);
  const all = !parts.size && !prefixes.length;
  const [inv, copy] = await Promise.all([pageAll("inventory_products", "*"), pageAll("media_kit_products", "*")]);
  const copyBy = new Map(copy.map((c) => [text(c.part), c]));
  return inv
    .filter((p) => {
      const key = text(p.part).toUpperCase();
      return all || parts.has(key) || prefixes.some((x) => key.startsWith(x));
    })
    .map((p): Record<string, string> => ({
      ...Object.fromEntries(EXTRA.map((e) => [e.key, typeof p[e.key] === "boolean" ? (p[e.key] ? "Yes" : "No") : text(p[e.key])])),
      ...productValues(p, copyBy.get(text(p.part))),
      display_name: text(p.display_name),
      storefront_channel: CHANNEL[text(p.storefront_channel)] ?? "Not published",
    }))
    .sort((a, b) => a.part.localeCompare(b.part, undefined, { numeric: true }));
}

export async function buildProductSheet(rows: Record<string, string>[]): Promise<Buffer> {
  const cols = sheetColumns();
  const wb = new ExcelJS.Workbook();
  wb.creator = "FMG";
  const ws = wb.addWorksheet("Products", { views: [{ state: "frozen", ySplit: 1, xSplit: 2 }] });
  ws.columns = cols.map((c) => ({ key: c.key, header: c.label, width: LONG.has(c.key) ? 60 : c.key === "display_name" ? 34 : Math.max(13, c.label.length + 3) }));
  for (const r of rows) {
    const row = ws.addRow(Object.fromEntries(cols.map((c) => [c.key, c.number && r[c.key] !== "" && Number.isFinite(Number(r[c.key])) ? Number(r[c.key]) : (r[c.key] ?? "")])));
    row.alignment = { vertical: "top" };
    cols.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      // Text, so Excel can't turn a UPC into 8.16E+11.
      if (!c.number) cell.numFmt = "@";
      if (LONG.has(c.key)) cell.alignment = { vertical: "top", wrapText: true };
    });
  }
  ws.getRow(1).height = 24;
  ws.getRow(1).eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF10293A" } };
    cell.alignment = { vertical: "middle" };
  });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  return Buffer.from(await wb.xlsx.writeBuffer());
}
