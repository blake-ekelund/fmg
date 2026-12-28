"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { getDefaultRoute } from "@/components/navConfig";
import { useUser } from "@/components/UserContext";
import { AuthBrandPanel } from "@/components/auth/AuthBrandPanel";
import { AuthRoot } from "@/components/auth/AuthFragrance";
import { PasswordForm, TwoStepChallenge, TwoStepSetup, securityCall, securityStep, type PasswordStanding } from "@/components/auth/SecurityForms";

/**
 * /auth/secure: what stands between the password and the app. One step at a
 * time, whichever applies:
 *   code      the account has an authenticator app; type its code;
 *   setup     enforcement is on and the account has none; add one;
 *   password  enforcement is on and the password predates the rules or has run out.
 * LayoutShell sends people here (components/LayoutShell.tsx); with nothing left
 * to do it sends them on to the app.
 */
type Step = "error" | "loading" | "code" | "setup" | "password" | "done";

const HEAD: Record<Exclude<Step, "loading" | "done">, { title: string; sub: string }> = {
  error: { title: "Couldn’t verify sign-in", sub: "Please retry. If your session has ended, sign out and back in." },
  code: { title: "Enter your code", sub: "Your password was right. One more step to sign in." },
  setup: { title: "Set up two-step sign-in", sub: "FMG now asks for a code from your phone as well as your password. It takes about a minute, once." },
  password: { title: "Choose a new password", sub: "Your password has to meet FMG's current rules, and it is changed once a year." },
};

export default function SecurePage() {
  const router = useRouter();
  const { realProfile, loading } = useUser();
  const [step, setStep] = useState<Step>("loading");

  const work = useCallback(async () => {
    try {
      const status = await securityCall<PasswordStanding>("GET");
      setStep(securityStep(status));
    } catch {
      setStep("error");
    }
  }, []);

  useEffect(() => {
    document.title = "Sign-in security · FMG Portal";
    // AuthGate handles signed-out visits. A cached session with a missing
    // profile must stay here with a way out instead of bouncing to sign-in.
    if (loading || !realProfile) return;
    // Fetching, then setting the step from the answer.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void work();
  }, [loading, realProfile, work]);

  useEffect(() => {
    if (step === "done" && realProfile) router.replace(getDefaultRoute(realProfile.access));
  }, [step, realProfile, router]);

  const missingProfile = !loading && !realProfile;
  const head = missingProfile ? HEAD.error : step === "loading" || step === "done" ? null : HEAD[step];

  return (
    <AuthRoot>
      <AuthBrandPanel />
      <main className="relative flex min-h-screen items-center justify-center overflow-hidden auth-wash px-5 py-12 lg:min-h-0">
        <div className="relative z-10 w-full max-w-[32rem]">
          <div className="glass-card px-9 py-9">
            {!head ? (
              <p className="text-sm text-ink-muted">Checking your sign-in…</p>
            ) : (
              <>
                <div className="mb-5 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-accent-600">
                  <ShieldCheck size={15} /> Sign-in security
                </div>
                <h1 className="font-display text-[2.4rem] leading-none text-ink">{head.title}</h1>
                <p className="mb-6 mt-2.5 text-sm text-ink-muted">{head.sub}</p>
                {(missingProfile || step === "error") && <button type="button" className="glass-btn" onClick={() => missingProfile ? window.location.reload() : void work()}>Try again</button>}
                {!missingProfile && step === "code" && <TwoStepChallenge onDone={() => void work()} />}
                {!missingProfile && step === "setup" && <TwoStepSetup onDone={() => void work()} />}
                {!missingProfile && step === "password" && (
                  <PasswordForm
                    person={{ firstName: realProfile?.first_name, email: realProfile?.email }}
                    submitLabel="Save and sign in again"
                    onDone={async () => {
                      await supabaseBrowser().auth.signOut({ scope: "local" }).catch(() => {});
                      window.location.replace("/auth/sign-in?renewed=1");
                    }}
                  />
                )}
                <button
                  type="button"
                  onClick={async () => {
                    await supabaseBrowser().auth.signOut();
                    router.replace("/auth/sign-in");
                  }}
                  className="mt-6 text-xs text-ink-muted underline hover:text-ink"
                >
                  Sign out
                </button>
              </>
            )}
          </div>
        </div>
      </main>
    </AuthRoot>
  );
}
