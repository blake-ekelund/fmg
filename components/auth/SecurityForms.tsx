"use client";

import { useEffect, useState } from "react";
import clsx from "clsx";
import { Check, Circle } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { passwordRules, type PasswordPerson } from "@/lib/passwordPolicy";

/**
 * The sign-in security forms, used on Settings and on /auth/secure:
 *   PasswordForm      a new password, checked against the rules as it is typed
 *                     and saved through /api/auth/security (lib/staffSecurity.ts);
 *   TwoStepSetup      add an authenticator app to the account;
 *   TwoStepChallenge  enter the app's code after the password.
 * Two-step sign-in is Supabase Auth's own (TOTP), so any authenticator app works.
 */

const input =
  "w-full rounded-lg border border-brand-900/10 bg-white/75 px-3 py-2.5 text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-brand-500/25 focus:border-brand-400";
const primary = "rounded-lg bg-brand-700 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-brand-800 disabled:opacity-40";
const Problem = ({ text }: { text: string | null }) => (text ? <p role="alert" className="rounded-lg bg-critical-soft px-3 py-2 text-sm text-critical">{text}</p> : null);

/** What the server said about the password after a change (lib/staffSecurity.ts PasswordStatus). */
export type PasswordStanding = { hasFactor: boolean; passed: boolean; ready: boolean; enforced: boolean; changedAt: string | null; daysLeft: number | null; expired: boolean; mustChange: boolean; maxAgeDays: number };

export function securityStep(s: PasswordStanding): "code" | "setup" | "password" | "done" | "error" {
  if (!s.ready || typeof s.hasFactor !== "boolean" || typeof s.passed !== "boolean") return "error";
  if (s.hasFactor && !s.passed) return "code";
  if (s.enforced && !s.hasFactor) return "setup";
  if (s.mustChange) return "password";
  return "done";
}

export async function securityCall<T>(method: "GET" | "POST", body?: unknown): Promise<T> {
  const { data } = await supabaseBrowser().auth.getSession();
  const token = data.session?.access_token;
  const res = await fetch("/api/auth/security", {
    method,
    cache: "no-store",
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !json) throw new Error(json?.error ?? "That didn't work. Try again.");
  return json;
}

export function PasswordForm({ person, submitLabel = "Update password", onDone }: { person: PasswordPerson; submitLabel?: string; onDone: (standing: PasswordStanding) => void }) {
  const [pw, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rules = passwordRules(pw, person);
  const mismatch = confirm.length > 0 && confirm !== pw;
  const canSave = rules.every((r) => r.ok) && confirm === pw && !saving;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
      const standing = await securityCall<PasswordStanding>("POST", { action: "password", password: pw });
      setPw("");
      setConfirm("");
      onDone(standing);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The password wasn't saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-3">
      <Problem text={error} />
      <div>
        <label htmlFor="new-password" className="mb-1 block text-sm font-medium text-ink-secondary">
          New password
        </label>
        <input id="new-password" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} className={input} />
      </div>
      <ul className="grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2" aria-label="Password rules">
        {rules.map((r) => (
          <li key={r.key} className={clsx("flex items-center gap-1.5", r.ok ? "text-emerald-700" : "text-ink-muted")}>
            {r.ok ? <Check size={12} /> : <Circle size={12} />}
            {r.label}
          </li>
        ))}
      </ul>
      <div>
        <label htmlFor="confirm-password" className="mb-1 block text-sm font-medium text-ink-secondary">
          Type it again
        </label>
        <input id="confirm-password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={input} />
        {mismatch && <p className="mt-1 text-xs text-critical">The two don&apos;t match.</p>}
      </div>
      <p className="text-xs text-ink-muted">It can&apos;t be one of your last 10 passwords, and it runs out after a year.</p>
      <button type="submit" disabled={!canSave} className={primary}>
        {saving ? "Saving…" : submitLabel}
      </button>
    </form>
  );
}

function CodeBox({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <input
      inputMode="numeric"
      autoComplete="one-time-code"
      aria-label="6-digit code"
      placeholder="6-digit code"
      maxLength={6}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
      className={clsx(input, "max-w-[11rem] text-center text-base tracking-[0.3em]")}
    />
  );
}

