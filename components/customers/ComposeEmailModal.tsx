"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import ScaledEmailFrame from "@/components/email/ScaledEmailFrame";
import {
  X,
  Mail,
  Loader2,
  AlertTriangle,
  FileText,
  ChevronDown,
  Save,
  Trash2,
  LayoutTemplate,
  Eye,
  PenLine,
  Check,
  Plus,
  Send,
} from "lucide-react";
import clsx from "clsx";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { mergeGroupsFor } from "@/lib/email/mergeFields";
import { trackSendJob } from "@/lib/email/trackSendJob";
import MergeFieldTextarea from "@/components/email/MergeFieldTextarea";
import { ListSkeleton } from "@/components/Skeletons";

type Props = {
  open: boolean;
  onClose: () => void;
  selectedIds: Set<string>;
  customerType: "wholesale" | "d2c";
  /** Map of id → display name for selected customers. */
  customerNames: Record<string, string>;
  onComplete: () => void;
};

/** Enqueue response for a queued (Resend) bulk job. */
type BulkJob = {
  job_id: string;
  total: number;
  queued: number;
  skipped_no_email: number;
  skipped_unsubscribed: number;
  skipped_duplicate: number;
  /** Set when this is a test run — every copy delivers here. */
  test_email: string | null;
};

type OutlookStatus =
  | { state: "loading" }
  | { state: "disconnected" }
  /** Connected once, but Microsoft has stopped accepting it: sending fails until they reconnect. */
  | { state: "reconnect" }
  /** The check itself failed: we don't know, so say so instead of "not connected". */
  | { state: "unknown" }
  | { state: "connected"; email: string };

type Template = {
  id: string;
  name: string;
  subject: string;
  body: string;
  updated_at: string;
};

/** A designed template from /templates (rendered server-side): either the
    block builder or an uploaded HTML file. */
type BlockTemplate = {
  id: string;
  name: string;
  subject: string | null;
  preview_text: string | null;
  brand: string | null;
  channel: string | null;
  status: string | null;
  updated_at: string;
  source: "blocks" | "html";
  block_count: number;
};

