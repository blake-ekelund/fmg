"use client";

import { useEffect, useState } from "react";
import clsx from "clsx";
import { RefreshCw } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import type { TestListing, TestSite } from "@/lib/marketplaceWriteTest";

/**
 * Top of Products > Marketplaces: the one listing on each site that FMG can
 * change today, read live. Owners and admins can put a test marker on the end
 * of its description and take it off again; everyone else watches.
 */

const SITE: Record<TestSite, string> = { markettime: "MarketTime", faire: "Faire" };
const MARK = " [FMG write test]";

async function call<T>(method: "GET" | "POST", body?: unknown): Promise<T> {
  const { data } = await supabaseBrowser().auth.getSession();
  const token = data.session?.access_token;
  const res = await fetch("/api/marketplace/write-test", {
    method,
    cache: "no-store",
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !json) throw new Error(json?.error ?? "That didn't work. Try again.");
  return json;
}

function time(iso: string | null): string {
  return iso ? new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit" }) : "";
}

export default function MarketplaceWriteTest() {
  const [listings, setListings] = useState<TestListing[] | null>(null);
  const [canWrite, setCanWrite] = useState(false);
  const [readAt, setReadAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<TestSite | "read" | null>("read");
  const [reads, setReads] = useState(0);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const j = await call<{ listings: TestListing[]; canWrite: boolean; readAt: string }>("GET");
        if (!live) return;
        setListings(j.listings);
        setCanWrite(j.canWrite);
        setReadAt(j.readAt);
        setError(null);
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : "The test listings couldn't load.");
      } finally {
        if (live) setBusy(null);
      }
    })();
    return () => {
      live = false;
    };
  }, [reads]);

  async function change(site: TestSite, action: "add" | "remove") {
    setBusy(site);
    setError(null);
    try {
      const j = await call<{ listing: TestListing; readAt: string }>("POST", { site, action });
      setListings((cur) => (cur ?? []).map((l) => (l.site === site ? j.listing : l)));
      setReadAt(j.readAt);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work. Try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-gray-900">Listings FMG can change today</h2>
          <p className="mt-0.5 max-w-3xl text-sm text-gray-600">
            One hidden listing on each site, read live. The test adds &ldquo;{MARK.trim()}&rdquo; to the end of its description and takes it
            off again. No buyer sees either listing. Real listings are changed only from a product&apos;s Marketplaces tab, one push at a time.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {readAt && <span className="text-xs text-gray-500">Read from the sites at {time(readAt)}</span>}
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => {
              setBusy("read");
              setReads((n) => n + 1);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            <RefreshCw size={14} className={clsx(busy === "read" && "animate-spin")} />
            Check again
          </button>
        </div>
      </div>

      {error && <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {listings === null ? (
        <p className="mt-3 text-sm text-gray-500">Reading the two listings…</p>
      ) : (
        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          {listings.map((l) => {
            const text = l.marked ? l.description.slice(0, -MARK.length) : l.description;
            return (
              <div key={l.site} className="rounded-lg border border-gray-200 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-gray-900">{SITE[l.site]}</h3>
                  {!l.error && (
                    <span
                      className={clsx(
                        "inline-flex rounded-md px-2 py-0.5 text-xs font-medium",
                        l.marked ? "bg-amber-100 text-amber-800" : "bg-emerald-50 text-emerald-700",
                      )}
                    >
                      {l.marked ? "Test marker is on" : "Original text"}
                    </span>
                  )}
                  {canWrite && !l.error && (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void change(l.site, l.marked ? "remove" : "add")}
                      className="ml-auto rounded-lg bg-gray-900 px-2.5 py-1.5 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-50"
                    >
                      {busy === l.site ? "Writing…" : l.marked ? "Remove test marker" : "Add test marker"}
                    </button>
                  )}
                </div>
                {l.error ? (
                  <p className="mt-2 text-sm text-red-700">{l.error}</p>
                ) : (
                  <>
                    <p className="mt-1 text-sm text-gray-900">{l.name}</p>
                    <p className="text-xs text-gray-500">
                      {l.ref} · {l.status}
                    </p>
                    <p className="mt-2 text-[11px] font-semibold uppercase tracking-wider text-gray-500">Description on {SITE[l.site]} now</p>
                    <p className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap rounded-md bg-gray-50 px-3 py-2 text-sm text-gray-700">
                      {text}
                      {l.marked && <mark className="rounded bg-amber-200 px-1 font-medium text-amber-900">{MARK.trim()}</mark>}
                    </p>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
      {!canWrite && listings !== null && (
        <p className="mt-2 text-xs text-gray-500">Owners and admins can add and remove the marker. Use Check again to see the latest.</p>
      )}
    </section>
  );
}
