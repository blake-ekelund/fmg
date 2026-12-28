"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Shield } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import {
  PLAN,
  blankControls,
  blankPlan,
  contactFields,
  evidenceFields,
  monthsAfter,
  notificationDue,
  type SecurityData,
} from "@/lib/amazonSecurity";

const input =
  "block w-full rounded-lg border border-brand-900/15 bg-white/80 px-3 py-2 text-sm font-normal text-ink focus:outline-none focus:ring-2 focus:ring-brand-500/30";
const button = "glass-btn glass-btn-primary disabled:opacity-40";
const link = "font-medium text-brand-700 underline underline-offset-4";
const date = (value: string) =>
  new Date(value).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
const time = (value: string) => new Date(value).toLocaleString();
function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="glass-card space-y-4 p-5 text-sm text-ink-secondary md:p-6">
      <h2 className="font-display text-2xl text-ink">{title}</h2>
      {children}
    </section>
  );
}

function TextFields<T extends Record<string, string>>({
  labels,
  values,
  set,
}: {
  labels: T;
  values: T;
  set: (x: T) => void;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {Object.entries(labels).map(([key, label]) => {
        const multi = ["evidence", "review", "network", "devices", "transport", "access", "keys"].includes(
          key,
        );
        const props = {
          className: input,
          value: values[key],
          maxLength: 1000,
          onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
            set({ ...values, [key]: e.target.value }),
        };
        return (
          <label
            key={key}
            className={
              "grid content-start gap-1.5 text-xs font-medium " + (key === "review" ? "sm:col-span-2" : "")
            }
          >
            {label}
            {multi ? (
              <textarea rows={2} {...props} />
            ) : (
              <input
                {...props}
                autoComplete="off"
                type={key === "rotation" ? "date" : key.toLowerCase().includes("email") ? "email" : "text"}
              />
            )}
          </label>
        );
      })}
    </div>
  );
}

function Procedures({ text }: { text: string[][] }) {
  return (
    <div className="space-y-3 leading-relaxed">
      {text.map(([title, detail]) => (
        <div key={title}>
          <h3 className="font-semibold text-ink">{title}</h3>
          <p>{detail}</p>
        </div>
      ))}
    </div>
  );
}

