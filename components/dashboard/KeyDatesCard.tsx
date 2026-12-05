"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { ArrowRight, CalendarClock } from "lucide-react";
import { useUser } from "@/components/UserContext";
import { getAllowedPaths } from "@/components/navConfig";
import { STATE_CHIP, fetchKeyDates, stateText, type KeyDatesPayload } from "@/components/key-dates/api";
import { daysUntil } from "@/lib/keyDates";

const SHOWN = 6;
/** Work under way shows once it's this close to due; before that it's on the page. */
const NEAR_DAYS = 45;

/** Dashboard card: key dates that are late, due soon or should be under way. */
export default function KeyDatesCard() {
  const { profile } = useUser();
  const allowed = getAllowedPaths(profile?.access ?? null).includes("/key-dates");
  const [data, setData] = useState<KeyDatesPayload | null>(null);

  useEffect(() => {
    if (!allowed) return;
    // Hidden if it can't load; the page says why.
    fetchKeyDates().then(setData).catch(() => {});
  }, [allowed]);

  if (!allowed || !data?.ready) return null;
  const due = data.items
    .filter((k) => k.current && (k.state === "overdue" || k.state === "due_soon" || (k.state === "in_progress" && daysUntil(data.today, k.current.due) <= NEAR_DAYS)))
    .sort((a, b) => a.current!.due.localeCompare(b.current!.due));
  if (!due.length) return null;

  return (
    <section className={clsx("overflow-hidden rounded-xl border bg-white", due.some((k) => k.state === "overdue") ? "border-red-200" : "border-gray-200")}>
      <header className="flex items-center gap-2.5 border-b border-gray-100 px-4 py-3">
        <CalendarClock size={15} className="shrink-0 text-gray-400" />
        <h2 className="text-sm font-semibold text-gray-900">Key dates</h2>
        <Link href="/key-dates" className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-gray-900">
          {due.length > SHOWN ? `All ${due.length}` : "Open"} <ArrowRight size={12} />
        </Link>
      </header>
      <ul className="divide-y divide-gray-50">
        {due.slice(0, SHOWN).map((k) => (
          <li key={k.id}>
            <Link href={`/key-dates/${k.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-gray-900">{k.name}</span>
                <span className="block truncate text-xs text-gray-500">
                  {k.kind === "event" ? k.section : (k.owner ?? "No owner yet")}
                  {k.current!.tentative ? ", date not confirmed" : ""}
                </span>
              </span>
              <span className={clsx("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium", STATE_CHIP[k.state!])}>{stateText(k, data.today)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
