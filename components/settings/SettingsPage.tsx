"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  Mail,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ExternalLink,
  User,
  Save,
  PenLine,
  Palette,
  Users as UsersIcon,
  KeyRound,
  Send,
  Bell,
  Lock,
  Shield,
  Camera,
  Trash2,
} from "lucide-react";
import clsx from "clsx";
import { supabase } from "@/lib/supabaseClient";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { useUser } from "@/components/UserContext";
import { PasswordForm, TwoStepSetup, securityCall, twoStepState, type PasswordStanding } from "@/components/auth/SecurityForms";
import PageMeta from "@/components/PageMeta";
import { FormSkeleton, ListSkeleton } from "@/components/Skeletons";
import { uploadEmailImage } from "@/components/templates/uploadEmailImage";

import SecurityCenter from "@/components/settings/SecurityCenter";
import TeamSection from "@/components/company/team/TeamSection";
import PlatformsSection from "@/components/company/platform/PlatformsSection";

type SectionKey =
  | "profile"
  | "email-signature"
  | "email-connection"
  | "change-password"
  | "security"
  | "notifications"
  | "team"
  | "system-sender"
  | "platforms"
  | "brands";

type SectionDef = {
  key: SectionKey;
  label: string;
  group: "personal" | "company";
  icon: React.ReactNode;
  render: () => React.ReactNode;
};

type OutlookStatus =
  | { state: "loading" }
  | { state: "disconnected" }
  | {
      state: "connected";
      email: string;
      displayName: string | null;
      status: "connected" | "needs_reconnect";
      lastError: string | null;
      connectedAt: string | null;
    };

