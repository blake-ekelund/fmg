"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import clsx from "clsx";
import { Check, ClipboardCheck, X } from "lucide-react";
import type { PendingPost } from "@/lib/approvals";
import type { PendingResolution } from "@/lib/supportResolutions";
import { APPROVAL_LEAD_DAYS } from "@/lib/approvalRules";
import type { OverviewApproval, OverviewReview } from "@/lib/dashboardOverview";
import { AllClear, Panel, Stars, ago, storeLabel } from "./ActionPanels";

/**
 * One card for everything waiting on a yes or no:
 *
 *   • chat resolutions — a store credit, replacement or refund (up to $50) a
 *     shopper accepted in the storefront chat. Only an owner decides, and
 *     approving carries it out on the spot (lib/supportResolutions.ts)
 *   • blog posts and social posts that are scheduled but not approved —
 *     they are held until someone signs them off (lib/approvals.ts)
 *   • product reviews awaiting moderation
 *   • wholesale account applications
 *
 * Each group shows only when it has something in it, with the decision on the
 * row. Posts are listed soonest first; one going out within the lead time is
 * marked, and one whose time has already passed is shown as held.
 */

const MAX_PER_GROUP = 4;

const RESOLUTION_LABEL: Record<PendingResolution["kind"], string> = {
  store_credit: "Store credit",
  replacement: "Replacement",
  refund: "Refund",
};
/** What approving does, said on the button's tooltip before any money moves. */
const RESOLUTION_EFFECT: Record<PendingResolution["kind"], string> = {
  store_credit: "Creates a single-use code for this amount and sends it to the customer",
  replacement: "Creates a no-charge order for these items, ready to ship",
  refund: "Sends this refund through Stripe to the customer's original payment",
};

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

/** When a held post is due, and how pressing that is. */
function timing(iso: string): { text: string; tone: "gray" | "amber" | "rose" } {
  const t = new Date(iso);
  const when = t.toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const ms = t.getTime() - Date.now();
  if (ms <= 0) return { text: `Held · was due ${when}`, tone: "rose" };
  const days = Math.floor(ms / 86_400_000);
  const inText = days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
  return {
    // Days first: the row truncates, and how soon matters more than the hour.
    text: `Goes out ${inText} · ${when}`,
    tone: ms <= APPROVAL_LEAD_DAYS * 86_400_000 ? "amber" : "gray",
  };
}