async function authHeader(): Promise<Record<string, string>> {
  const supabase = supabaseBrowser();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export default function ComposeEmailModal({
  open,
  onClose,
  selectedIds,
  customerType,
  customerNames,
  onComplete,
}: Props) {
  const [subject, setSubject] = useState("");
  const [cc, setCc] = useState("");
  const [ccOpen, setCcOpen] = useState(false);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outlook, setOutlook] = useState<OutlookStatus>({ state: "loading" });

  /* Compose mode. "text" is the typed plain-text body; "block" sends a
     designed template from /templates, rendered to HTML server-side. */
  const [mode, setMode] = useState<"text" | "block">("text");
  const [blockTemplates, setBlockTemplates] = useState<BlockTemplate[]>([]);
  const [blockTemplateId, setBlockTemplateId] = useState<string | null>(null);
  const [blockTemplatesLoading, setBlockTemplatesLoading] = useState(false);

  /* Test run: deliver every selected customer's copy to this address instead
     of the customer. Merge fields still use each customer's real data. */
  const [testMode, setTestMode] = useState(false);
  const [testEmail, setTestEmail] = useState("");

  /* Designed-template preview. The preview API authenticates via the
     Authorization header, so it must be fetched — a plain link in a new tab
     carries no session and just 401s. */
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  async function openPreview(templateId: string) {
    setPreviewLoading(true);
    setPreviewError(null);
    setPreviewHtml(null);
    try {
      const res = await fetch(`/api/email/block-templates/${templateId}/preview`, {
        headers: await authHeader(),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j?.error ?? `Preview failed (${res.status})`);
      }
      setPreviewHtml(await res.text());
    } catch (e) {
      setPreviewError(e instanceof Error ? e.message : "Preview failed");
    } finally {
      setPreviewLoading(false);
    }
  }

  /* Template state */
  const [templates, setTemplates] = useState<Template[]>([]);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [savingTemplate, setSavingTemplate] = useState(false);

  const loadTemplates = useCallback(async () => {
    try {
      const res = await fetch("/api/email/templates", {
        headers: await authHeader(),
      });
      if (!res.ok) return;
      const json = await res.json();
      setTemplates((json.templates as Template[]) ?? []);
    } catch {
      /* non-critical */
    }
  }, []);

  const ids = useMemo(() => Array.from(selectedIds), [selectedIds]);

  // Check Outlook connection when the modal opens.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      setOutlook({ state: "loading" });
      try {
        const res = await fetch("/api/email/outlook/status", { headers: await authHeader() });
        const json = await res.json();
        if (cancelled) return;
        if (res.ok && json?.connected) {
          setOutlook({ state: "connected", email: json.email });
          // A sensible default for the test-run address.
          setTestEmail((cur) => cur || (json.email as string));
        } else {
          setOutlook({ state: "disconnected" });
        }
        if (res.ok && json?.connected && json.status === "needs_reconnect") setOutlook({ state: "reconnect" });
      } catch {
        if (!cancelled) setOutlook({ state: "disconnected" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open]);

  // Load templates when the modal opens.
  useEffect(() => {
    if (!open) return;
    loadTemplates();
  }, [open, loadTemplates]);

  // Designed block templates — loaded lazily the first time the user switches
  // to that mode, since most sends are plain text.
  useEffect(() => {
    if (!open || mode !== "block" || blockTemplates.length > 0) return;
    let cancelled = false;
    (async () => {
      setBlockTemplatesLoading(true);
      try {
        const res = await fetch("/api/email/block-templates", {
          headers: await authHeader(),
        });
        const json = await res.json();
        if (!cancelled && res.ok) {
          setBlockTemplates((json.templates as BlockTemplate[]) ?? []);
        }
      } catch {
        /* non-critical — the empty state explains what to do */
      } finally {
        if (!cancelled) setBlockTemplatesLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, mode, blockTemplates.length]);

  const selectedBlockTemplate = blockTemplates.find((t) => t.id === blockTemplateId) ?? null;

  // Reset state when the modal closes.
  useEffect(() => {
    if (!open) {
      setSubject("");
      setCc("");
      setCcOpen(false);
      setBody("");
      setError(null);
      setSending(false);
      setTemplatesOpen(false);
      setSaveOpen(false);
      setSaveName("");
      setPreviewHtml(null);
      setPreviewError(null);
      setPreviewLoading(false);
      setTestMode(false);
      setTestEmail("");
    }
  }, [open]);

  if (!open) return null;

  const previewName = ids[0] ? customerNames[ids[0]] ?? ids[0] : "";

  async function applyTemplate(t: Template) {
    setSubject(t.subject);
    setBody(t.body);
    setTemplatesOpen(false);
    // Fire-and-forget: bump last_used_at so MRU sorting works.
    fetch(`/api/email/templates/${t.id}`, {
      method: "POST",
      headers: await authHeader(),
    }).catch(() => {});
  }

  async function deleteTemplate(t: Template) {
    if (!confirm(`Delete template "${t.name}"?`)) return;
    const res = await fetch(`/api/email/templates/${t.id}`, {
      method: "DELETE",
      headers: await authHeader(),
    });
    if (res.ok || res.status === 204) {
      setTemplates((cur) => cur.filter((x) => x.id !== t.id));
    }
  }

  async function saveAsTemplate() {
    const name = saveName.trim();
    if (!name) return;
    setSavingTemplate(true);
    try {
      const res = await fetch("/api/email/templates", {
        method: "POST",
        headers: { ...(await authHeader()), "Content-Type": "application/json" },
        body: JSON.stringify({ name, subject, body }),
      });
      if (res.ok) {
        await loadTemplates();
        setSaveOpen(false);
        setSaveName("");
      } else {
        const json = await res.json().catch(() => ({}));
        setError(`Couldn't save template: ${json?.error ?? res.status}`);
      }
    } finally {
      setSavingTemplate(false);
    }
  }

  /** The send is now a server-side job: follow it from a toast and get out of the way. */
  function handOff(jobId: string, subjectLine: string, total: number, test: string | null) {
    trackSendJob({ jobId, subject: subjectLine, total, testEmail: test });
    onComplete();
    onClose();
  }

  async function send() {
    setSending(true);
    setError(null);
    try {
      const recipients = ids.map((id) => ({ customer_type: customerType, customer_ref: id }));

      if (mode === "block") {
        // Designed templates queue a background job sent via Resend from the
        // brand's verified domain — no size cap, survives closing the modal.
        const res = await fetch("/api/email/bulk-send", {
          method: "POST",
          headers: { ...(await authHeader()), "Content-Type": "application/json" },
          body: JSON.stringify({
            recipients,
            subject_template: subject,
            block_template_id: blockTemplateId,
            cc: cc.trim() || undefined,
            test_email: testMode ? testEmail.trim() : undefined,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          setError(json?.error ?? `Request failed (${res.status})`);
        } else {
          const job = json as BulkJob;
          handOff(
            job.job_id,
            subject.trim() || selectedBlockTemplate?.subject || selectedBlockTemplate?.name || "",
            job.total,
            job.test_email,
          );
        }
        return;
      }

      // Typed mail goes out through the sender's Outlook, server-side after
      // the request returns.
      const res = await fetch("/api/email/send", {
        method: "POST",
        headers: {
          ...(await authHeader()),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          recipients,
          subject_template: subject,
          body_template: body,
          body_format: "text",
          cc: cc.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error ?? `Request failed (${res.status})`);
      } else {
        handOff(json.job_id, subject, json.total, null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  }

  function close() {
    onClose();
  }

  const TEST_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const canSend =
    !sending &&
    (mode === "block"
      ? // Queued Resend sends don't need Outlook; the template's own subject
        // is the fallback when none is typed.
        !!blockTemplateId && (!testMode || TEST_EMAIL_RE.test(testEmail.trim()))
      : outlook.state === "connected" && subject.trim().length > 0 && body.trim().length > 0);

  const FIELD =
    "w-full rounded-xl border border-brand-900/10 bg-white px-3 py-2 text-sm text-ink shadow-[0_1px_2px_rgb(16_41_58/0.04)] placeholder:text-ink-subtle transition focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20";
  const LABEL = "mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-ink-muted";
  const shownNames = ids.slice(0, 3).map((id) => customerNames[id] ?? id);
  const audience = customerType === "d2c" ? "D2C" : "wholesale";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-4">
      <button type="button" aria-label="Close" onClick={close} className="sales-fade absolute inset-0 cursor-default bg-brand-900/30 backdrop-blur-[3px]" />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Send email"
        className="sales-settle relative flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-t-[1.375rem] bg-white shadow-[0_40px_90px_-30px_rgb(16_41_58/0.55)] ring-1 ring-brand-900/5 md:rounded-[1.375rem]"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center gap-3 border-b border-brand-900/8 bg-gradient-to-b from-brand-50/80 to-white px-5 py-4">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-b from-brand-600 to-brand-700 text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.28),0_8px_16px_-10px_var(--color-brand-800)]">
            <Mail size={18} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-base font-semibold text-ink">
              Email {ids.length.toLocaleString()} {audience} customer{ids.length === 1 ? "" : "s"}
            </h2>
            <p className="truncate text-xs text-ink-muted">
              {mode === "block" ? (
                <>Sent from your brand&apos;s own address. Each customer gets their own copy.</>
              ) : outlook.state === "connected" ? (
                <>
                  Sent from <span className="font-medium text-ink">{outlook.email}</span>. Each customer gets their own copy.
                </>
              ) : (
                <>Each customer gets their own copy.</>
              )}
            </p>
          </div>
          <button type="button" onClick={close} aria-label="Close" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-ink-subtle transition hover:bg-brand-50 hover:text-ink">
            <X size={18} />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto md:grid-cols-[minmax(0,1fr)_minmax(0,25rem)] md:overflow-hidden">
          {/* ── Write ── */}
          <div className="space-y-4 px-5 py-5 md:overflow-y-auto">
            {/* Who gets it */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">To</span>
              {shownNames.map((n, i) => (
                <span key={i} className="max-w-[14rem] truncate rounded-full bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-700 ring-1 ring-brand-900/5">
                  {n}
                </span>
              ))}
              {ids.length > shownNames.length && (
                <span className="rounded-full bg-brand-900/5 px-2.5 py-1 text-xs font-medium tabular-nums text-ink-muted">
                  +{(ids.length - shownNames.length).toLocaleString()} more
                </span>
              )}
            </div>

            {/* What kind of email */}
            <div className="glass-seg">
              <button type="button" className="glass-btn" aria-pressed={mode === "text"} onClick={() => setMode("text")}>
                <PenLine size={14} />
                Write a message
              </button>
              <button type="button" className="glass-btn" aria-pressed={mode === "block"} onClick={() => setMode("block")}>
                <LayoutTemplate size={14} />
                Designed template
              </button>
            </div>

            {outlook.state === "loading" && mode === "text" && (
              <div className="flex items-center gap-2 rounded-xl bg-brand-50/70 px-3 py-2 text-xs text-ink-muted">
                <Loader2 size={14} className="animate-spin" />
                Checking your Outlook connection…
              </div>
            )}

            {outlook.state === "reconnect" && mode === "text" && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700">
                <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                <span>
                  Your Outlook connection has stopped working, so a written message can&apos;t be sent.{" "}
                  <a href="/settings?section=email-connection" className="font-semibold underline">
                    Reconnect it in Settings
                  </a>
                  , or switch to a designed template.
                </span>
              </div>
            )}

            {outlook.state === "disconnected" && mode === "text" && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800">
                <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                <span>
                  Your Outlook isn&apos;t connected, so a written message can&apos;t be sent yet.{" "}
                  <a href="/settings?section=email-connection" className="font-semibold underline">
                    Connect Outlook
                  </a>
                  , or switch to a designed template.
                </span>
              </div>
            )}

            {/* Subject, with the saved messages beside it */}
            <div>
              <div className="mb-1.5 flex items-end justify-between gap-2">
                <label htmlFor="compose-subject" className={clsx(LABEL, "mb-0")}>
                  Subject
                </label>
                <div className="flex items-center gap-3">
                  {!ccOpen && (
                    <button type="button" onClick={() => setCcOpen(true)} className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:text-brand-700">
                      <Plus size={12} />
                      Add Cc
                    </button>
                  )}
                  {mode === "text" && (
                    <div className="relative">
                      <button type="button" onClick={() => setTemplatesOpen((v) => !v)} aria-expanded={templatesOpen} className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:text-brand-700">
                        <FileText size={12} />
                        Saved messages{templates.length > 0 ? ` (${templates.length})` : ""}
                        <ChevronDown size={12} className={clsx("transition-transform", templatesOpen && "rotate-180")} />
                      </button>
                      {templatesOpen && (
                        <div className="glass-menu absolute right-0 top-full z-20 mt-2 max-h-72 w-80 overflow-y-auto py-1" style={{ transformOrigin: "top right" }}>
                          {templates.length === 0 ? (
                            <div className="px-4 py-5 text-center text-xs text-ink-muted">
                              Nothing saved yet. Write a subject and message, then choose <span className="font-semibold text-ink">Save for next time</span>.
                            </div>
                          ) : (
                            <ul>
                              {templates.map((t) => (
                                <li key={t.id} className="group flex items-start hover:bg-brand-50/80">
                                  <button type="button" onClick={() => applyTemplate(t)} className="min-w-0 flex-1 px-4 py-2 text-left">
                                    <div className="truncate text-[13px] font-medium text-ink">{t.name}</div>
                                    <div className="truncate text-[11px] text-ink-muted">{t.subject || "(no subject)"}</div>
                                  </button>
                                  <button type="button" onClick={() => deleteTemplate(t)} className="px-3 py-2.5 text-ink-subtle opacity-0 transition hover:text-red-600 focus:opacity-100 group-hover:opacity-100" title="Delete this saved message" aria-label={`Delete ${t.name}`}>
                                    <Trash2 size={13} />
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
              <input
                id="compose-subject"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder={mode === "block" ? "Leave blank to use the template's subject" : "A quick question, {{firstName}}"}
                className={FIELD}
              />
            </div>

            {ccOpen && (
              <div>
                <label htmlFor="compose-cc" className={LABEL}>
                  Cc
                </label>
                <input id="compose-cc" autoFocus value={cc} onChange={(e) => setCc(e.target.value)} placeholder="manager@example.com, teammate@example.com" className={FIELD} />
                <p className="mt-1 text-[11px] text-ink-subtle">Separate addresses with commas. They are copied on every customer&apos;s email.</p>
              </div>
            )}

            {/* Designed template picker */}
            {mode === "block" && (
              <div>
                <span className={LABEL}>Template</span>

                {blockTemplatesLoading ? (
                  <ListSkeleton rows={3} avatar={false} className="rounded-xl border border-brand-900/10" label="Loading templates…" />
                ) : blockTemplates.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-brand-900/15 px-4 py-7 text-center">
                    <div className="text-sm font-medium text-ink">No designed templates yet</div>
                    <p className="mt-1 text-xs text-ink-muted">
                      Build one in{" "}
                      <a href="/templates" className="font-semibold text-brand-600 underline">
                        Email Templates
                      </a>
                      , then come back to send it.
                    </p>
                  </div>
                ) : (
                  <ul className="glass-rows max-h-64 overflow-y-auto rounded-xl border border-brand-900/10">
                    {blockTemplates.map((t) => {
                      const active = blockTemplateId === t.id;
                      return (
                        <li key={t.id}>
                          <button
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              setBlockTemplateId(t.id);
                              // Adopt the template's subject unless the user
                              // already typed one of their own.
                              if (!subject.trim() && t.subject) setSubject(t.subject);
                              void openPreview(t.id);
                            }}
                            className={clsx("flex w-full items-center gap-3 px-3 py-2.5 text-left transition", active ? "bg-brand-50" : "hover:bg-brand-50/60")}
                          >
                            <span
                              className={clsx(
                                "grid h-[1.125rem] w-[1.125rem] shrink-0 place-items-center rounded-full border transition",
                                active ? "border-brand-600 bg-gradient-to-b from-brand-500 to-brand-600 text-white" : "border-brand-900/20 bg-white text-transparent",
                              )}
                            >
                              <Check size={11} strokeWidth={3} />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[13px] font-medium text-ink">{t.name}</span>
                              <span className="block truncate text-[11px] text-ink-muted">{t.subject || "(no subject)"}</span>
                            </span>
                            {t.status && t.status !== "active" ? (
                              <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium capitalize text-amber-800">{t.status}</span>
                            ) : null}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {/* Test run */}
                <div className={clsx("mt-3 rounded-xl border px-3 py-3 transition-colors", testMode ? "border-amber-300 bg-amber-50" : "border-brand-900/10 bg-brand-50/50")}>
                  <label className="flex cursor-pointer items-start gap-2.5">
                    <input type="checkbox" checked={testMode} onChange={(e) => setTestMode(e.target.checked)} className="mt-0.5" />
                    <span className="min-w-0">
                      <span className={clsx("block text-[13px] font-medium", testMode ? "text-amber-900" : "text-ink")}>Test run: send every copy to me</span>
                      <span className={clsx("block text-xs leading-relaxed", testMode ? "text-amber-800" : "text-ink-muted")}>
                        Each email is filled in with that customer&apos;s real details, but all of them arrive at your address. Customers get nothing.
                      </span>
                    </span>
                  </label>
                  {testMode && (
                    <input value={testEmail} onChange={(e) => setTestEmail(e.target.value)} placeholder="you@example.com" aria-label="Where to send the test copies" className={clsx(FIELD, "mt-2.5 border-amber-200 focus:border-amber-400 focus:ring-amber-300/40")} />
                  )}
                </div>
              </div>
            )}

            {/* Message */}
            <div className={clsx(mode !== "text" && "hidden")}>
              <div className="mb-1.5 flex items-end justify-between">
                <span className={clsx(LABEL, "mb-0")}>Message</span>
                <span className="text-[11px] text-ink-subtle">Type “/” to drop in a customer detail</span>
              </div>
              <MergeFieldTextarea
                value={body}
                onValueChange={setBody}
                channel={customerType}
                rows={9}
                placeholder={"Hi {{firstName}},\n\nWanted to check in on how things are going with {{customerName}}.\n\nBest,\nYour Name"}
                className={clsx(FIELD, "resize-y leading-relaxed")}
              />

              {/* Customer details that fill in per person: click one to add it. */}
              <div className="mt-2 space-y-1.5">
                {mergeGroupsFor(customerType).map(({ group, fields }) => (
                  <div key={group} className="flex flex-wrap items-center gap-1">
                    <span className="mr-1 text-[11px] font-medium text-ink-muted">{group}</span>
                    {fields.map((f) => (
                      <button
                        key={f.key}
                        type="button"
                        onClick={() => setBody((b) => `${b}{{${f.key}}}`)}
                        title={`Add {{${f.key}}} to the end of the message`}
                        className="rounded-md bg-brand-50 px-1.5 py-0.5 font-mono text-[11px] text-brand-700 ring-1 ring-brand-900/5 transition hover:bg-brand-100"
                      >
                        {f.key}
                      </button>
                    ))}
                  </div>
                ))}
              </div>

              <div className="mt-3">
                {!saveOpen ? (
                  <button type="button" onClick={() => setSaveOpen(true)} disabled={!subject.trim() && !body.trim()} className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-600 transition hover:text-brand-700 disabled:opacity-40">
                    <Save size={12} />
                    Save for next time
                  </button>
                ) : (
                  <div className="flex items-center gap-2 rounded-xl bg-brand-50/70 p-2">
                    <input
                      autoFocus
                      value={saveName}
                      onChange={(e) => setSaveName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") saveAsTemplate();
                        if (e.key === "Escape") {
                          setSaveOpen(false);
                          setSaveName("");
                        }
                      }}
                      placeholder="Name it, e.g. Quarterly check-in"
                      aria-label="Name for this saved message"
                      className={clsx(FIELD, "flex-1 py-1.5")}
                    />
                    <button type="button" onClick={saveAsTemplate} disabled={!saveName.trim() || savingTemplate} className="glass-btn glass-btn-primary shrink-0">
                      {savingTemplate ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSaveOpen(false);
                        setSaveName("");
                      }}
                      className="px-1 text-xs font-medium text-ink-muted hover:text-ink"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </div>

            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700">
                <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                {error}
              </div>
            )}
          </div>

          {/* ── What the customer sees ── */}
          <div className="flex min-h-[18rem] flex-col border-t border-brand-900/8 bg-brand-50/50 md:min-h-0 md:border-l md:border-t-0">
            <div className="flex shrink-0 items-center gap-1.5 px-5 pt-4 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              <Eye size={13} />
              Preview
              {previewLoading && <Loader2 size={12} className="animate-spin" />}
            </div>

            {mode === "text" ? (
              <div className="min-h-0 flex-1 overflow-y-auto p-5 pt-3">
                <div key={previewName} className="sales-settle overflow-hidden rounded-2xl bg-white shadow-[0_14px_34px_-22px_rgb(16_41_58/0.45)] ring-1 ring-brand-900/5">
                  <div className="space-y-1 border-b border-brand-900/8 px-4 py-3 text-xs">
                    <div className="flex gap-2">
                      <span className="w-12 shrink-0 text-ink-subtle">From</span>
                      <span className="truncate text-ink">{outlook.state === "connected" ? outlook.email : "Your Outlook"}</span>
                    </div>
                    <div className="flex gap-2">
                      <span className="w-12 shrink-0 text-ink-subtle">To</span>
                      <span className="truncate text-ink">{previewName || "Customer"}</span>
                    </div>
                  </div>
                  <div className="px-4 py-4">
                    <div className={clsx("text-sm font-semibold", subject.trim() ? "text-ink" : "text-ink-subtle")}>{previewFill(subject, previewName) || "Your subject"}</div>
                    <div className={clsx("mt-3 whitespace-pre-wrap text-[13px] leading-relaxed", body.trim() ? "text-ink-secondary" : "text-ink-subtle")}>
                      {previewFill(body, previewName) || "Your message shows here as you write it."}
                    </div>
                  </div>
                </div>
                <p className="mt-3 text-[11px] leading-relaxed text-ink-subtle">
                  Shown as {previewName || "your first customer"} would see it. Name details are filled in here; the rest fill in when it sends.
                </p>
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col p-5 pt-3">
                {previewError ? (
                  <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700">
                    {previewError}
                  </div>
                ) : previewHtml !== null ? (
                  <>
                    <ScaledEmailFrame
                      key={blockTemplateId}
                      title="Template preview"
                      html={previewHtml}
                      className="sales-settle min-h-[22rem] w-full flex-1 rounded-2xl bg-white shadow-[0_14px_34px_-22px_rgb(16_41_58/0.45)] ring-1 ring-brand-900/5"
                    />
                    <p className="mt-3 text-[11px] leading-relaxed text-ink-subtle">Shown with sample details. Each customer gets their own.</p>
                  </>
                ) : (
                  <div className="grid flex-1 place-items-center rounded-2xl border border-dashed border-brand-900/15 px-6 text-center text-xs text-ink-muted">
                    {previewLoading ? "Loading the preview…" : "Pick a template to see it here."}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-brand-900/8 bg-white px-5 py-3.5">
          <span className="text-xs text-ink-muted">Sending runs in the background, so you can keep working.</span>
          <div className="flex gap-2">
            <button type="button" onClick={close} className="glass-btn">
              Cancel
            </button>
            <button type="button" onClick={send} disabled={!canSend} className="glass-btn glass-btn-primary disabled:opacity-40">
              {sending ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  Sending…
                </>
              ) : mode === "block" && testMode ? (
                <>
                  <Send size={14} />
                  Send {ids.length.toLocaleString()} test cop{ids.length === 1 ? "y" : "ies"} to me
                </>
              ) : (
                <>
                  <Send size={14} />
                  Send {ids.length.toLocaleString()} email{ids.length === 1 ? "" : "s"}
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Simple preview-only merge: just replaces firstName + customerName from the recipient name. */
function previewFill(tpl: string, name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? "";
  return tpl
    .replace(/\{\{\s*firstName\s*\}\}/g, first)
    .replace(/\{\{\s*customerName\s*\}\}/g, name);
}
