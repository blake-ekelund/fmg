"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { useRouter } from "next/navigation";
import { LogoMark } from "@/components/ui/Logo";
import { Lock } from "lucide-react";
import { AuthBrandPanel } from "@/components/auth/AuthBrandPanel";
import { AuthArt, AuthRoot } from "@/components/auth/AuthFragrance";
import { securityCall, TwoStepChallenge, type PasswordStanding } from "@/components/auth/SecurityForms";
import { passwordProblems, passwordRules } from "@/lib/passwordPolicy";

export default function ResetPasswordPage() {
  const supabase = supabaseBrowser();
  const router = useRouter();

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [challenge, setChallenge] = useState(false);
  const [success, setSuccess] = useState(false);
  /** Exchanging the token_hash for a session — the form stays locked until this
   *  finishes, so a fast submit can't fire updateUser() before we have a
   *  session ("Auth session missing!"). */
  const [verifying, setVerifying] = useState(false);
  /** Session established (token verified, or legacy hash flow) → safe to save. */
  const [ready, setReady] = useState(false);
  /** Arrived from a rep-portal invitation (type=invite): same form, welcome wording. */
  const [invited, setInvited] = useState(false);

  // Token-hash flow: the recovery email links straight to our own domain with
  // ?token_hash=…&type=recovery (so the clickable link is app.fragrance…, not
  // supabase.co). Exchange it for a session on load so updateUser() works. The
  // legacy hash flow (session already in the URL) still works untouched.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tokenHash = params.get("token_hash");
    const type = params.get("type");
    const isInvite = type === "invite";
    setInvited(isInvite);
    document.title = isInvite ? "Create your account · FMG Portal" : "Set a new password · FMG Portal";
    if (!tokenHash || !type) {
      // No token in the URL → legacy hash flow (session set by the client) or a
      // page open with an existing session. Let the form through.
      setReady(true);
      return;
    }
    setVerifying(true);
    supabase.auth
      .verifyOtp({ type: type as "recovery", token_hash: tokenHash })
      .then(({ error }) => {
        if (error) {
          setError(
            isInvite
              ? "This invitation has expired or was already used. Ask your FMG contact to send a new one."
              : "This reset link is invalid or has expired — request a new one from the forgot-password page."
          );
        } else {
          setReady(true);
        }
        // Drop the token from the URL so a refresh/back can't replay it.
        window.history.replaceState({}, "", "/auth/reset-password");
      })
      .finally(() => setVerifying(false));
    // supabase client is stable for the page's lifetime; run once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function updatePassword() {
    setError(null);

    // The same rules as everywhere else (lib/passwordPolicy.ts); the server checks them again, with your name and your last 10.
    const problems = passwordProblems(password);
    if (problems.length) {
      setError(problems.join(" "));
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      const status = await securityCall<PasswordStanding>("GET");
      if (status.hasFactor && !status.passed) {
        setChallenge(true);
        return;
      }
      await securityCall("POST", { action: "password", password });
      setSuccess(true);
      setTimeout(() => router.push("/auth/sign-in"), 1500);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The password wasn't saved. Try again.");
    } finally {
      setLoading(false);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter" && !loading && !verifying && ready) updatePassword();
  }

  const inputClass =
    "w-full rounded-lg border border-brand-900/10 bg-white/75 pl-9 pr-3 py-3 text-base text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-brand-500/25 focus:border-brand-400 transition";

  return (
    <AuthRoot>
      {/* LEFT — catalog lifestyle photography + FMG lockup */}
      <AuthBrandPanel />

      {/* RIGHT — set a new password */}
      <main className="relative flex min-h-screen items-center justify-center overflow-hidden auth-wash px-5 py-12 lg:min-h-0">
        {/* Soft brand wash on the mobile view (no left panel there) */}
        <div className="pointer-events-none absolute inset-0 lg:hidden">
          <div className="absolute -top-24 right-0 h-[320px] w-[320px] rounded-full bg-brand-500/10 blur-3xl" />
          <div className="absolute bottom-0 -left-16 h-[280px] w-[280px] rounded-full bg-accent-500/8 blur-3xl" />
        </div>

        <div className="relative z-10 w-full max-w-[30rem]">
          {/* Form card */}
          <div className="glass-card relative overflow-hidden">
            {/* The fragrance's drawing behind the heading, as on sign-in */}
            <div className="dash-ni-hero auth-card-art">
              <AuthArt />
              <div className="relative px-10 pb-9 pt-10">
                <div className="mb-6 flex items-center gap-3">
                  <LogoMark size={40} className="rounded-[10px] ring-1 ring-line shadow-raised" />
                  <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-accent-600">
                    {invited ? "Welcome" : "Password Reset"}
                  </span>
                </div>
                {/* Kept narrow so the words stay clear of the drawing on the right */}
                <h1 className="font-display max-w-[17rem] text-[3.25rem] leading-none text-ink">
                  {invited ? "Create your account" : "Set a new password"}
                </h1>
                <p className="mt-2.5 max-w-[17rem] text-base text-ink-muted">
                  {success
                    ? "All set."
                    : invited
                      ? "Choose a password to step inside."
                      : "Choose one you haven't used here before."}
                </p>
              </div>
            </div>

            <div className="space-y-5 px-10 pb-10 pt-8">
              {challenge ? (
                <TwoStepChallenge onDone={() => { setChallenge(false); void updatePassword(); }} />
              ) : success ? (
                <div className="space-y-2 rounded-xl border border-line bg-surface-muted p-4 text-center">
                  <p className="text-sm font-medium text-ink">
                    {invited ? "Your account is ready." : "Your password has been updated."}
                  </p>
                  <p className="text-xs text-ink-muted">Redirecting you to sign in…</p>
                </div>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <label htmlFor="password" className="block text-sm font-medium text-ink-secondary">
                      New password
                    </label>
                    <div className="relative">
                      <Lock size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-subtle" />
                      <input
                        id="password"
                        type="password"
                        autoComplete="new-password"
                        className={inputClass}
                        placeholder="At least 12 characters"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        onKeyDown={handleKeyDown}
                      />
                    </div>
                    <ul className="grid gap-x-4 gap-y-0.5 pt-1 text-xs sm:grid-cols-2" aria-label="Password rules">
                      {passwordRules(password)
                        .filter((r) => r.key !== "name")
                        .map((r) => (
                          <li key={r.key} className={r.ok ? "text-emerald-700" : "text-ink-muted"}>
                            {r.ok ? "✓" : "○"} {r.label}
                          </li>
                        ))}
                      <li className="text-ink-muted">○ No part of your name</li>
                    </ul>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="confirm" className="block text-sm font-medium text-ink-secondary">
                      Confirm password
                    </label>
                    <div className="relative">
                      <Lock size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-subtle" />
                      <input
                        id="confirm"
                        type="password"
                        autoComplete="new-password"
                        className={inputClass}
                        placeholder="Re-enter your password"
                        value={confirm}
                        onChange={(e) => setConfirm(e.target.value)}
                        onKeyDown={handleKeyDown}
                      />
                    </div>
                  </div>

                  {error && (
                    <p role="alert" className="rounded-lg bg-critical-soft px-3 py-2 text-sm text-critical">
                      {error}
                    </p>
                  )}

                  <button
                    type="button"
                    onClick={updatePassword}
                    disabled={loading || verifying || !ready}
                    className="mt-1 w-full rounded-lg bg-brand-700 py-3 text-base font-medium text-white hover:bg-brand-800 active:scale-[0.98] transition-all disabled:opacity-50"
                  >
                    {verifying ? "Verifying link…" : loading ? "Saving…" : invited ? "Create account" : "Update password"}
                  </button>

                  <div className="pt-1 text-center">
                    <a href="/auth/sign-in" className="text-sm text-ink-muted hover:text-brand-700 transition">
                      Back to sign in
                    </a>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* What we stand for */}
          <p className="font-display mt-9 text-center text-[1.6rem] leading-snug text-ink-secondary">
            Authentically natural.
            <br />
            Beautifully indulgent.
          </p>

          {/* Our two stores */}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-x-6 gap-y-1 text-center">
            {["naturalinspirations.com", "sassyandco.com"].map((site) => (
              <a
                key={site}
                href={`https://${site}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm text-ink-subtle hover:text-brand-700 transition"
              >
                {site} &rarr;
              </a>
            ))}
          </div>
        </div>
      </main>
    </AuthRoot>
  );
}