export default function ApprovalsPanel({
  resolutions,
  canDecideResolutions,
  onDecideResolution,
  posts,
  postsReady,
  canApprovePosts,
  reviews,
  reviewsPending,
  accounts,
  loading,
  onDecidePost,
  onModerateReview,
  onDecideAccount,
}: {
  /** Chat resolutions waiting on the owner. */
  resolutions: PendingResolution[];
  /** Owner: may approve or decline them. */
  canDecideResolutions: boolean;
  onDecideResolution: (id: string, decision: "approve" | "decline", note?: string) => Promise<string | null>;
  posts: PendingPost[];
  /** False until the approvals database update is applied. */
  postsReady: boolean;
  /** Owner / admin: may approve or send back posts. */
  canApprovePosts: boolean;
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
  const total = resolutions.length + posts.length + reviewsPending + accounts.length;
  // The request being approved (a second press confirms) or declined.
  const [confirmApprove, setConfirmApprove] = useState<string | null>(null);
  const [declining, setDeclining] = useState<string | null>(null);
  const [declineNote, setDeclineNote] = useState("");

  const postRow = (p: PendingPost) => {
    const key = `${p.kind}:${p.id}`;
    const busy = busyKey === key;
    const due = timing(p.plannedAt);
    const href = p.kind === "blog" ? `/marketing/blog/${p.id}` : `/marketing/social/${p.id}`;
    return (
      <li key={key} className="px-4 py-2.5">
        <Link href={href} className="block truncate text-sm font-medium text-gray-900 hover:underline">
          {p.title}
        </Link>
        {p.detail && <p className="mt-0.5 line-clamp-2 text-xs text-gray-600">{p.detail}</p>}
        <div className="mt-1.5 flex items-center gap-2">
          <span
            className={clsx(
              "min-w-0 flex-1 truncate text-xs",
              due.tone === "rose" && "font-medium text-rose-700",
              due.tone === "amber" && "font-medium text-amber-700",
              due.tone === "gray" && "text-gray-500",
            )}
          >
            {p.brand} · {due.text}
          </span>
          {canApprovePosts ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => run(key, () => onDecidePost(p.kind, p.id, "approve"))}
                className={approveBtn}
              >
                <Check size={12} /> {busy ? "Saving…" : "Approve"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => run(key, () => onDecidePost(p.kind, p.id, "sendBack"))}
                aria-label={`Send back ${p.title}`}
                title="Returns it to its writer as a draft"
                className={declineBtn}
              >
                <X size={12} /> Send back
              </button>
            </>
          ) : (
            <Link href={href} className={openBtn}>
              Open
            </Link>
          )}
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
          Blog and social posts aren&apos;t held for approval yet — that starts once the database update is run.
        </div>
      )}
      {total === 0 ? (
        <AllClear>Nothing is waiting for approval.</AllClear>
      ) : (
        <>
          {resolutions.length > 0 && (
            <Group label="Chat resolutions" count={resolutions.length} href="/customer-service">
              {resolutions.slice(0, MAX_PER_GROUP).map((r) => {
                const key = `resolution:${r.id}`;
                const busy = busyKey === key;
                const amount = `$${r.amount.toFixed(2)}`;
                const items = r.items.map((l) => `${l.name}${l.quantity > 1 ? ` × ${l.quantity}` : ""}`).join(", ");
                return (
                  <li key={key} className="px-4 py-2.5">
                    <div className="flex items-baseline gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-gray-900">
                        {RESOLUTION_LABEL[r.kind]} · {amount}
                      </span>
                      <Link
                        href={r.conversation_id ? `/customer-service?open=${r.conversation_id}` : "/customer-service"}
                        className="shrink-0 text-xs font-medium text-gray-500 hover:text-gray-900"
                      >
                        See the chat
                      </Link>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-xs text-gray-600">
                      {[items, r.reason].filter(Boolean).join(" — ")}
                    </p>
                    {r.status === "failed" && r.error && (
                      <p className="mt-1 rounded bg-rose-50 px-2 py-1 text-xs text-rose-700">
                        Approved, but it couldn&apos;t be carried out: {r.error}
                      </p>
                    )}
                    {declining === r.id ? (
                      <div className="mt-1.5 flex items-center gap-2">
                        <input
                          value={declineNote}
                          onChange={(e) => setDeclineNote(e.target.value)}
                          placeholder="Why (for the team, not the customer)"
                          aria-label="Reason for declining"
                          className="min-w-0 flex-1 rounded-lg border border-gray-200 px-2 py-1.5 text-xs text-gray-900 focus:border-gray-400 focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            run(key, async () => {
                              const err = await onDecideResolution(r.id, "decline", declineNote.trim());
                              setDeclining(null);
                              setDeclineNote("");
                              return err;
                            })
                          }
                          className="shrink-0 rounded-lg bg-rose-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-rose-700 disabled:opacity-50"
                        >
                          {busy ? "Saving…" : "Confirm decline"}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setDeclining(null)}
                          className="shrink-0 rounded-lg px-2 py-1.5 text-[11px] font-medium text-gray-500 hover:text-gray-900"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="mt-1.5 flex items-center gap-2">
                        <span className="min-w-0 flex-1 truncate text-xs text-gray-500">
                          {[r.customer_name || r.email, `order ${r.order_number}`, storeLabel(r.store), ago(r.created_at)]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                        {!canDecideResolutions ? (
                          <span className="shrink-0 text-xs text-gray-500">Waiting on an owner</span>
                        ) : confirmApprove === r.id ? (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                run(key, async () => {
                                  const err = await onDecideResolution(r.id, "approve");
                                  setConfirmApprove(null);
                                  return err;
                                })
                              }
                              title={RESOLUTION_EFFECT[r.kind]}
                              className={approveBtn}
                            >
                              <Check size={12} />{" "}
                              {busy
                                ? "Working…"
                                : r.kind === "refund"
                                  ? `Send ${amount} refund`
                                  : r.kind === "store_credit"
                                    ? `Issue ${amount} credit`
                                    : "Create replacement"}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setConfirmApprove(null)}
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
                              onClick={() => setConfirmApprove(r.id)}
                              title={RESOLUTION_EFFECT[r.kind]}
                              className={approveBtn}
                            >
                              <Check size={12} /> {r.status === "failed" ? "Try again" : "Approve"}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setDeclining(r.id);
                                setDeclineNote("");
                              }}
                              aria-label={`Decline the ${RESOLUTION_LABEL[r.kind].toLowerCase()} for order ${r.order_number}`}
                              className={declineBtn}
                            >
                              <X size={12} /> Decline
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </Group>
          )}

          {blogs.length > 0 && (
            <Group label="Blog posts going out in the next 2 days" count={blogs.length} href="/marketing/blog">
              {blogs.slice(0, MAX_PER_GROUP).map(postRow)}
            </Group>
          )}

          {socials.length > 0 && (
            <Group label="Social posts going out in the next 2 days" count={socials.length} href="/marketing/social">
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
