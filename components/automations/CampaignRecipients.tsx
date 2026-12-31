"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Download } from "lucide-react";
import Dialog from "@/components/chat/Dialog";
import { primaryBtnCls, SearchBox, selectCls, toolbarBtnCls } from "@/components/listPage";
import {
  addressesWithoutSend, sortRecipients, type CampaignInfo, type UnsentRecipient, type RecipientPage,
} from "@/lib/email/campaignRecipients";

type Auth = () => Promise<Record<string, string>>;
const PAGE = 25;

export default function CampaignRecipients({ authHeader }: { authHeader: Auth }) {
  const id = useSearchParams().get("campaign");
  const router = useRouter();
  if (!id) return null;
  return <Report key={id} id={id} authHeader={authHeader}
    close={() => router.replace("/automations/cohorts", { scroll: false })} />;
}

function Report({ id, authHeader, close }: { id: string; authHeader: Auth; close: () => void }) {
  const url = "/api/email/campaign-results/recipients?campaign=" + encodeURIComponent(id);
  const [report, setReport] = useState<{ campaign: CampaignInfo; rows: UnsentRecipient[] } | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [reason, setReason] = useState("");
  const [page, setPage] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    async function load() {
      const rows: UnsentRecipient[] = [];
      const headers = await authHeader();
      let cursor = "";
      while (!signal.aborted) {
        const res = await fetch(url + cursor, { headers, signal, cache: "no-store" });
        if (!res.ok) throw new Error((await res.json()).error);
        const data: RecipientPage = await res.json();
        rows.push(...data.rows);
        if (!data.next) {
          if (!signal.aborted) setReport({ campaign: data.campaign, rows: sortRecipients(rows) });
          break;
        }
        cursor = "&after=" + encodeURIComponent(data.next);
      }
    }
    load().catch(e => { if (!signal.aborted) setError(e.message || "Could not load recipients."); });
    return () => controller.abort();
  }, [authHeader, url]);

  async function download() {
    setSaving(true);
    setError("");
    try {
      const res = await fetch(url + "&format=xlsx", { headers: await authHeader(), cache: "no-store" });
      if (!res.ok) throw new Error((await res.json()).error);
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await res.blob());
      link.download = res.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1] ?? "FMG-not-sent.xlsx";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The Excel download failed.");
    } finally {
      setSaving(false);
    }
  }

  const summary = useMemo(() => {
    const rows = report?.rows ?? [];
    const reasons = new Map<string, number>();
    for (const r of rows) reasons.set(r.reason, (reasons.get(r.reason) ?? 0) + 1);
    const failed = rows.filter(r => r.status === "failed").length;
    return {
      failed, skipped: rows.length - failed, reasons: [...reasons].sort((a, b) => b[1] - a[1]),
      unique: addressesWithoutSend(rows).size, missing: rows.filter(r => !r.email).length,
      inferred: rows.some(r => r.reason_source.startsWith("Inferred")),
    };
  }, [report]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (report?.rows ?? []).filter(r =>
      (!status || r.status === status) && (!reason || r.reason === reason) &&
      (!q || [r.customer_name, r.email, r.customer_ref, r.reason, r.detail].join(" ").toLowerCase().includes(q)));
  }, [query, status, reason, report]);
  const start = page * PAGE;
  const job = report?.campaign;

  return <Dialog title="Recipients not sent" wide close={close}>
    {error && <p role="alert" className="mb-3 rounded-lg bg-critical-soft p-3 text-xs text-critical">{error}</p>}
    {!report && !error && <p role="status" className="py-6 text-sm text-ink-muted">Loading recipients…</p>}
    {report && job && <div className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <p className="break-words text-sm font-semibold">{job.subject_template || "Untitled campaign"}</p>
          <p className="mt-1 text-ink-muted">
            {job.campaign_date} CT · {job.brand === "both" ? "Both brands" : job.brand || "Campaign"}
            {job.is_test && " · Test send"}{job.status !== "completed" && " · " + job.status.replace("_", " ")}
          </p>
        </div>
        <button className={primaryBtnCls} onClick={download} disabled={saving || !report.rows.length}>
          <Download size={15} />{saving ? "Preparing Excel…" : "Download Excel"} ({report.rows.length})
        </button>
      </div>
      <div className="rounded-xl border border-line bg-surface-muted px-3 py-2.5 leading-5">
        <p className="font-semibold tabular-nums">{summary.failed} failed · {summary.skipped} skipped · {summary.missing} without an email</p>
        {!job.is_test && <p>{summary.unique} distinct addresses had no recorded send. Excel includes all records and a separate list of those addresses.</p>}
        {summary.inferred && <p className="text-ink-muted">Inferred reasons come from matching older records to the suppression list. The original send log only recorded an opt-out.</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <SearchBox placeholder="Search name, email, reference or error" value={query} onChange={v => { setQuery(v); setPage(0); }} />
        <select aria-label="Filter by status" value={status} className={selectCls}
          onChange={e => { setStatus(e.target.value); setPage(0); }}>
          <option value="">All statuses</option><option value="failed">Failed</option><option value="skipped">Skipped</option>
        </select>
        <select aria-label="Filter by reason" className={selectCls + " max-w-full"} value={reason}
          onChange={e => { setReason(e.target.value); setPage(0); }}>
          <option value="">All reasons</option>
          {summary.reasons.map(([label, count]) => <option value={label} key={label}>{label} ({count})</option>)}
        </select>
      </div>
      <div key={JSON.stringify([page, status, reason, query])} className="max-h-[42dvh] overflow-y-auto rounded-xl border border-line">
        <div className="sticky top-0 hidden grid-cols-[1.2fr_1fr] gap-4 border-b border-line bg-surface-muted px-3 py-2 font-medium text-ink-muted sm:grid">
          <span>Customer and email</span><span>Outcome and reason</span>
        </div>
        {!matches.length && <p className="p-5 text-center text-ink-muted">
          {report.rows.length ? "No matches for these filters." : "No failed or skipped recipients."}
        </p>}
        <ul className="divide-y divide-line">
          {matches.slice(start, start + PAGE).map(r => <li key={r.recipient_id}
            className="grid gap-2 px-3 py-2.5 leading-5 [overflow-wrap:anywhere] sm:grid-cols-[1.2fr_1fr] sm:gap-4">
            <div>
              <p className="font-medium">{r.customer_name || "Unnamed customer"}</p>
              <p>{r.email || <span className="italic text-ink-muted">No email on file</span>}</p>
              <p className="text-[11px] text-ink-muted">{r.customer_type} · {r.customer_ref}</p>
            </div>
            <div>
              <span className={r.status === "failed" ? "font-semibold text-critical" : "font-semibold text-ink-muted"}>
                {r.status === "failed" ? "Failed" : "Skipped"}
              </span> · {r.reason}{r.reason_source.startsWith("Inferred") && " (inferred)"}
              {r.also_sent && <p className="font-medium text-brand-700">Another copy was sent to this address.</p>}
              {r.detail && (r.status === "failed" || r.reason_source.startsWith("Inferred") || r.reason === "Other skip") &&
                <p className="text-[11px] leading-4 text-ink-muted">{r.status === "skipped" ? "Send log · " : ""}{r.detail}</p>}
            </div>
          </li>)}
        </ul>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span aria-live="polite" className="tabular-nums text-ink-muted">{matches.length ? start + 1 : 0}–{Math.min(start + PAGE, matches.length)} of {matches.length}</span>
        <div className="flex gap-2">
          <button className={toolbarBtnCls} disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
          <button className={toolbarBtnCls} disabled={start + PAGE >= matches.length} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      </div>
      <p className="text-[11px] text-ink-muted">Sent means submitted to the provider. Delivery and later bounces are separate. Excel includes all rows regardless of filters.</p>
    </div>}
  </Dialog>;
}
