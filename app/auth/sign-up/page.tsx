"use client";

import { useEffect } from "react";
import Link from "next/link";
import { LogoMark } from "@/components/ui/Logo";
import { AuthBrandPanel } from "@/components/auth/AuthBrandPanel";
import { AuthArt, AuthRoot } from "@/components/auth/AuthFragrance";

/**
 * Nobody signs themselves up: an owner adds each person. This page says so, in
 * the same layout as sign-in.
 */
export default function SignUpPage() {
  useEffect(() => {
    document.title = "Request access · FMG Portal";
  }, []);

  return (
    <AuthRoot>
      {/* LEFT — catalog lifestyle photography + FMG lockup */}
      <AuthBrandPanel />

      {/* RIGHT — how to get an account */}
      <main className="relative flex min-h-screen items-center justify-center overflow-hidden auth-wash px-5 py-12 lg:min-h-0">
        {/* Soft brand wash on the mobile view (no left panel there) */}
        <div className="pointer-events-none absolute inset-0 lg:hidden">
          <div className="absolute -top-24 right-0 h-[320px] w-[320px] rounded-full bg-brand-500/10 blur-3xl" />
          <div className="absolute bottom-0 -left-16 h-[280px] w-[280px] rounded-full bg-accent-500/8 blur-3xl" />
        </div>

        <div className="relative z-10 w-full max-w-[30rem]">
          <div className="glass-card relative overflow-hidden">
            {/* The fragrance's drawing behind the heading, as on sign-in */}
            <div className="dash-ni-hero auth-card-art">
              <AuthArt />
              <div className="relative px-10 pb-9 pt-10">
                <div className="mb-6 flex items-center gap-3">
                  <LogoMark size={40} className="rounded-[10px] ring-1 ring-line shadow-raised" />
                  <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-accent-600">
                    Internal Portal
                  </span>
                </div>
                {/* Kept narrow so the words stay clear of the drawing on the right */}
                <h1 className="font-display max-w-[17rem] text-[3.25rem] leading-none text-ink">
                  Accounts are by invitation
                </h1>
                <p className="mt-2.5 max-w-[17rem] text-base text-ink-muted">
                  This workspace is for the FMG team and our reps.
                </p>
              </div>
            </div>

            <div className="space-y-5 px-10 pb-10 pt-8">
              <p className="text-base leading-relaxed text-ink-secondary">
                An owner sets up each account, so there is nothing to fill in here. If you should
                have access, ask an owner or your operations lead to add you.
              </p>

              <Link
                href="/auth/sign-in"
                className="block w-full rounded-lg bg-brand-700 py-3 text-center text-base font-medium text-white hover:bg-brand-800 active:scale-[0.98] transition-all"
              >
                Back to sign in
              </Link>

              <div className="pt-1 text-center">
                <Link href="/auth/forgot-password" className="text-sm text-ink-muted hover:text-brand-700 transition">
                  Already have an account? Reset your password
                </Link>
              </div>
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
