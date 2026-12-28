"use client";

import { useState, useEffect } from "react";
import { Eye, EyeOff, Mail, Lock } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { useRouter } from "next/navigation";
import { getDefaultRoute } from "@/components/navConfig";
import { LogoMark } from "@/components/ui/Logo";
import { AuthBrandPanel } from "@/components/auth/AuthBrandPanel";
import { AuthArt, AuthRoot } from "@/components/auth/AuthFragrance";
import type { UserRole } from "@/components/UserContext";
import { isStaffProfile } from "@/lib/staff";

export default function SignInPage() {
  const supabase = supabaseBrowser();
  const router = useRouter();

  const [renewed, setRenewed] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("renewed")) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setRenewed(true);
      window.history.replaceState({}, "", "/auth/sign-in");
    }
    document.title = "Sign in · FMG Portal";
  }, []);

  async function signIn() {
    setLoading(true);
    setError(null);

    // Through FMG's server, which counts wrong passwords and locks the account after ten (lib/signInLock.ts).
    const res = await fetch("/api/auth/sign-in", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    }).catch(() => null);
    const answer = (await res?.json().catch(() => null)) as { access_token?: string; refresh_token?: string; error?: string } | null;

    if (!res?.ok || !answer?.access_token || !answer.refresh_token) {
      setLoading(false);
      setError(answer?.error ?? "Sign-in didn't go through. Check your connection and try again.");
      return;
    }

    const { data, error } = await supabase.auth.setSession({
      access_token: answer.access_token,
      refresh_token: answer.refresh_token,
    });

    setLoading(false);

    if (error || !data.user) {
      setError(`Sign-in didn't finish: ${error?.message ?? "no session came back"}. Try again.`);
      return;
    }

    // Fetch role to redirect to the correct landing page
    const { data: profile } = await supabase
      .from("profiles")
      .select("access, first_name")
      .eq("id", data.user.id)
      .single();

    const row = profile as { access: string | null; first_name: string | null } | null;
    // Store (shopper) accounts sign in to the same system, but not to this workspace.
    if (row?.access !== "rep" && !isStaffProfile(row)) {
      await supabase.auth.signOut();
      setError("That email is set up for shopping on our stores, not for this workspace. If you're on the team, ask an owner to add you.");
      return;
    }
    const role = row!.access as UserRole;
    router.replace(getDefaultRoute(role));
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!loading) signIn();
  }

  return (
    <AuthRoot>
      {/* LEFT — catalog lifestyle photography + FMG lockup */}
      <AuthBrandPanel />

      {/* RIGHT — sign in */}
      <main className="relative flex min-h-screen items-center justify-center overflow-hidden auth-wash px-5 py-12 lg:min-h-0">
        {/* Soft brand wash on the mobile view (no left panel there) */}
        <div className="pointer-events-none absolute inset-0 lg:hidden">
          <div className="absolute -top-24 right-0 h-[320px] w-[320px] rounded-full bg-brand-500/10 blur-3xl" />
          <div className="absolute bottom-0 -left-16 h-[280px] w-[280px] rounded-full bg-accent-500/8 blur-3xl" />
        </div>

        <div className="relative z-10 w-full max-w-[30rem]">
          {/* Form card */}
          <div className="glass-card relative overflow-hidden">
            {/* The fragrance's drawing behind the welcome, as on the dashboard header */}
            <div className="dash-ni-hero auth-card-art">
              <AuthArt />
              <div className="relative px-10 pb-9 pt-10">
              <div className="mb-6 flex items-center gap-3">
                <LogoMark size={40} className="rounded-[10px] ring-1 ring-line shadow-raised" />
                <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-accent-600">
                  Internal Portal
                </span>
              </div>
              <h1 className="font-display text-[3.25rem] leading-none text-ink">
                Welcome back
              </h1>
              <p className="mt-2.5 text-base text-ink-muted">
                {renewed ? "Password saved. Sign in with your new password and authenticator code." : "Sign in to continue to your dashboard."}
              </p>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-5 px-10 pb-10 pt-8">
              <div className="space-y-1.5">
                <label htmlFor="email" className="block text-sm font-medium text-ink-secondary">
                  Email
                </label>
                <div className="relative">
                  <Mail size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-subtle" />
                  <input
                    id="email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    autoFocus
                    required
                    aria-describedby={error ? "signin-error" : undefined}
                    className="w-full rounded-lg border border-brand-900/10 bg-white/75 pl-9 pr-3 py-3 text-base text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-brand-500/25 focus:border-brand-400 transition"
                    placeholder="you@company.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="password" className="block text-sm font-medium text-ink-secondary">
                    Password
                  </label>
                  <a
                    href="/auth/forgot-password"
                    className="text-xs text-ink-muted hover:text-brand-700 transition"
                  >
                    Forgot?
                  </a>
                </div>
                <div className="relative">
                  <Lock size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-subtle" />
                  <input
                    id="password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    aria-describedby={error ? "signin-error" : undefined}
                    className="w-full rounded-lg border border-brand-900/10 bg-white/75 pl-9 pr-10 py-3 text-base text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-brand-500/25 focus:border-brand-400 transition"
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    tabIndex={-1}
                    className="absolute inset-y-0 right-0 flex items-center pr-3 text-ink-subtle hover:text-ink-secondary transition"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              {error && (
                <p
                  id="signin-error"
                  role="alert"
                  className="rounded-lg bg-critical-soft px-3 py-2 text-sm text-critical"
                >
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={loading}
                className="mt-1 w-full rounded-lg bg-brand-700 py-3 text-base font-medium text-white hover:bg-brand-800 active:scale-[0.98] transition-all disabled:opacity-50"
              >
                {loading ? "Signing in…" : "Sign in"}
              </button>
            </form>
          </div>

          {/* What we stand for */}
          <p
            className="mt-9 text-center text-[1.6rem] leading-snug text-ink-secondary"
            style={{ fontFamily: 'var(--font-display), "Iowan Old Style", Georgia, serif' }}
          >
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