/** Add an authenticator app: scan the code, then prove it works with one code from the app. */
export function TwoStepSetup({ onDone }: { onDone: () => void }) {
  const [factor, setFactor] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      const mfa = supabaseBrowser().auth.mfa;
      // A setup that was started and never finished would block a new one.
      const listed = await mfa.listFactors();
      if (!live) return;
      if (listed.error || listed.data.totp.length) {
        setError("Check your sign-in again before adding an authenticator. Reload this page.");
        return;
      }
      for (const f of listed.data.all) if (live && f.status !== "verified" && f.factor_type === "totp") await mfa.unenroll({ factorId: f.id });
      if (!live) return;
      const { data, error: failed } = await mfa.enroll({ factorType: "totp", friendlyName: `Authenticator ${new Date().toISOString().slice(0, 10)}` });
      if (!live) return;
      if (failed || !data) setError(failed?.message ?? "Two-step sign-in couldn't be started. Reload the page and try again.");
      else setFactor({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
    })().catch(() => { if (live) setError("Could not reach the sign-in service. Reload to retry."); });
    return () => {
      live = false;
    };
  }, []);

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    if (!factor || code.length !== 6) return;
    setBusy(true);
    setError(null);
    const { error: failed } = await supabaseBrowser().auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    setBusy(false);
    if (failed) {
      setCode("");
      setError("That code didn't match. Wait for the app to show a new one and type it in.");
      return;
    }
    onDone();
  }

  return (
    <form onSubmit={confirm} className="space-y-3">
      <Problem text={error} />
      <p className="text-xs text-ink-muted">Keep the QR code and setup key private. FMG will never ask you to send them.</p>
      <ol className="list-decimal space-y-1 pl-5 text-sm text-ink-secondary">
        <li>Open an authenticator app on your phone (Google Authenticator, Microsoft Authenticator, 1Password, Authy).</li>
        <li>Add an account and scan this code.</li>
        <li>Type the 6-digit code the app shows.</li>
      </ol>
      {factor ? (
        <div className="flex flex-wrap items-start gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={factor.qr} alt="QR code for your authenticator app" className="h-40 w-40 rounded-lg border border-brand-900/10 bg-white p-1.5" />
          <div className="min-w-0 flex-1 space-y-3">
            <p className="text-xs text-ink-muted">
              Can&apos;t scan it? Type this key into the app instead:
              <span className="mt-1 block select-all break-all font-mono text-[11px] text-ink">{factor.secret}</span>
            </p>
            <CodeBox value={code} onChange={setCode} />
            <div>
              <button type="submit" disabled={busy || code.length !== 6} className={primary}>
                {busy ? "Checking…" : "Turn on two-step sign-in"}
              </button>
            </div>
          </div>
        </div>
      ) : (
        !error && <p className="text-sm text-ink-muted">Getting your code ready…</p>
      )}
    </form>
  );
}

/** After the password: the code from the authenticator app already on the account. */
export function TwoStepChallenge({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (code.length !== 6) return;
    setBusy(true);
    setError(null);
    const mfa = supabaseBrowser().auth.mfa;
    const factorId = (await mfa.listFactors()).data?.totp[0]?.id;
    if (!factorId) {
      setBusy(false);
      setError("This account has no authenticator app on it any more. Reload the page.");
      return;
    }
    const { error: failed } = await mfa.challengeAndVerify({ factorId, code });
    setBusy(false);
    if (failed) {
      setCode("");
      setError("That code didn't match. Wait for the app to show a new one and type it in.");
      return;
    }
    onDone();
  }

  return (
    <form onSubmit={verify} className="space-y-3">
      <Problem text={error} />
      <p className="text-sm text-ink-secondary">Open your authenticator app and type the 6-digit code it shows for FMG.</p>
      <CodeBox value={code} onChange={setCode} />
      <div>
        <button type="submit" disabled={busy || code.length !== 6} className={primary}>
          {busy ? "Checking…" : "Continue"}
        </button>
      </div>
      <p className="text-xs text-ink-muted">Lost or replaced your phone? Ask an owner to reset two-step sign-in on your account, then set it up again.</p>
    </form>
  );
}

export type TwoStepState = { has: boolean; passed: boolean };

/** Does this account have an authenticator app, and has this session passed it? */
export async function twoStepState(): Promise<TwoStepState> {
  const { data } = await supabaseBrowser().auth.mfa.getAuthenticatorAssuranceLevel();
  return { has: data?.nextLevel === "aal2", passed: data?.currentLevel === "aal2" };
}
