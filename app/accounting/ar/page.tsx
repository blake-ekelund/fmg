"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { AlertTriangle, Download, Search, Upload, X } from "lucide-react";
import PageMeta from "@/components/PageMeta";
import { TableSkeleton } from "@/components/Skeletons";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { AR_BUCKETS, parseArAging, pastDue, sumBuckets, type ArBuckets, type ArParsedRow, type ArRow, type ArUpload } from "@/lib/arAging";
import { FilterSelect } from "@/components/listPage";

/* What each customer owes, by age, from QuickBooks' A/R Aging Summary. Fishbowl
   only knows card payments, so QuickBooks is the one place that knows who has
   paid. Upload the report here; the rep portal shows each rep their own
   customers from the same upload. */

type Snapshot = { upload: ArUpload | null; rows: ArRow[]; needsSetup: boolean };
type View = "all" | "pastdue" | "over90" | "credits" | "unmatched";
type SortKey = "name" | keyof ArBuckets;

const VIEWS: { id: View; label: string }[] = [
  { id: "all", label: "All balances" },
  { id: "pastdue", label: "Past due" },
  { id: "over90", label: "Over 90 days" },
  { id: "credits", label: "Credits" },
  { id: "unmatched", label: "Not matched to a customer" },
];

const money = (n: number) => {
  if (!n) return "—";
  const s = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return n < 0 ? `(${s})` : s;
};
const longDate = (ymd: string) =>
  new Date(`${ymd.slice(0, 10)}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

async function authHeader(): Promise<Record<string, string>> {
  const { data } = await supabaseBrowser().auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export default function ArPage() {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [view, setView] = useState<View>("all");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "total", dir: -1 });
  // A file that has been read and is waiting for its date + a click on Save.
  const [pending, setPending] = useState<{ fileName: string; rows: ArParsedRow[]; reportTotal: number | null } | null>(null);
  const [asOf, setAsOf] = useState(today);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/accounting/ar", { headers: await authHeader(), cache: "no-store" });
      const j = (await res.json()) as Snapshot & { error?: string };
      if (!res.ok) throw new Error(j.error ?? "Couldn't load the A/R report. Refresh the page to try again.");
      setSnap(j);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the A/R report. Refresh the page to try again.");
      setSnap({ upload: null, rows: [], needsSetup: false });
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function readFile(file: File) {
    setError(null);
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const cells = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
      setPending({ fileName: file.name, ...parseArAging(cells) });
      setAsOf(today());
    } catch (e) {
      setPending(null);
      setError(e instanceof Error ? e.message : "Couldn't read that file. Export the report to Excel again and retry.");
    }
  }

  async function save() {
    if (!pending) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/accounting/ar", {
        method: "POST",
        headers: { ...(await authHeader()), "Content-Type": "application/json" },
        body: JSON.stringify({ asOf, fileName: pending.fileName, rows: pending.rows }),
      });
      const j = (await res.json()) as Snapshot & { error?: string };
      if (!res.ok) throw new Error(j.error ?? "Couldn't save the report. Try the upload again.");
      setSnap(j);
      setPending(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the report. Try the upload again.");
    } finally {
      setSaving(false);
    }
  }

  const rows = useMemo(() => snap?.rows ?? [], [snap]);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = rows.filter((r) => {
      if (q && !r.name.toLowerCase().includes(q) && !(r.agency ?? "").toLowerCase().includes(q)) return false;
      if (view === "pastdue") return pastDue(r) > 0;
      if (view === "over90") return r.d90_plus > 0;
      if (view === "credits") return r.total < 0;
      if (view === "unmatched") return !r.customerid;
      return true;
    });
    const { key, dir } = sort;
    return list.sort((a, b) =>
      key === "name" ? dir * a.name.localeCompare(b.name) : dir * (a[key] - b[key]) || a.name.localeCompare(b.name),
    );
  }, [rows, search, view, sort]);
  const totals = useMemo(() => sumBuckets(shown), [shown]);
  const unmatched = useMemo(() => rows.filter((r) => !r.customerid && r.total > 0).length, [rows]);
  const pendingSum = pending ? Math.round(pending.rows.reduce((s, r) => s + r.total, 0) * 100) / 100 : 0;

  function download() {
    const ws = XLSX.utils.aoa_to_sheet([
      ["Customer", "Rep agency", ...AR_BUCKETS.map((b) => b.label)],
      ...shown.map((r) => [r.name, r.agency ?? "", ...AR_BUCKETS.map((b) => r[b.key])]),
      ["Total", "", ...AR_BUCKETS.map((b) => totals[b.key])],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "AR aging");
    XLSX.writeFile(wb, `AR aging ${snap?.upload?.asOf ?? today()}.xlsx`);
  }

  const btn =
    "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium bg-white ring-1 ring-gray-200 hover:bg-gray-50 disabled:opacity-40 disabled:pointer-events-none";
  const th = (key: SortKey, label: string, right = true) => (
    <th key={key} className={`px-3 py-2.5 font-medium ${right ? "text-right" : "text-left"}`}>
      <button
        onClick={() => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === "name" ? 1 : -1 }))}
        className={`hover:text-gray-900 ${sort.key === key ? "text-gray-900" : ""}`}
      >
        {label}
        {sort.key === key ? (sort.dir === 1 ? " ↑" : " ↓") : ""}
      </button>
    </th>
  );

  return (
    <div className="px-4 md:px-8 py-6 md:py-8 max-w-[1400px] mx-auto space-y-4">
      <PageMeta
        title="A/R"
        description="What each customer owes and how overdue it is, from QuickBooks. Reps see their own customers in the rep portal."
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Customer or rep agency…"
            className="w-full rounded-lg border border-gray-200 bg-white py-1.5 pl-9 pr-3 text-sm focus:border-gray-400 focus:outline-none"
          />
        </div>
        <FilterSelect
          value={view}
          onChange={(e) => setView(e.target.value as View)}
          aria-label="Which balances to show"
          className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm"
        >
          {VIEWS.map((v) => (
            <option key={v.id} value={v.id}>
              {v.label}
            </option>
          ))}
        </FilterSelect>
        <p className="mr-auto text-xs text-gray-500">
          {snap?.upload
            ? `QuickBooks report as of ${longDate(snap.upload.asOf)}${snap.upload.uploadedBy ? `, uploaded by ${snap.upload.uploadedBy}` : ""}.`
            : ""}
        </p>
        <button onClick={download} disabled={!shown.length} className={btn}>
          <Download size={15} /> Download
        </button>
        <button onClick={() => fileRef.current?.click()} className={`${btn} !bg-gray-900 !text-white !ring-gray-900 hover:!bg-gray-700`}>
          <Upload size={15} /> Upload report
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void readFile(f);
          }}
        />
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 ring-1 ring-red-200">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {snap?.needsSetup && (
        <div className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">
          A/R isn&apos;t set up in the database yet. Apply the migration <code>20261209010000_ar_aging.sql</code> (supabase db
          push), then upload the report.
        </div>
      )}

      {pending && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-white px-4 py-3 ring-1 ring-gray-200">
          <div className="text-sm">
            <span className="font-semibold text-gray-900">{pending.fileName}</span>
            <span className="text-gray-600">
              {" · "}
              {pending.rows.length} customers · {money(pendingSum)} owed
            </span>
            {pending.reportTotal != null && Math.abs(pending.reportTotal - pendingSum) > 0.05 && (
              <span className="ml-2 text-amber-700">
                The report&apos;s own total is {money(pending.reportTotal)}: some lines may not have been read.
              </span>
            )}
          </div>
          <label className="ml-auto flex items-center gap-2 text-sm text-gray-600">
            Report run on
            <input
              type="date"
              value={asOf}
              max={today()}
              onChange={(e) => setAsOf(e.target.value)}
              className="rounded-lg border border-gray-200 px-2 py-1 text-sm"
            />
          </label>
          <button onClick={() => setPending(null)} className={btn}>
            <X size={14} /> Cancel
          </button>
          <button onClick={save} disabled={saving || !asOf} className={`${btn} !bg-gray-900 !text-white !ring-gray-900 hover:!bg-gray-700`}>
            {saving ? "Saving…" : "Save report"}
          </button>
        </div>
      )}

      {unmatched > 0 && view !== "unmatched" && (
        <p className="text-xs text-amber-800">
          {unmatched} customer{unmatched === 1 ? "" : "s"} with a balance couldn&apos;t be matched to an FMG customer by name, so no rep
          sees {unmatched === 1 ? "it" : "them"}.{" "}
          <button onClick={() => setView("unmatched")} className="underline underline-offset-2">
            Show {unmatched === 1 ? "it" : "them"}
          </button>
        </p>
      )}

      <div className="overflow-x-auto rounded-xl bg-white ring-1 ring-gray-200">
        <table className="min-w-full text-sm tabular-nums">
          <thead>
            <tr className="border-b border-gray-200 text-xs text-gray-500">
              {th("name", "Customer", false)}
              <th className="px-3 py-2.5 text-left font-medium">Rep agency</th>
              {AR_BUCKETS.map((b) => th(b.key, b.label))}
            </tr>
          </thead>
          {!snap ? (
            <TableSkeleton cols={8} />
          ) : (
            <tbody className="divide-y divide-gray-100">
              {!shown.length && (
                <tr>
                  <td colSpan={8} className="px-3 py-10 text-center text-gray-400">
                    {rows.length
                      ? "No customers match. Clear the search or pick All balances."
                      : "No report yet. In QuickBooks open Reports → Customers & Receivables → A/R Aging Summary, export it to Excel, then use Upload report."}
                  </td>
                </tr>
              )}
              {shown.map((r, i) => (
                <tr key={`${r.name}-${i}`} className="hover:bg-gray-50">
                  <td className="px-3 py-2 font-medium text-gray-900">{r.name}</td>
                  <td className="px-3 py-2 text-gray-600">
                    {r.customerid ? (r.agency ?? <span className="text-gray-400">None</span>) : <span className="text-amber-700">Not matched</span>}
                  </td>
                  {AR_BUCKETS.map((b) => (
                    <td
                      key={b.key}
                      className={`px-3 py-2 text-right ${
                        b.key === "total" ? "font-semibold text-gray-900" : r[b.key] < 0 ? "text-emerald-700" : b.key === "d90_plus" && r[b.key] > 0 ? "text-red-700" : "text-gray-700"
                      }`}
                    >
                      {money(r[b.key])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          )}
          {!!shown.length && (
            <tfoot>
              <tr className="border-t-2 border-gray-300 font-semibold text-gray-900">
                <td className="px-3 py-2.5" colSpan={2}>
                  Total
                </td>
                {AR_BUCKETS.map((b) => (
                  <td key={b.key} className="px-3 py-2.5 text-right">
                    {money(totals[b.key])}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <p className="text-xs text-gray-500">
        Showing {shown.length} of {rows.length} customers. Amounts in brackets are credits.
      </p>
    </div>
  );
}
