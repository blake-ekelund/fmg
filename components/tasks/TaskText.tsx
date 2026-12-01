"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Pencil } from "lucide-react";
import { getOwnerColor } from "@/lib/team-owners";
import { linkParts, parseTaskText } from "@/lib/taskText";

/* A task's description or notes: shown as readable text (lists, working links,
   screenshots), edited as plain text. */

const linkClass = "text-blue-700 underline decoration-blue-300 underline-offset-2 hover:decoration-blue-700 break-words";

function Line({ text }: { text: string }) {
  return (
    <>
      {linkParts(text).map((p, i) => {
        if (!p.href) return <span key={i}>{p.text}</span>;
        if (p.internal)
          return (
            <Link key={i} href={p.href} className={linkClass}>
              {p.text}
            </Link>
          );
        return (
          <a key={i} href={p.href} target="_blank" rel="noreferrer" className={linkClass}>
            {p.image ? (
              <>
                {p.text}
                {/* eslint-disable-next-line @next/next/no-img-element -- pasted or bug-report screenshot, any host */}
                <img src={p.href} alt="Screenshot" loading="lazy" className="mt-2 max-h-80 max-w-full rounded-lg border border-gray-200" />
              </>
            ) : (
              p.text
            )}
          </a>
        );
      })}
    </>
  );
}

