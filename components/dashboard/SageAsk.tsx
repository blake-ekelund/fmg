"use client";

import { useState } from "react";
import { ArrowRight, Sparkles } from "lucide-react";
import { openHelpAssistant } from "@/components/HelpAssistant";

/**
 * Sage's question box and a few one-click questions that fit the person and
 * what's waiting on them today. It sits inside the dashboard header card
 * (DashboardHero), under the greeting. Asking opens the Sage panel with a fresh
 * chat and the question already sent, so the first use costs one click and no
 * typing.
 */
export default function SageAsk({ prompts }: { prompts: string[] }) {
  const [q, setQ] = useState("");
  const ask = (text: string) => {
    const t = text.trim();
    if (!t) return;
    openHelpAssistant(t, { fresh: true });
    setQ("");
  };

  return (
    <div className="dash-ni-ask" aria-label="Ask Sage" role="group">
      <form
        className="flex items-center gap-2 rounded-2xl border border-brand-900/10 bg-white/90 p-1.5 shadow-card backdrop-blur-sm focus-within:border-brand-500"
        onSubmit={(e) => {
          e.preventDefault();
          ask(q);
        }}
      >
        <span className="ml-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-700 text-accent-300">
          <Sparkles size={17} />
        </span>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Ask Sage where something is, how to do it, or to do it for you…"
          aria-label="Your question for Sage"
          className="min-w-0 flex-1 bg-transparent px-2 py-2 text-base text-ink placeholder:text-ink-subtle focus:outline-none"
        />
        <button
          type="submit"
          disabled={!q.trim()}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-brand-700 px-4 py-2 text-[15px] font-semibold text-white transition hover:bg-brand-600 disabled:opacity-40"
        >
          Ask <ArrowRight size={16} />
        </button>
      </form>

      {prompts.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-2">
          {prompts.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => ask(p)}
              className="rounded-full border border-brand-900/10 bg-white/80 px-3.5 py-1.5 text-sm font-medium text-brand-700 transition hover:border-brand-700/40 hover:bg-white"
            >
              {p}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