async function call<T>(body?: object): Promise<T> {
  const { data } = await supabaseBrowser().auth.getSession();
  if (!data.session) throw new Error("Sign in again.");
  const res = await fetch("/api/auth/amazon-security", {
    method: body ? "POST" : "GET",
    cache: "no-store",
    headers: { Authorization: "Bearer " + data.session.access_token, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || "Try again.");
  return json;
}

export default function SecurityCenter() {
  const [data, setData] = useState<SecurityData | null>(null);
  const [plan, setPlan] = useState(blankPlan);
  const [controls, setControls] = useState(blankControls);
  const [confirmed, setConfirmed] = useState(false);
  const [reference, setReference] = useState("");
  const [stamp, setStamp] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const load = useCallback(async (action = "initial") => {
    const result = await call<SecurityData>();
    setData(result);
    if (result.private) {
      if (["initial", "approved", "draft"].includes(action))
        setPlan(
          result.private.planId === result.active?.id
            ? { ...result.private.plan, review: "" }
            : result.private.plan,
        );
      if (["initial", "controls"].includes(action)) setControls(result.private.controls);
    }
  }, []);
  useEffect(() => {
    void load().catch((e) => setError(e.message));
  }, [load]);
  async function save(action: string, payload: object, message: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await call({ action, ...payload });
      setConfirmed(false);
      if (action === "notified" || action === "incident") {
        setStamp("");
        setReference("");
        setNotice("");
      }
      try {
        await load(action);
        setSuccess(message);
      } catch {
        setError("Saved. Refresh to see the new record.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please retry.");
    } finally {
      setBusy(false);
    }
  }

  const active = data?.active;
  const admin = data?.private;
  const due = stamp && Number.isFinite(Date.parse(stamp)) ? notificationDue(stamp) : null;
  const rotation = controls.rotation ? monthsAfter(controls.rotation, 12) : null;
  const ready = admin?.staff.filter((p) => p.mfa && p.password).length;
  const open = admin?.incidents.filter((i) => !i.notified) ?? [];

  return (
    <div className="space-y-5">
      {(error || success || busy) && (
        <div
          role={error ? "alert" : "status"}
          className={
            "sticky top-16 z-10 flex items-center justify-between gap-3 rounded-xl border bg-white p-3 text-sm shadow-sm " +
            (error ? "text-critical" : "text-brand-700")
          }
        >
          {busy ? "Saving…" : error || success}
          {!busy && (
            <button
              className={link}
              onClick={() => {
                setError("");
                setSuccess("");
                if (!data) window.location.reload();
              }}
            >
              {data ? "Dismiss" : "Retry"}
            </button>
          )}
        </div>
      )}
      {!data && !error && <p className="p-4 text-sm">Loading security records…</p>}
      {data && (
        <Card title="Incident response & access">
          <div className="rounded-xl bg-brand-50 p-4 leading-relaxed">
            <p className="flex items-center gap-2 font-semibold text-ink">
              <Shield size={17} />
              Report suspected incidents immediately
            </p>
            <p className="mt-1">
              Call the lead, then follow up in writing. If Amazon data could be involved, the lead or backup
              must email <strong>security@amazon.com within 24 hours of detection</strong>. Don’t wait for the
              investigation to finish.
            </p>
          </div>
          {active ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  [active.contacts.lead, active.contacts.phone, active.contacts.email],
                  [active.contacts.backup, active.contacts.backupPhone, active.contacts.backupEmail],
                ].map(([name, phone, email], i) => (
                  <div className="min-w-0 break-words" key={i}>
                    <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                      {i ? "Backup" : "Incident lead"}
                    </p>
                    <p className="font-semibold text-ink">{name}</p>
                    <p>{phone}</p>
                    <p>{email}</p>
                  </div>
                ))}
              </div>
              <p>
                Approved {date(active.date)} · Review by {date(active.due)} and after major changes
              </p>
              <details>
                <summary className="mb-3 cursor-pointer font-semibold text-brand-700">
                  Read the approved procedures
                </summary>
                <Procedures text={active.text} />
                {!data.acknowledged && (
                  <button
                    disabled={busy}
                    className={button + " mt-4"}
                    onClick={() => save("ack", { previous: active.id }, "Your acknowledgment is recorded.")}
                  >
                    I have read this version
                  </button>
                )}
              </details>
              {data.acknowledged && (
                <p className="flex gap-2 text-emerald-700">
                  <CheckCircle2 size={16} />
                  You acknowledged this version.
                </p>
              )}
            </>
          ) : (
            <p>No plan has been approved in FMG yet. Contact the owner immediately if an incident occurs.</p>
          )}
        </Card>
      )}
      {admin && (
        <fieldset className="min-w-0 space-y-5" disabled={busy}>
          <Card title="Amazon access">
            <p>
              {ready} of {admin.staff.length} staff have an authenticator and a current FMG password. Amazon
              Payments is limited to owners and admins.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-ink-muted">
                  <tr>
                    {["Staff", "Role", "MFA", "Password", "Plan read"].map((x) => (
                      <th key={x} className="whitespace-nowrap py-2 pr-4 font-medium">
                        {x}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {admin.staff.map((p, i) => (
                    <tr key={i} className="border-t border-line">
                      <td className="py-3 pr-3 font-medium">
                        {p.name}
                        {p.inactive && <p className="text-amber-800">No sign-in in 90 days</p>}
                      </td>
                      <td className="pr-3 capitalize">{p.access}</td>
                      {[p.mfa, p.password, p.acknowledged].map((ok, n) => (
                        <td key={n} className={ok ? "pr-3 text-emerald-700" : "pr-3 text-amber-800"}>
                          {ok ? "Yes" : "Pending"}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              <Link className={link} href="/settings?section=team">
                Review team access
              </Link>{" "}
              · {admin.reviewDue ? "Next review by " + date(admin.reviewDue) : "Review due now"}
            </p>
            <p>
              SP-API credentials{" "}
              {admin.credentialsConfigured ? "configured, connection unverified" : "incomplete"}. Amazon
              inventory remains separate.
            </p>
            {admin.transport !== "https" && (
              <p className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-amber-900">
                <AlertTriangle className="shrink-0" size={16} />
                Fishbowl {admin.transport === "http" ? "uses an HTTP address" : "encryption is unconfirmed"}.
                Verify secure transport before sending Amazon information.
              </p>
            )}
          </Card>
          <Card title="Plan approval">
            <p>
              Owner only ·{" "}
              {admin.planId && admin.planId !== active?.id ? "Draft saved." : "Enter changes below."} Saving a
              draft leaves the current approval in place. Approval shares the work contacts and procedures
              with internal staff. IDs, evidence and review notes stay private to owners.
            </p>
            <TextFields
              labels={contactFields}
              values={plan}
              set={(x) => {
                setPlan(x);
                setConfirmed(false);
              }}
            />
            <details>
              <summary className="mb-3 cursor-pointer font-semibold text-brand-700">
                Review the proposed procedures
              </summary>
              <Procedures text={PLAN} />
            </details>
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-1"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              I verified the contacts, reviewed the procedures and tested the scenario above. I approve this
              version for FMG.
            </label>
            <div className="flex flex-wrap gap-3">
              <button
                className="glass-btn"
                onClick={() =>
                  save("draft", { previous: admin.planId, fields: plan }, "Draft saved privately.")
                }
              >
                Save draft
              </button>
              <button
                className={button}
                disabled={!confirmed}
                onClick={() =>
                  save(
                    "approved",
                    { previous: admin.planId, fields: plan, confirmed },
                    "Approved. Staff can now read and acknowledge this version.",
                  )
                }
              >
                Approve and record review
              </button>
            </div>
          </Card>
          <Card title="Control evidence">
            <p>
              Enter dated references to restricted records and who verified them. Leave unverified items
              blank. Never paste credentials, keys or customer data. These notes do not certify compliance.
            </p>
            <TextFields labels={evidenceFields} values={controls} set={setControls} />
            {rotation && <p>Rotate again by {date(rotation)} or immediately on suspected compromise.</p>}
            <button
              className={button}
              onClick={() =>
                save(
                  "controls",
                  { previous: admin.controlsId, fields: controls },
                  "Evidence references saved.",
                )
              }
            >
              Save evidence
            </button>
          </Card>
          <Card title="Incident notifications">
            <p>
              Use a restricted case reference only. Send the report to Amazon separately and retain the sent
              message. Recording a time here never sends an email.
            </p>
            {admin.incidents.map((i) => (
              <div key={i.id} className="rounded-lg border border-line p-3">
                <strong>{i.reference}</strong> · Detected {time(i.detected)}
                <p className={i.notified && i.notified <= i.due ? "text-emerald-700" : "text-amber-800"}>
                  Due {time(i.due)} · {i.notified ? "Sent " + time(i.notified) : "Notice outstanding"}
                </p>
              </div>
            ))}
            <details>
              <summary className="cursor-pointer font-semibold text-brand-700">
                Record detection or sent notice
              </summary>
              <div className="mt-3 grid gap-3">
                <select
                  aria-label="Record type"
                  className={input}
                  value={notice}
                  onChange={(e) => {
                    setNotice(e.target.value);
                    setStamp("");
                    setReference("");
                  }}
                >
                  <option value="">New incident involving Amazon information</option>
                  {open.map((i) => (
                    <option key={i.id} value={i.id}>
                      Sent notice for {i.reference}
                    </option>
                  ))}
                </select>
                <label>
                  {notice ? "Sent message reference" : "Incident reference"}
                  <input
                    className={input}
                    maxLength={160}
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                  />
                </label>
                <label>
                  {notice ? "Sent" : "First detected"} at, local time
                  <input
                    type="datetime-local"
                    className={input}
                    value={stamp}
                    onChange={(e) => setStamp(e.target.value)}
                  />
                </label>
                {!notice && due && <p>Amazon notification due {time(due)}</p>}
                <button
                  className={button}
                  disabled={!stamp || !reference.trim()}
                  onClick={() =>
                    save(
                      notice ? "notified" : "incident",
                      {
                        previous: notice || null,
                        time: new Date(stamp).toISOString(),
                        reference,
                        confirmed: !!notice,
                      },
                      "Recorded in FMG. No email was sent.",
                    )
                  }
                >
                  {notice ? "Confirm notice already sent" : "Log incident"}
                </button>
              </div>
            </details>
          </Card>
          <Card title="Review history">
            {admin.history.length === 0 && <p>No signed records yet.</p>}
            {admin.history.map((r) => (
              <div key={r.id} className="border-b border-line pb-2">
                <p className="text-xs text-ink-muted">
                  {time(r.date)} · {r.actor}
                </p>
                {r.summary}
              </div>
            ))}
            <a
              className={link}
              target="_blank"
              rel="noreferrer"
              href="https://sellercentral.amazon.com/solution-provider/policy?policyType=DPP&locale=en_US"
            >
              Amazon Data Protection Policy
            </a>
          </Card>
        </fieldset>
      )}
    </div>
  );
}
