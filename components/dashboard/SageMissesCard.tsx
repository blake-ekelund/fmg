"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { ArrowRight, Sparkles } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import SlideOver from "@/components/ui/SlideOver";
import { ChatPanel, needsLook, when, type Row } from "@/components/sage/SageUsagePage";

const DAYS = 7;
const SHOWN = 6;

/** Why a question is on the list, worst first. */
function reason(r: Row): { text: string; tone: "red" | "amber" } {
  if (r.outcome === "error") return { text: "Broke", tone: "red" };
  if (r.rating === -1) return { text: "Marked not helpful", tone: "red" };
  if (r.outcome === "could_not_help") return { text: "Couldn't help", tone: "amber" };
  return { text: r.tool_error_count === 1 ? "A step failed" : "Steps failed", tone: "amber" };
}

/**
 * Blake's dashboard: the questions from the last week where Sage fell short
 * (it said it couldn't help, it broke, a step failed, or the person marked the
 * answer not helpful), newest first. Click one to read the whole chat; the
 * full log is the Sage Usage page. Owner / admin only: the endpoint refuses
 * everyone else and the card stays hidden.
 */
export default function SageMissesCard() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [asked, setAsked] = useState(0);
  const [openRow, setOpenRow] = useState<Row | null>(null);
  const [chatOpen, setChatOpen] = useState(false);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const { data } = await supabaseBrowser().auth.getSession();
        const token = data.session?.access_token;
        const res = await fetch(`/api/help/usage?days=${DAYS}`, {
          cache: "no-store",
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        const json = (await res.json().catch(() => null)) as { ready?: boolean; rows?: Row[] } | null;
        // Hidden if it can't load or isn't theirs to see; the page says why.
        if (!live || !res.ok || !json || json.ready === false) return;
        const all = json.rows ?? [];
        setAsked(all.length);
        setRows(all.filter(needsLook));
      } catch {
        /* stays hidden */
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  if (!rows) return null;

  return (
    <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
      <header className="flex items-center gap-2.5 border-b border-gray-100 px-4 py-3">
        <Sparkles size={15} className="shrink-0 text-gray-400" />
        <h2 className="text-sm font-semibold text-gray-900">Where Sage fell short</h2>
        {rows.length > 0 && (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">{rows.length}</span>
        )}
        <Link
          href="/sage-usage?show=attention"
          className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-gray-900"
        >
          {rows.length > SHOWN ? `All ${rows.length}` : "Open"} <ArrowRight size={12} />
        </Link>
      </header>
      {rows.length === 0 ? (
        <p className="px-4 py-4 text-sm text-gray-500">
          {asked
            ? `Nothing to look at: Sage handled all ${asked} ${asked === 1 ? "question" : "questions"} from the last ${DAYS} days.`
            : `Nobody has asked Sage anything in the last ${DAYS} days.`}
        </p>
      ) : (
        <>
          <ul className="divide-y divide-gray-50">
            {rows.slice(0, SHOWN).map((r) => {
              const why = reason(r);
              return (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenRow(r);
                      setChatOpen(true);
                    }}
                    title="Open the full chat"
                    className="flex w-full items-start gap-3 px-4 py-2.5 text-left hover:bg-gray-50"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-sm text-gray-900">{r.question}</span>
                      <span className="mt-0.5 block truncate text-xs text-gray-500">
                        {r.user_name || "Unknown"} · {when(r.created_at)}
                        {r.page_title || r.pathname ? ` · ${r.page_title || r.pathname}` : ""}
                      </span>
                    </span>
                    <span
                      className={clsx(
                        "mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-xs font-medium",
                        why.tone === "red" ? "bg-red-50 text-red-700" : "bg-amber-100 text-amber-800",
                      )}
                    >
                      {why.text}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="border-t border-gray-50 px-4 py-2 text-xs text-gray-500">
            {rows.length} of {asked} {asked === 1 ? "question" : "questions"} in the last {DAYS} days.
          </p>
        </>
      )}

      <SlideOver open={chatOpen} onClose={() => setChatOpen(false)}>
        {openRow && <ChatPanel row={openRow} onClose={() => setChatOpen(false)} />}
      </SlideOver>
    </section>
  );
}
