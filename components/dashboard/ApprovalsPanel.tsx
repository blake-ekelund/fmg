"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import clsx from "clsx";
import { Check, ClipboardCheck, X } from "lucide-react";
import type { PendingPost } from "@/lib/approvals";
import type { OverviewApproval, OverviewReview } from "@/lib/dashboardOverview";
import { AllClear, Panel, Stars, ago, storeLabel } from "./ActionPanels";

/**
 * One card for everything waiting on a yes or no:
 *
 *   • blog posts and social posts a writer sent for approval
 *   • product reviews awaiting moderation
 *   • wholesale account applications
 *
 * Each group shows only when it has something in it, with the decision on the
 * row. Approving a post schedules it for the time its writer picked; a post
 * with no time yet can only be opened, because approving it would have nothing
 * to schedule.
 */

const MAX_PER_GROUP = 4;

type Decide = () => Promise<string | null>;

const approveBtn =
  "inline-flex shrink-0 items-center gap-1 rounded-lg bg-green-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-green-700 disabled:opacity-50";
const declineBtn =
  "inline-flex shrink-0 items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-[11px] font-semibold text-gray-600 transition hover:border-rose-300 hover:text-rose-700 disabled:opacity-50";
const openBtn =
  "inline-flex shrink-0 items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-[11px] font-semibold text-gray-600 transition hover:border-gray-300 hover:text-gray-900";

function Group({
  label,
  count,
  href,
  children,
}: {
  label: string;
  count: number;
  href: string;
  children: ReactNode;
}) {
  const more = count - MAX_PER_GROUP;
  return (
    <div className="border-t border-gray-100 first:border-t-0">
      <div className="flex items-baseline gap-2 px-4 pt-3 pb-1">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-400">{label}</h3>
        <span className="text-xs tabular-nums text-gray-400">{count}</span>
        {more > 0 && (
          <Link href={href} className="ml-auto text-xs font-medium text-gray-500 hover:text-gray-900">
            +{more} more
          </Link>
        )}
      </div>
      <ul className="divide-y divide-gray-100">{children}</ul>
    </div>
  );
}

function plannedText(iso: string | null): { text: string; future: boolean } {
  if (!iso) return { text: "no date picked", future: false };
  const t = new Date(iso);
  const future = t.getTime() > Date.now();
  const when = t.toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  return { text: future ? `goes out ${when}` : `date has passed (${when})`, future };
}