async function authHeader(): Promise<Record<string, string>> {
  const sb = supabaseBrowser();
  const { data } = await sb.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

const SECTIONS: SectionDef[] = [
  {
    key: "profile",
    label: "Profile",
    group: "personal",
    icon: <User size={14} />,
    render: () => <ProfileCard />,
  },
  {
    key: "email-signature",
    label: "Email signature",
    group: "personal",
    icon: <PenLine size={14} />,
    render: () => <EmailSignatureCard />,
  },
  {
    key: "email-connection",
    label: "Email connection",
    group: "personal",
    icon: <Mail size={14} />,
    render: () => <OutlookCard />,
  },
  {
    key: "notifications",
    label: "Notifications",
    group: "personal",
    icon: <Bell size={14} />,
    render: () => <NotificationPrefsCard />,
  },
  {
    key: "change-password",
    label: "Password & sign-in",
    group: "personal",
    icon: <Lock size={14} />,
    render: () => (
      <div className="space-y-5">
        <ChangePasswordCard />
        <TwoStepCard />
      </div>
    ),
  },
  {
    key: "security",
    label: "Security plan",
    group: "personal",
    icon: <Shield size={14} />,
    render: () => <SecurityCenter />,
  },
  {
    key: "team",
    label: "Team",
    group: "company",
    icon: <UsersIcon size={14} />,
    render: () => (
      <CardShell
        icon={<UsersIcon size={15} />}
        title="Team"
        subtitle="Invite teammates and set their access level"
      >
        <TeamSection />
      </CardShell>
    ),
  },
  {
    key: "system-sender",
    label: "Automated email",
    group: "company",
    icon: <Send size={14} />,
    render: () => <SystemSenderCard />,
  },
  {
    key: "platforms",
    label: "Platforms & logins",
    group: "company",
    icon: <KeyRound size={14} />,
    render: () => (
      <CardShell
        icon={<KeyRound size={15} />}
        title="Platforms & logins"
        subtitle="Shared credentials for the tools your team uses"
      >
        <PlatformsSection />
      </CardShell>
    ),
  },
  {
    key: "brands",
    label: "Brand settings",
    group: "company",
    icon: <Palette size={14} />,
    render: () => <BrandSettingsCard />,
  },
];

export default function SettingsPage() {
  const { profile } = useUser();
  const isAdmin = profile?.access === "owner" || profile?.access === "admin";
  const params = useSearchParams();

  const visibleSections = useMemo(
    () =>
      SECTIONS.filter((s) => (s.group === "company" ? isAdmin : true)),
    [isAdmin],
  );

  // Determine active section from URL. Default to "profile". If an OAuth
  // return param is present and no explicit section was set, deep-link to the
  // email-connection panel so the success/error banner is visible.
  const requested = params.get("section") as SectionKey | null;
  const hasOutlookParam = params.get("outlook") !== null;
  const fallback: SectionKey = hasOutlookParam ? "email-connection" : "profile";
  const active =
    visibleSections.find((s) => s.key === requested) ??
    visibleSections.find((s) => s.key === fallback) ??
    visibleSections[0];

  const personal = visibleSections.filter((s) => s.group === "personal");
  const company = visibleSections.filter((s) => s.group === "company");

  return (
    <div className="px-4 md:px-8 py-4 md:py-5">
      <PageMeta
        title="Settings"
        description={isAdmin ? "Your profile and email setup, plus company-wide settings." : "Your profile, email signature, and email connection."}
      />
      <div className="grid grid-cols-1 md:grid-cols-[240px_1fr] gap-4 md:gap-6">
        {/* Side nav */}
        <nav className="md:sticky md:top-20 md:self-start">
          {/* Mobile: horizontal scrolling pill row */}
          <div className="md:hidden -mx-4 px-4 overflow-x-auto">
            <div className="flex gap-1.5 pb-1">
              {visibleSections.map((s) => (
                <SectionLink
                  key={s.key}
                  section={s}
                  active={active.key === s.key}
                  variant="pill"
                />
              ))}
            </div>
          </div>

          {/* Desktop: grouped vertical nav */}
          <div className="glass-card hidden space-y-5 p-3 md:block">
            <NavGroup label="Personal">
              {personal.map((s) => (
                <SectionLink
                  key={s.key}
                  section={s}
                  active={active.key === s.key}
                  variant="list"
                />
              ))}
            </NavGroup>
            {company.length > 0 && (
              <NavGroup label="Company">
                {company.map((s) => (
                  <SectionLink
                    key={s.key}
                    section={s}
                    active={active.key === s.key}
                    variant="list"
                  />
                ))}
              </NavGroup>
            )}
          </div>
        </nav>

        {/* Active section content */}
        <div className="min-w-0">{active.render()}</div>
      </div>
    </div>
  );
}

/* ─── Side nav primitives ─── */

function NavGroup({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-subtle">
        {label}
      </div>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

function SectionLink({
  section,
  active,
  variant,
}: {
  section: SectionDef;
  active: boolean;
  variant: "list" | "pill";
}) {
  if (variant === "pill") {
    return (
      <Link
        href={`/settings?section=${section.key}`}
        scroll={false}
        className={clsx(
          "shrink-0 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium border transition",
          active
            ? "bg-brand-700 text-white border-brand-700 shadow-sm"
            : "bg-white/70 text-ink-secondary border-white/90 shadow-sm hover:text-ink",
        )}
      >
        {section.icon}
        {section.label}
      </Link>
    );
  }
  return (
    <Link
      href={`/settings?section=${section.key}`}
      scroll={false}
      className={clsx(
        "flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition-colors",
        active
          ? "bg-brand-700 text-white font-medium shadow-sm"
          : "text-ink-secondary hover:bg-white/80 hover:text-ink",
      )}
    >
      <span className={active ? "text-white" : "text-ink-subtle"}>
        {section.icon}
      </span>
      <span className="truncate">{section.label}</span>
    </Link>
  );
}

/* ─── Automated-mail sender ───────────────────────────────────────────────── */

type SystemSenderState = {
  designated_user_id: string | null;
  effective_user_id: string | null;
  is_fallback: boolean;
  mailboxes: Array<{
    user_id: string;
    email: string;
    display_name: string | null;
    connected_at: string;
  }>;
};

/**
 * Everyone's own sends already go from their own mailbox. This only governs
 * mail with no person behind it — automations without an owner, the Fishbowl
 * digest, storefront order notifications — which previously went from whichever
 * connected mailbox the database happened to return first.
 */
function SystemSenderCard() {
  const [state, setState] = useState<SystemSenderState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/email/system-sender", { headers: await authHeader() });
      const json = await res.json();
      if (res.ok) setState(json as SystemSenderState);
      else setError(json?.error ?? `Failed to load (${res.status})`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function choose(userId: string | null) {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/email/system-sender", {
        method: "PUT",
        headers: { ...(await authHeader()), "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: userId }),
      });
      const json = await res.json();
      if (!res.ok) setError(json?.error ?? `Save failed (${res.status})`);
      else {
        setSavedAt(Date.now());
        await load();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <CardShell
      icon={<Send size={15} />}
      title="Automated email sender"
      subtitle="Which mailbox automations, digests, and order notifications send from"
      iconTone="violet"
    >
      <Banner banner={error ? { kind: "error", text: error } : null} />

      <p className="mb-4 text-xs leading-relaxed text-ink-muted">
        Emails you send yourself always go from your own connected mailbox — this
        doesn&apos;t change that. It only covers mail the system sends on its own,
        where there&apos;s no signed-in user to send as.
      </p>

      {loading ? (
        <ListSkeleton
          rows={2}
          avatar={false}
          className="rounded-lg border border-brand-900/10"
          label="Loading mailboxes…"
        />
      ) : !state || state.mailboxes.length === 0 ? (
        <div className="rounded-lg border border-dashed border-brand-900/10 px-4 py-6 text-center">
          <div className="text-xs font-medium text-ink-secondary">
            No connected mailboxes
          </div>
          <p className="mt-1 text-[11px] text-ink-subtle">
            Someone needs to connect Outlook under Email connection before
            automated mail can send.
          </p>
        </div>
      ) : (
        <>
          {state.is_fallback && (
            <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-800">
              No mailbox is designated, so automated mail currently goes from the
              oldest connected one. Pick one below to make it explicit — otherwise
              it changes as mailboxes are connected or disconnected.
            </div>
          )}

          <ul className="divide-y divide-brand-900/6 rounded-lg border border-brand-900/10">
            {state.mailboxes.map((m) => {
              const isDesignated = state.designated_user_id === m.user_id;
              const isEffective = state.effective_user_id === m.user_id;
              return (
                <li key={m.user_id}>
                  <button
                    onClick={() => choose(m.user_id)}
                    disabled={saving}
                    className={clsx(
                      "flex w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-white disabled:opacity-60",
                      isDesignated && "bg-brand-50/50",
                    )}
                  >
                    <span
                      className={clsx(
                        "h-3.5 w-3.5 shrink-0 rounded-full border",
                        isDesignated ? "border-[5px] border-brand-700" : "border-brand-900/10",
                      )}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-medium text-ink">
                        {m.display_name || m.email}
                      </span>
                      {m.display_name && (
                        <span className="block truncate text-[11px] text-ink-muted">
                          {m.email}
                        </span>
                      )}
                    </span>
                    {isEffective && !isDesignated && (
                      <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-700">
                        in use (fallback)
                      </span>
                    )}
                    {isDesignated && (
                      <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                        in use
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="mt-3 flex items-center justify-between gap-3">
            <span className="text-[11px] text-ink-subtle">
              {savedAt && Date.now() - savedAt < 4000 ? "Saved." : " "}
            </span>
            {state.designated_user_id && (
              <button
                onClick={() => choose(null)}
                disabled={saving}
                className="text-[11px] font-medium text-ink-muted transition hover:text-ink disabled:opacity-50"
              >
                Clear selection
              </button>
            )}
          </div>
        </>
      )}
    </CardShell>
  );
}

function CardShell({
  icon,
  title,
  subtitle,
  children,
  iconTone = "gray",
}: {
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  iconTone?: "gray" | "blue" | "amber" | "violet";
}) {
  // Every card wears the brand colour now; the tone is kept so callers don't change.
  void iconTone;
  const toneClasses = "bg-gradient-to-br from-brand-100 to-brand-50 text-brand-700";
  return (
    <div className="glass-card overflow-hidden">
      <div className="flex items-center gap-3.5 border-b border-brand-900/6 px-6 py-4">
        <div
          className={
            "h-10 w-10 shrink-0 rounded-xl flex items-center justify-center " + toneClasses
          }
        >
          {icon}
        </div>
        <div>
          <h2 className="font-display text-[1.6rem] leading-tight text-ink">{title}</h2>
          {subtitle && (
            <p className="text-xs text-ink-muted">{subtitle}</p>
          )}
        </div>
      </div>
      <div className="px-6 py-6">{children}</div>
    </div>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className="text-xs font-medium text-ink-secondary mb-1 block">
        {label}
        {hint && (
          <span className="ml-1.5 font-normal text-ink-subtle">— {hint}</span>
        )}
      </label>
      {children}
    </div>
  );
}

function Banner({
  banner,
}: {
  banner: { kind: "ok" | "error"; text: string } | null;
}) {
  if (!banner) return null;
  return (
    <div
      className={
        "rounded-lg border px-3 py-2 text-xs " +
        (banner.kind === "ok"
          ? "border-green-200 bg-green-50 text-green-700"
          : "border-red-200 bg-red-50 text-red-700")
      }
    >
      {banner.text}
    </div>
  );
}

/* ─── Profile ─── */

function ProfileCard() {
  const { profile, reload } = useUser();
  const [nameEdit, setNameEdit] = useState<{ id: string; original: string; value: string } | null>(null);
  const firstName = nameEdit && nameEdit.id === profile?.id && nameEdit.original === profile.first_name
    ? nameEdit.value : profile?.first_name ?? "";
  const [saving, setSaving] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [banner, setBanner] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  const dirty = !!firstName.trim() && firstName.trim() !== (profile?.first_name ?? "").trim();

  async function setAvatar(url: string | null) {
    if (!profile) return;
    setAvatarBusy(true);
    setBanner(null);
    const { error } = await supabase.from("profiles").update({ avatar_url: url }).eq("id", profile.id);
    if (error) {
      setBanner({
        kind: "error",
        text: /avatar_url/i.test(error.message)
          ? "Profile photos aren't switched on yet — ask Blake to run the database update."
          : error.message,
      });
    } else {
      reload();
    }
    setAvatarBusy(false);
  }

  async function onPickAvatar(file: File | null) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setBanner({ kind: "error", text: "That file isn't an image." });
      return;
    }
    setAvatarBusy(true);
    setBanner(null);
    const res = await uploadEmailImage(file, "avatars");
    if ("error" in res) {
      setBanner({ kind: "error", text: res.error });
      setAvatarBusy(false);
      return;
    }
    await setAvatar(res.url);
  }

  const initial = ((profile?.first_name || profile?.email || "?").trim()[0] ?? "?").toUpperCase();

  async function save() {
    if (!profile || !dirty) return;
    setSaving(true);
    setBanner(null);
    const { error } = await supabase
      .from("profiles")
      .update({ first_name: firstName.trim() })
      .eq("id", profile.id);
    if (error) {
      setBanner({ kind: "error", text: error.message });
    } else {
      setBanner({ kind: "ok", text: "Saved." });
      reload();
    }
    setSaving(false);
  }

  return (
    <CardShell
      icon={<User size={15} />}
      title="Profile"
      subtitle="How you appear inside the portal"
    >
      <div className="space-y-4">
        <Banner banner={banner} />

        <Field label="Profile photo" hint="JPG or PNG">
          <div className="flex items-center gap-4">
            {profile?.avatar_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={profile.avatar_url}
                style={{borderRadius:"50%",aspectRatio:"1/1",flexShrink:0}}
                alt="Your profile photo"
                className="h-16 w-16 rounded-full object-cover ring-1 ring-brand-900/10"
              />
            ) : (
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-700 text-lg font-semibold text-white">
                {initial}
              </div>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                void onPickAvatar(e.target.files?.[0] ?? null);
                e.target.value = "";
              }}
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={avatarBusy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-brand-900/10 bg-white/75 px-3 py-2 text-xs font-medium text-ink-secondary transition hover:bg-white hover:border-brand-900/20 disabled:opacity-50"
              >
                {avatarBusy ? <Loader2 size={13} className="animate-spin" /> : <Camera size={13} />}
                {profile?.avatar_url ? "Change" : "Upload"}
              </button>
              {profile?.avatar_url && (
                <button
                  type="button"
                  onClick={() => setAvatar(null)}
                  disabled={avatarBusy}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium text-ink-muted transition hover:bg-brand-50/80 hover:text-red-600 disabled:opacity-50"
                >
                  <Trash2 size={13} />
                  Remove
                </button>
              )}
            </div>
          </div>
        </Field>

        <div className="grid gap-4 md:grid-cols-2">
        <Field label="Display name">
          <input
            value={firstName}
            onChange={(e) => profile && setNameEdit({ id: profile.id, original: profile.first_name, value: e.target.value })}
            placeholder="Your first name"
            className="w-full rounded-lg border border-brand-900/10 bg-white/75 px-3 py-2 text-sm placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-brand-500/25"
          />
        </Field>

        <Field label="Email">
          <input
            value={profile?.email ?? ""}
            readOnly
            className="w-full rounded-lg border border-brand-900/10 bg-brand-50/50 px-3 py-2 text-sm text-ink-muted cursor-not-allowed"
          />
        </Field>
        </div>

        <Field label="Role">
          <div className="inline-flex items-center rounded-md bg-brand-900/6 px-2.5 py-1 text-xs font-medium text-ink-secondary capitalize">
            {profile?.access ?? "—"}
          </div>
        </Field>

        <div className="flex justify-end pt-1">
          <SaveButton onClick={save} disabled={!dirty} saving={saving} />
        </div>
      </div>
    </CardShell>
  );
}

/* ─── Email signature ─── */

function EmailSignatureCard() {
  const { profile, reload } = useUser();
  const [signature, setSignature] = useState("");
  const [original, setOriginal] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!profile) return;
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("email_signature")
        .eq("id", profile.id)
        .single();
      if (cancelled) return;
      if (error) {
        setBanner({ kind: "error", text: error.message });
        setLoading(false);
        return;
      }
      const sig = (data as { email_signature: string | null } | null)
        ?.email_signature ?? "";
      setSignature(sig);
      setOriginal(sig);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [profile]);

  const dirty = signature !== original;

  async function save() {
    if (!profile || !dirty) return;
    setSaving(true);
    setBanner(null);
    const value = signature.trim().length === 0 ? null : signature;
    const { error } = await supabase
      .from("profiles")
      .update({ email_signature: value })
      .eq("id", profile.id);
    if (error) {
      setBanner({ kind: "error", text: error.message });
    } else {
      setBanner({ kind: "ok", text: "Saved." });
      setOriginal(value ?? "");
      reload();
    }
    setSaving(false);
  }

  return (
    <CardShell
      icon={<PenLine size={15} />}
      title="Email signature"
      subtitle="Appended to emails you send from the portal"
    >
      <div className="space-y-4">
        <Banner banner={banner} />

        {loading ? (
          <FormSkeleton fields={2} label="Loading signature…" />
        ) : (
          <>
            <Field
              label="Signature"
              hint="Plain text. Newlines are preserved."
            >
              <textarea
                value={signature}
                onChange={(e) => setSignature(e.target.value)}
                rows={5}
                placeholder={`Best,\n${profile?.first_name ?? "Your name"}\nFragrance Marketing Group`}
                className="w-full rounded-lg border border-brand-900/10 bg-white/75 px-3 py-2 text-sm placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-brand-500/25 resize-y font-mono"
              />
            </Field>

            <div className="flex justify-end">
              <SaveButton
                onClick={save}
                disabled={!dirty}
                saving={saving}
              />
            </div>
          </>
        )}
      </div>
    </CardShell>
  );
}

/* ─── Outlook ─── */

function OutlookCard() {
  const [outlook, setOutlook] = useState<OutlookStatus>({ state: "loading" });
  const [busy, setBusy] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [banner, setBanner] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/email/outlook/status", {
        headers: await authHeader(),
      });
      if (!res.ok) {
        setOutlook({ state: "disconnected" });
        return;
      }
      const json = await res.json();
      if (json?.connected) {
        setOutlook({
          state: "connected",
          email: json.email,
          displayName: json.displayName ?? null,
          status: json.status,
          lastError: json.lastError ?? null,
          connectedAt: json.connectedAt ?? null,
        });
      } else {
        setOutlook({ state: "disconnected" });
      }
    } catch {
      setOutlook({ state: "disconnected" });
    }
  }, []);

  useEffect(() => {
    refresh();
    const params = new URLSearchParams(window.location.search);
    const result = params.get("outlook");
    const reason = params.get("reason");
    if (result === "connected") {
      setBanner({ kind: "ok", text: "Outlook connected." });
    } else if (result === "error") {
      setBanner({
        kind: "error",
        text: reason
          ? `Couldn't connect Outlook: ${reason}`
          : "Couldn't connect Outlook.",
      });
    }
    if (result) {
      const url = new URL(window.location.href);
      url.searchParams.delete("outlook");
      url.searchParams.delete("reason");
      window.history.replaceState(null, "", url.toString());
    }
  }, [refresh]);

  async function connect() {
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch("/api/email/outlook/connect", {
        method: "POST",
        headers: {
          ...(await authHeader()),
          "Content-Type": "application/json",
        },
      });
      const json = await res.json();
      if (!res.ok || !json?.url) {
        setBanner({
          kind: "error",
          text: `Could not start: ${json?.error ?? res.status}`,
        });
        setBusy(false);
        return;
      }
      window.location.href = json.url;
    } catch (e) {
      setBanner({
        kind: "error",
        text: e instanceof Error ? e.message : String(e),
      });
      setBusy(false);
    }
  }

  async function performDisconnect() {
    setConfirmDisconnect(false);
    setBusy(true);
    try {
      const res = await fetch("/api/email/outlook/disconnect", {
        method: "POST",
        headers: await authHeader(),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setBanner({
          kind: "error",
          text: `Disconnect failed: ${json?.error ?? res.status}`,
        });
      } else {
        setBanner({ kind: "ok", text: "Outlook disconnected." });
        await refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  const connectedEmail =
    outlook.state === "connected" ? outlook.email : null;

  return (
    <>
      <DisconnectModal
        open={confirmDisconnect}
        email={connectedEmail}
        onCancel={() => setConfirmDisconnect(false)}
        onConfirm={performDisconnect}
      />
      <CardShell
        icon={<Mail size={15} />}
        iconTone="blue"
        title="Email connection"
        subtitle="Send and receive customer email through your own mailbox"
      >
      <div className="space-y-4">
        <Banner banner={banner} />

        <div className="flex items-start justify-between gap-4 rounded-lg border border-brand-900/6 px-4 py-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-50 text-brand-700 shrink-0">
              <Mail size={18} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <div className="text-sm font-semibold text-ink">
                  Microsoft Outlook
                </div>
                <StatusPill status={outlook} />
              </div>
              <p className="text-xs text-ink-muted mt-0.5 max-w-md">
                Lets the portal send on your behalf, so customers reply
                straight to you in Outlook. The portal only sends — it never
                reads your mailbox.
              </p>
              {outlook.state === "connected" && (
                <div className="mt-2 text-xs text-ink-secondary">
                  Connected as{" "}
                  <span className="font-medium text-ink">
                    {outlook.email}
                  </span>
                  {outlook.connectedAt && (
                    <span className="text-ink-subtle">
                      {" "}
                      · since{" "}
                      {new Date(outlook.connectedAt).toLocaleDateString()}
                    </span>
                  )}
                  {outlook.status === "needs_reconnect" &&
                    outlook.lastError && (
                      <div className="text-amber-600 mt-0.5">
                        Needs reconnect: {outlook.lastError}
                      </div>
                    )}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {outlook.state === "loading" && (
              <div className="inline-flex items-center gap-2 text-xs text-ink-subtle">
                <Loader2 size={14} className="animate-spin" />
                Checking…
              </div>
            )}
            {outlook.state === "disconnected" && (
              <button
                onClick={connect}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 text-white px-3.5 py-2 text-xs font-medium hover:bg-brand-800 transition disabled:opacity-50"
              >
                {busy ? "Starting…" : "Connect Outlook"}
                <ExternalLink size={12} />
              </button>
            )}
            {outlook.state === "connected" && (
              <>
                {outlook.status === "needs_reconnect" && (
                  <button
                    onClick={connect}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 text-white px-3.5 py-2 text-xs font-medium hover:bg-amber-600 transition disabled:opacity-50"
                  >
                    Reconnect
                  </button>
                )}
                <button
                  onClick={() => setConfirmDisconnect(true)}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-brand-900/10 bg-white/75 px-3.5 py-2 text-xs font-medium text-ink-secondary hover:bg-white hover:border-brand-900/20 transition disabled:opacity-50"
                >
                  Disconnect
                </button>
              </>
            )}
          </div>
        </div>
      </div>
      </CardShell>
    </>
  );
}

function DisconnectModal({
  open,
  email,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  email: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onCancel();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
      <div
        className="absolute inset-0 bg-black/30 backdrop-blur-[2px]"
        onClick={onCancel}
      />
      <div className="relative w-full max-w-md rounded-2xl border border-white bg-white shadow-xl">
        <div className="px-6 py-4 border-b border-brand-900/6">
          <h2 className="font-display text-2xl leading-tight text-ink">
            Disconnect Outlook?
          </h2>
        </div>

        <div className="px-6 py-5 space-y-3">
          <p className="text-sm text-ink-secondary">
            You&apos;re about to disconnect:
          </p>
          <div className="rounded-lg border border-brand-900/10 bg-brand-50/50 px-4 py-2 text-sm font-medium text-ink inline-flex items-center gap-2">
            <Mail size={14} className="text-ink-subtle" />
            {email ?? "your Outlook mailbox"}
          </div>
          <ul className="text-xs text-ink-muted space-y-1 pl-1 mt-2">
            <li>· You won&apos;t be able to send portal emails until you reconnect.</li>
            <li>· Emails you already sent stay on the customer record.</li>
            <li>· Your Outlook mailbox is untouched.</li>
          </ul>
        </div>

        <div className="px-6 py-3 border-t border-brand-900/6 flex justify-end gap-2">
          <button
            onClick={onCancel}
            className="rounded-lg px-3 py-2 text-sm font-medium text-ink-secondary hover:bg-brand-50/80 transition"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            className="rounded-lg bg-red-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-red-700 transition"
          >
            Disconnect
          </button>
        </div>
      </div>
    </div>
  );
}

function StatusPill({ status }: { status: OutlookStatus }) {
  if (status.state === "loading") return null;
  if (status.state === "disconnected") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-brand-900/6 px-2 py-0.5 text-[10px] font-medium text-ink-muted">
        Not connected
      </span>
    );
  }
  if (status.status === "needs_reconnect") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-700">
        <AlertTriangle size={10} />
        Needs reconnect
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-medium text-green-700">
      <CheckCircle2 size={10} />
      Connected
    </span>
  );
}

/* ─── Brand settings ─── */

type BrandKey = "NI" | "Sassy";
type BrandRow = {
  brand: BrandKey;
  display_name: string;
  primary_color: string;
  sender_name: string;
};

const BRAND_KEYS: BrandKey[] = ["NI", "Sassy"];

function BrandSettingsCard() {
  const [rows, setRows] = useState<Record<BrandKey, BrandRow> | null>(null);
  const [originals, setOriginals] = useState<Record<BrandKey, BrandRow> | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from("brand_settings")
        .select("brand, display_name, primary_color, sender_name");
      if (cancelled) return;
      if (error) {
        setBanner({ kind: "error", text: error.message });
        setLoading(false);
        return;
      }
      const map = {} as Record<BrandKey, BrandRow>;
      for (const b of BRAND_KEYS) {
        map[b] = {
          brand: b,
          display_name: "",
          primary_color: "",
          sender_name: "",
        };
      }
      for (const r of (data ?? []) as Array<{
        brand: BrandKey;
        display_name: string | null;
        primary_color: string | null;
        sender_name: string | null;
      }>) {
        if (!BRAND_KEYS.includes(r.brand)) continue;
        map[r.brand] = {
          brand: r.brand,
          display_name: r.display_name ?? "",
          primary_color: r.primary_color ?? "",
          sender_name: r.sender_name ?? "",
        };
      }
      setRows(map);
      setOriginals(JSON.parse(JSON.stringify(map)));
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const dirty = useMemo(() => {
    if (!rows || !originals) return false;
    return BRAND_KEYS.some((b) => {
      const a = rows[b];
      const o = originals[b];
      return (
        a.display_name !== o.display_name ||
        a.primary_color !== o.primary_color ||
        a.sender_name !== o.sender_name
      );
    });
  }, [rows, originals]);

  function update(brand: BrandKey, key: keyof BrandRow, value: string) {
    if (!rows) return;
    setRows({ ...rows, [brand]: { ...rows[brand], [key]: value } });
  }

  async function save() {
    if (!rows || !dirty) return;
    setSaving(true);
    setBanner(null);
    const payload = BRAND_KEYS.map((b) => ({
      brand: b,
      display_name: rows[b].display_name.trim() || null,
      primary_color: rows[b].primary_color.trim() || null,
      sender_name: rows[b].sender_name.trim() || null,
      updated_at: new Date().toISOString(),
    }));
    const { error } = await supabase
      .from("brand_settings")
      .upsert(payload, { onConflict: "brand" });
    if (error) {
      setBanner({ kind: "error", text: error.message });
    } else {
      setBanner({ kind: "ok", text: "Saved." });
      setOriginals(JSON.parse(JSON.stringify(rows)));
    }
    setSaving(false);
  }

  return (
    <CardShell
      icon={<Palette size={15} />}
      iconTone="violet"
      title="Brand settings"
      subtitle="Display name, accent color, and sender name per brand"
    >
      <div className="space-y-4">
        <Banner banner={banner} />

        {loading || !rows ? (
          <FormSkeleton fields={BRAND_KEYS.length} label="Loading brands…" />
        ) : (
          <>
            <div className="space-y-3">
              {BRAND_KEYS.map((b) => (
                <BrandRowEditor
                  key={b}
                  row={rows[b]}
                  onChange={(key, val) => update(b, key, val)}
                />
              ))}
            </div>

            <div className="flex justify-end pt-1">
              <SaveButton
                onClick={save}
                disabled={!dirty}
                saving={saving}
              />
            </div>
          </>
        )}
      </div>
    </CardShell>
  );
}

function BrandRowEditor({
  row,
  onChange,
}: {
  row: BrandRow;
  onChange: (key: keyof BrandRow, val: string) => void;
}) {
  const swatch = row.primary_color || "#e5e7eb";
  return (
    <div className="rounded-lg border border-brand-900/6 px-4 py-3 space-y-3">
      <div className="flex items-center gap-2">
        <div
          className="h-5 w-5 rounded-full border border-brand-900/10 shrink-0"
          style={{ background: swatch }}
        />
        <div className="text-sm font-semibold text-ink">{row.brand}</div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Field label="Display name">
          <input
            value={row.display_name}
            onChange={(e) => onChange("display_name", e.target.value)}
            placeholder={row.brand}
            className="w-full rounded-lg border border-brand-900/10 bg-white/75 px-3 py-2 text-sm placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-brand-500/25"
          />
        </Field>

        <Field label="Primary color">
          <div className="flex items-center gap-2">
            <input
              type="color"
              value={row.primary_color || "#000000"}
              onChange={(e) => onChange("primary_color", e.target.value)}
              className="h-9 w-12 rounded-md border border-brand-900/10 cursor-pointer p-0.5 bg-white shrink-0"
            />
            <input
              value={row.primary_color}
              onChange={(e) => onChange("primary_color", e.target.value)}
              placeholder="#ff6b35"
              className="w-full rounded-lg border border-brand-900/10 bg-white/75 px-3 py-2 text-sm placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-brand-500/25 font-mono"
            />
          </div>
        </Field>

        <Field label="Sender name">
          <input
            value={row.sender_name}
            onChange={(e) => onChange("sender_name", e.target.value)}
            placeholder="Marketing Team"
            className="w-full rounded-lg border border-brand-900/10 bg-white/75 px-3 py-2 text-sm placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-brand-500/25"
          />
        </Field>
      </div>
    </div>
  );
}

/* ─── Change password ─── */

function ChangePasswordCard() {
  const { realProfile } = useUser();
  const [standing, setStanding] = useState<PasswordStanding | null>(null);
  const [banner, setBanner] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    let live = true;
    securityCall<PasswordStanding>("GET")
      .then((s) => live && setStanding(s))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const age = !standing
    ? null
    : standing.changedAt === null
      ? "Your password was set before the current rules. Choosing a new one here brings it up to date."
      : standing.expired
        ? "Your password has run out. Choose a new one."
        : `Last changed ${new Date(standing.changedAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}. It runs out in ${standing.daysLeft} ${standing.daysLeft === 1 ? "day" : "days"}.`;

  return (
    <CardShell icon={<Lock size={15} />} title="Password" subtitle="Change the password you sign in with">
      <div className="max-w-xl space-y-4">
        <Banner banner={banner} />
        {age && <p className="text-xs text-ink-muted">{age}</p>}
        <PasswordForm
          person={{ firstName: realProfile?.first_name, email: realProfile?.email }}
          onDone={(s) => {
            setStanding(s);
            setBanner({ kind: "ok", text: "Password updated." });
          }}
        />
      </div>
    </CardShell>
  );
}

/* ─── Two-step sign-in ─── */

function TwoStepCard() {
  const [state, setState] = useState<{ has: boolean; passed: boolean } | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [enforced, setEnforced] = useState(true);

  const read = useCallback(() => {
    void twoStepState().then(setState);
  }, []);
  useEffect(() => {
    read();
    securityCall<PasswordStanding>("GET")
      .then((s) => setEnforced(s.enforced))
      .catch(() => undefined);
  }, [read]);

  async function remove() {
    setBusy(true);
    setBanner(null);
    const mfa = supabaseBrowser().auth.mfa;
    const factors = (await mfa.listFactors()).data?.totp ?? [];
    let failed: string | null = null;
    for (const f of factors) {
      const { error } = await mfa.unenroll({ factorId: f.id });
      if (error) failed = error.message;
    }
    setBusy(false);
    setBanner(failed ? { kind: "error", text: `It wasn't turned off: ${failed}` } : { kind: "ok", text: "Two-step sign-in is off. Signing in now takes only your password." });
    read();
  }

  return (
    <CardShell icon={<Shield size={15} />} title="Two-step sign-in" subtitle="A code from your phone as well as your password">
      <div className="max-w-xl space-y-4">
        <Banner banner={banner} />
        {!state ? (
          <p className="text-sm text-ink-muted">Checking…</p>
        ) : state.has ? (
          <>
            <p className="text-sm text-ink-secondary">
              <span className="font-medium text-emerald-700">On.</span> Each time you sign in, FMG asks for the 6-digit code from your authenticator app.
            </p>
            {enforced ? (
              <p className="text-xs text-ink-muted">FMG requires it for everyone on the team, so it can&apos;t be turned off. Got a new phone? Ask an owner to reset it, then set it up again.</p>
            ) : (
              <button type="button" onClick={() => void remove()} disabled={busy} className="glass-btn disabled:opacity-40">
                {busy ? "Turning off…" : "Turn off"}
              </button>
            )}
          </>
        ) : adding ? (
          <TwoStepSetup
            onDone={() => {
              setAdding(false);
              setBanner({ kind: "ok", text: "Two-step sign-in is on. You'll be asked for a code the next time you sign in." });
              read();
            }}
          />
        ) : (
          <>
            <p className="text-sm text-ink-secondary">
              <span className="font-medium text-ink">Off.</span> Turn it on and a stolen password is no longer enough to get into your account. You&apos;ll need an
              authenticator app on your phone.
            </p>
            <button type="button" onClick={() => setAdding(true)} className="glass-btn glass-btn-primary">
              <Shield size={13} /> Set up two-step sign-in
            </button>
          </>
        )}
      </div>
    </CardShell>
  );
}

/* ─── Notification preferences ─── */

type NotifPrefs = { tasks: boolean; inventory: boolean; orders: boolean; reviews: boolean };

const NOTIF_ROWS: { key: keyof NotifPrefs; label: string; desc: string }[] = [
  { key: "tasks", label: "My tasks", desc: "Tasks assigned to you that are due soon or overdue" },
  { key: "inventory", label: "Inventory asks", desc: "Understock and overstock lists to review" },
  { key: "orders", label: "New orders", desc: "Recent storefront and wholesale orders" },
  { key: "reviews", label: "New reviews", desc: "Product reviews waiting for moderation" },
];

function NotificationPrefsCard() {
  const [prefs, setPrefs] = useState<NotifPrefs | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [banner, setBanner] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/notifications?prefs", { headers: await authHeader(), cache: "no-store" });
        const j = (await res.json()) as { prefs?: NotifPrefs; error?: string };
        if (cancelled) return;
        if (!res.ok) throw new Error(j.error ?? "Couldn't load your settings.");
        setPrefs(j.prefs ?? { tasks: true, inventory: true, orders: true, reviews: true });
      } catch (e) {
        if (!cancelled) setBanner({ kind: "error", text: e instanceof Error ? e.message : "Couldn't load your settings." });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function toggle(key: keyof NotifPrefs) {
    if (!prefs) return;
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefs(next);
    setBanner(null);
    try {
      const res = await fetch("/api/notifications", {
        method: "PUT",
        headers: { ...(await authHeader()), "Content-Type": "application/json" },
        body: JSON.stringify({ prefs: next }),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error ?? "Couldn't save.");
      }
      setSavedAt(Date.now());
    } catch (e) {
      setPrefs(prefs); // roll back the toggle
      setBanner({ kind: "error", text: e instanceof Error ? e.message : "Couldn't save." });
    }
  }

  return (
    <CardShell
      icon={<Bell size={15} />}
      title="Notifications"
      subtitle="What the bell in the top bar shows you"
    >
      <div className="space-y-4">
        <Banner banner={banner} />

        {!prefs ? (
          <ListSkeleton
            rows={NOTIF_ROWS.length}
            avatar={false}
            className="rounded-lg border border-brand-900/10"
            label="Loading notification settings…"
          />
        ) : (
          <>
            <ul className="divide-y divide-brand-900/6 rounded-lg border border-brand-900/10">
              {NOTIF_ROWS.map((r) => (
                <li key={r.key} className="flex items-center justify-between gap-4 px-4 py-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-ink">{r.label}</div>
                    <div className="text-[11px] text-ink-muted">{r.desc}</div>
                  </div>
                  <Toggle on={prefs[r.key]} onClick={() => toggle(r.key)} label={r.label} />
                </li>
              ))}
            </ul>
            <p className="text-[11px] text-ink-subtle">
              {savedAt && Date.now() - savedAt < 4000 ? "Saved." : "Changes save automatically."}
            </p>
          </>
        )}
      </div>
    </CardShell>
  );
}

function Toggle({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onClick}
      className={clsx(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition",
        on ? "bg-brand-700" : "bg-brand-900/15",
      )}
    >
      <span
        className={clsx(
          "inline-block h-4 w-4 transform rounded-full bg-white shadow transition",
          on ? "translate-x-4" : "translate-x-0.5",
        )}
      />
    </button>
  );
}

/* ─── Save button (shared) ─── */

function SaveButton({
  onClick,
  disabled,
  saving,
}: {
  onClick: () => void;
  disabled: boolean;
  saving: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled || saving}
      className="glass-btn glass-btn-primary disabled:opacity-40 disabled:cursor-not-allowed"
    >
      {saving ? (
        <Loader2 size={13} className="animate-spin" />
      ) : (
        <Save size={13} />
      )}
      {saving ? "Saving…" : "Save changes"}
    </button>
  );
}