export function TaskTextView({ text }: { text: string }) {
  const blocks = useMemo(() => parseTaskText(text), [text]);
  return (
    <div className="space-y-3 text-[15px] leading-7 text-gray-800 [overflow-wrap:anywhere]">
      {blocks.map((b, i) => {
        switch (b.type) {
          case "by":
            return (
              <div key={i} className="flex items-center gap-2 border-t border-gray-100 pt-3 text-xs leading-none text-gray-500 first:border-0 first:pt-0">
                <span
                  className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold text-white ${getOwnerColor(b.name)}`}
                  aria-hidden
                >
                  {b.name[0]}
                </span>
                <span className="text-sm font-semibold text-gray-900">{b.name}</span>
                <span>{b.when}</span>
              </div>
            );
          case "ol":
            return (
              <ol key={i} className="space-y-2">
                {b.items.map((it, j) => (
                  <li key={j} className="flex gap-3">
                    <span className="mt-1 inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-gray-100 px-1 text-[11px] font-semibold tabular-nums text-gray-600">
                      {it.n}
                    </span>
                    <span className="min-w-0">
                      <Line text={it.text} />
                    </span>
                  </li>
                ))}
              </ol>
            );
          case "ul":
            return (
              <ul key={i} className="list-disc space-y-1.5 pl-5 marker:text-gray-400">
                {b.items.map((it, j) => (
                  <li key={j}>
                    <Line text={it} />
                  </li>
                ))}
              </ul>
            );
          default:
            return (
              <p key={i}>
                {b.lines.map((l, j) => (
                  <span key={j}>
                    {j > 0 && <br />}
                    <Line text={l} />
                  </span>
                ))}
              </p>
            );
        }
      })}
    </div>
  );
}

/** Grows with what's typed, so there is never a scrollbar inside the box. */
export function AutoTextarea({ minRows = 3, value, className, ...rest }: React.ComponentProps<"textarea"> & { minRows?: number }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fit = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, []);
  useLayoutEffect(fit, [fit, value]);
  useEffect(() => {
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [fit]);
  return <textarea ref={ref} rows={minRows} value={value} className={className} {...rest} />;
}

const AUTOSAVE_MS = 1000;

/**
 * Saves what's typed once typing pauses, when the box loses focus, and when
 * the page is left. Always to the task it was typed on.
 */
function useAutosave(saved: string, onSave: (v: string) => void) {
  const [draft, setDraft] = useState(saved);
  const draftRef = useRef(saved);
  const sentRef = useRef(saved);
  const saveRef = useRef(onSave);
  useEffect(() => {
    saveRef.current = onSave;
  }, [onSave]);

  const flush = useCallback(() => {
    if (draftRef.current === sentRef.current) return;
    sentRef.current = draftRef.current;
    saveRef.current(draftRef.current);
  }, []);
  useEffect(() => {
    if (draft === sentRef.current) return;
    const t = setTimeout(flush, AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [draft, flush]);
  useEffect(() => flush, [flush]);

  const change = useCallback((v: string) => {
    draftRef.current = v;
    setDraft(v);
  }, []);
  /** Start over from what's saved now. */
  const reset = useCallback((v: string) => {
    draftRef.current = v;
    sentRef.current = v;
    setDraft(v);
  }, []);
  return { draft, change, flush, reset };
}

/** Mount with key={task.id} so a draft never carries over to another task. */
export function EditableTaskText({
  label,
  value,
  placeholder,
  onSave,
}: {
  label: string;
  value: string;
  placeholder: string;
  onSave: (v: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const { draft, change, flush, reset } = useAutosave(value, onSave);

  function open() {
    reset(value);
    setEditing(true);
  }
  function close() {
    flush();
    setEditing(false);
  }

  return (
    <section>
      <div className="mb-2 flex items-center gap-2">
        <h2 className="text-sm font-semibold text-gray-900">{label}</h2>
        {!editing && value.trim() && (
          <button
            type="button"
            onClick={open}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-gray-500 transition hover:bg-gray-100 hover:text-gray-900"
            aria-label={`Edit ${label.toLowerCase()}`}
          >
            <Pencil size={11} /> Edit
          </button>
        )}
      </div>
      {editing ? (
        <div>
          <AutoTextarea
            autoFocus
            value={draft}
            minRows={5}
            aria-label={label}
            placeholder={placeholder}
            onChange={(e) => change(e.target.value)}
            onFocus={(e) => e.target.setSelectionRange(e.target.value.length, e.target.value.length)}
            // Saves, but stays open: closing here would move whatever was being clicked.
            onBlur={flush}
            onKeyDown={(e) => {
              if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) {
                e.preventDefault();
                close();
              }
            }}
            className="block w-full resize-none overflow-hidden rounded-xl border border-gray-300 bg-white px-4 py-3 text-[15px] leading-7 text-gray-800 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-300"
          />
          <div className="mt-1.5 flex items-center justify-between gap-3 text-xs text-gray-500">
            <span>Saves as you type. Start lines with 1. or - for a list.</span>
            <button type="button" onClick={close} className="rounded-md px-2 py-1 font-medium text-gray-700 hover:bg-gray-100">
              Done
            </button>
          </div>
        </div>
      ) : value.trim() ? (
        <TaskTextView text={value} />
      ) : (
        <button
          type="button"
          onClick={open}
          className="w-full rounded-xl border border-dashed border-gray-300 px-4 py-3 text-left text-sm text-gray-500 transition hover:border-gray-400 hover:bg-gray-50 hover:text-gray-700"
        >
          {placeholder}
        </button>
      )}
    </section>
  );
}

/** The task's name: a heading you can type in. */
export function EditableTaskTitle({ value, done, onSave }: { value: string; done: boolean; onSave: (v: string) => void }) {
  const { draft, change, flush, reset } = useAutosave(value, (v) => {
    // A task always has a name; an emptied box goes back to the last one.
    if (v.trim()) onSave(v.trim());
  });
  return (
    <AutoTextarea
      value={draft}
      minRows={1}
      aria-label="Task name"
      onChange={(e) => change(e.target.value.replace(/\n/g, " "))}
      onBlur={() => {
        flush();
        if (!draft.trim()) reset(value);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === "Escape") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      className={`-mx-2 block w-[calc(100%+1rem)] resize-none overflow-hidden rounded-lg border border-transparent bg-transparent px-2 py-1 text-2xl font-semibold leading-8 hover:border-gray-200 focus:border-gray-300 focus:bg-white focus:outline-none ${
        done ? "text-gray-500" : "text-gray-900"
      }`}
    />
  );
}
