"use client";

import { useState } from "react";
import { ArrowRight, Sparkles } from "lucide-react";
import { openHelpAssistant } from "@/components/HelpAssistant";

/**
 * Sage, front and centre on the dashboard: a question box and a few one-click
 * questions that fit the person and what's waiting on them today. Asking opens
 * the Sage panel with a fresh chat and the question already sent, so the first
 * use costs one click and no typing.
 */
export default function AskSageCard({ name, prompts }: { name?: string; prompts: string[] }) {
  const [q, setQ] = useState("");
  const ask = (text: string) => {
    const t = text.trim();
    if (!t) return;
    openHelpAssistant(t, { fresh: true });
    setQ("");
  };

  return (
    <section
      aria-label="Ask Sage"
      className="glass-card relative overflow-hidden rounded-2xl px-5 py-5 sm:px-6"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-br from-brand-100/70 via-transparent to-accent-100/60"
      />
      <div className="relative">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-700 text-accent-300 shadow-[0_8px_18px_-8px_rgb(16_41_58/0.6)]">
            <Sparkles size={20} />
          </span>
          <div className="min-w-0">
            <h2 className="text-lg font-semibold leading-tight text-ink">
              {name ? `${name}, ask Sage` : "Ask Sage"}
            </h2>
            <p className="text-sm text-ink-secondary">
              Not sure where something is, or how to do it? Ask in your own words. Sage can also do it for you.
            </p>
          </div>
        </div>

        <form
          className="mt-4 flex items-center gap-2 rounded-2xl border border-brand-900/10 bg-white p-1.5 shadow-card focus-within:border-brand-500"
          onSubmit={(e) => {
            e.preventDefault();
            ask(q);
          }}
        >
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Type your question here…"
            aria-label="Your question for Sage"
            className="min-w-0 flex-1 bg-transparent px-3 py-2.5 text-base text-ink placeholder:text-ink-subtle focus:outline-none"
          />
          <button
            type="submit"
            disabled={!q.trim()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-brand-700 px-4 py-2.5 text-[15px] font-semibold text-white transition hover:bg-brand-600 disabled:opacity-40"
          >
            Ask <ArrowRight size={16} />
          </button>
        </form>

        <div className="mt-3 flex flex-wrap gap-2">
          {prompts.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => ask(p)}
              className="rounded-full border border-brand-900/10 bg-white/80 px-3.5 py-2 text-sm font-medium text-brand-700 transition hover:border-brand-700/40 hover:bg-white"
            >
              {p}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