export default function ApprovalsPanel({
  posts,
  postsReady,
  reviews,
  reviewsPending,
  accounts,
  loading,
  onDecidePost,
  onModerateReview,
  onDecideAccount,
}: {
  posts: PendingPost[];
  /** False until the approvals database update is applied. */
  postsReady: boolean;
  reviews: OverviewReview[];
  reviewsPending: number;
  accounts: OverviewApproval[];
  loading: boolean;
  onDecidePost: (kind: "blog" | "social", id: string, decision: "approve" | "sendBack") => Promise<string | null>;
  onModerateReview: (id: string, status: "approved" | "rejected") => Promise<string | null>;
  onDecideAccount: (id: string, status: "approved" | "denied") => Promise<string | null>;
}) {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [confirmDeny, setConfirmDeny] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(key: string, fn: Decide) {
    setBusyKey(key);
    setError(null);
    const err = await fn();
    if (err) setError(err);
    setBusyKey(null);
    setConfirmDeny(null);
  }

  const blogs = posts.filter((p) => p.kind === "blog");
  const socials = posts.filter((p) => p.kind === "social");
  const total = posts.length + reviewsPending + accounts.length;

  const postRow = (p: PendingPost) => {
    const key = `${p.kind}:${p.id}`;
    const busy = busyKey === key;
    const planned = plannedText(p.plannedAt);
    const href = p.kind === "blog" ? `/marketing/blog/${p.id}` : `/marketing/social/${p.id}`;
    return (
      <li key={key} className="px-4 py-2.5">
        <Link href={href} className="block truncate text-sm font-medium text-gray-900 hover:underline">
          {p.title}
        </Link>
        {p.detail && <p className="mt-0.5 line-clamp-2 text-xs text-gray-600">{p.detail}</p>}
        <div className="mt-1.5 flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-xs text-gray-500">
            {[p.brand, planned.text, p.requestedBy ? `from ${p.requestedBy}` : null, ago(p.requestedAt)]
              .filter(Boolean)
              .join(" · ")}
          </span>
          {planned.future ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => run(key, () => onDecidePost(p.kind, p.id, "approve"))}
              className={approveBtn}
            >
              <Check size={12} /> {busy ? "Saving…" : "Approve"}
            </button>
          ) : (
            <Link href={href} className={openBtn} title="Pick a date on the post, then schedule it there">
              Open
            </Link>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => run(key, () => onDecidePost(p.kind, p.id, "sendBack"))}
            aria-label={`Send back ${p.title}`}
            className={declineBtn}
          >
            <X size={12} /> Send back
          </button>
        </div>
      </li>
    );
  };

  return (
    <Panel
      icon={ClipboardCheck}
      title="Approvals"
      count={total > 0 ? `${total} waiting` : undefined}
      countTone="amber"
      href="/storefronts/accounts"
      linkLabel="Accounts"
      loading={loading}
    >
      {error && (
        <div className="border-b border-rose-100 bg-rose-50 px-4 py-2 text-xs text-rose-700">{error}</div>
      )}
      {!postsReady && (
        <div className="border-b border-amber-100 bg-amber-50 px-4 py-2 text-xs text-amber-800">
          Blog and social approvals turn on after the database update is run.
        </div>
      )}
      {total === 0 ? (
        <AllClear>Nothing is waiting for approval.</AllClear>
      ) : (
        <>
          {blogs.length > 0 && (
            <Group label="Blog posts" count={blogs.length} href="/marketing/blog">
              {blogs.slice(0, MAX_PER_GROUP).map(postRow)}
            </Group>
          )}

          {socials.length > 0 && (
            <Group label="Social posts" count={socials.length} href="/marketing/social">
              {socials.slice(0, MAX_PER_GROUP).map(postRow)}
            </Group>
          )}

          {reviews.length > 0 && (
            <Group label="Reviews" count={reviewsPending} href="/storefronts/reviews">
              {reviews.slice(0, MAX_PER_GROUP).map((r) => {
                const key = `review:${r.id}`;
                const busy = busyKey === key;
                const text = [r.title, r.body].filter(Boolean).join(" — ");
                return (
                  <li key={key} className="px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <Stars rating={r.rating} />
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-gray-900">
                        {r.product_name}
                      </span>
                    </div>
                    {text && <p className="mt-1 line-clamp-2 text-xs text-gray-600">{text}</p>}
                    <div className="mt-1.5 flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-xs text-gray-500">
                        {[
                          r.display_name || "A customer",
                          r.verified ? "verified buyer" : null,
                          storeLabel(r.store),
                          ago(r.created_at),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => run(key, () => onModerateReview(r.id, "approved"))}
                        className={approveBtn}
                      >
                        <Check size={12} /> {busy ? "Saving…" : "Approve"}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => run(key, () => onModerateReview(r.id, "rejected"))}
                        aria-label={`Reject the review of ${r.product_name}`}
                        className={declineBtn}
                      >
                        <X size={12} /> Reject
                      </button>
                    </div>
                  </li>
                );
              })}
            </Group>
          )}

          {accounts.length > 0 && (
            <Group label="Wholesale accounts" count={accounts.length} href="/storefronts/accounts">
              {accounts.slice(0, MAX_PER_GROUP).map((a) => {
                const key = `account:${a.id}`;
                const busy = busyKey === key;
                return (
                  <li key={key} className="flex items-center gap-2 px-4 py-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-gray-900">{a.business_name}</div>
                      <div className="truncate text-xs text-gray-500">
                        {[
                          a.contact_name,
                          a.business_type,
                          a.expected_monthly_volume ? `${a.expected_monthly_volume}/mo` : null,
                          storeLabel(a.signup_store),
                          a.created_at ? `applied ${ago(a.created_at)}` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </div>
                    {confirmDeny === a.id ? (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => run(key, () => onDecideAccount(a.id, "denied"))}
                          className="shrink-0 rounded-lg bg-rose-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-rose-700 disabled:opacity-50"
                        >
                          Confirm deny
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmDeny(null)}
                          className="shrink-0 rounded-lg px-2 py-1.5 text-[11px] font-medium text-gray-500 hover:text-gray-900"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => run(key, () => onDecideAccount(a.id, "approved"))}
                          className={approveBtn}
                        >
                          <Check size={12} /> {busy ? "Saving…" : "Approve"}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmDeny(a.id)}
                          aria-label={`Deny ${a.business_name}`}
                          className={clsx(declineBtn)}
                        >
                          <X size={12} /> Deny
                        </button>
                      </>
                    )}
                  </li>
                );
              })}
            </Group>
          )}
        </>
      )}
    </Panel>
  );
}
