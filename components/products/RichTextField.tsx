"use client";

import { useContext, useEffect, useRef, useState } from "react";
import { ReadOnlyFieldsContext } from "@/components/ViewOnlyBadge";
import clsx from "clsx";
import { Bold, Italic, Link2, List, ListOrdered } from "lucide-react";
import { plainTextToRichText, richTextToPlain, sanitizeRichText } from "@/lib/richText";
import { linksToPlain, safeHref, sanitizeWithLinks, toEditorHtml } from "@/lib/richTextLinks";

type Cmd = "bold" | "italic" | "insertUnorderedList" | "insertOrderedList";

const TOOLS: { cmd: Cmd; label: string; Icon: typeof Bold }[] = [
  { cmd: "bold", label: "Bold", Icon: Bold },
  { cmd: "italic", label: "Italic", Icon: Italic },
  { cmd: "insertUnorderedList", label: "Bulleted list", Icon: List },
  { cmd: "insertOrderedList", label: "Numbered list", Icon: ListOrdered },
];

/**
 * Product-copy editor: bold, italic, bulleted and numbered lists — nothing
 * else (see lib/richText.ts for the stored HTML subset). Emits sanitized
 * HTML on every edit; legacy plain-text values open converted ("•" lines
 * become a list) but are only rewritten once someone edits them. Paste is
 * plain text so formatting from Word / websites can't sneak in.
 */
export default function RichTextField({
  label,
  value,
  onChange,
  rows = 3,
  placeholder,
  hint,
  softMax,
  links = false,
  id,
}: {
  label: string;
  /** Also links (lib/richTextLinks.ts). Only where what shows it allows them. */
  links?: boolean;
  id?: string;
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  placeholder?: string;
  hint?: string;
  /** Live counter (of the visible text) that turns amber past this length. */
  softMax?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Inside <ReadOnlyFields on>: shown, not editable (view-only roles).
  const readOnly = useContext(ReadOnlyFieldsContext);
  const lastEmitted = useRef<string | null>(null);
  // The address being typed for the selected words; null when it isn't open.
  const [href, setHref] = useState<string | null>(null);
  const [hrefError, setHrefError] = useState(false);
  const kept = useRef<Range | null>(null);
  const clean = links ? sanitizeWithLinks : sanitizeRichText;
  const [active, setActive] = useState<Record<Cmd, boolean>>({
    bold: false,
    italic: false,
    insertUnorderedList: false,
    insertOrderedList: false,
  });

  // Load external values (first render, discard, another product) without
  // clobbering the caret while the user types.
  useEffect(() => {
    const el = ref.current;
    if (!el || value === lastEmitted.current) return;
    el.innerHTML = links ? toEditorHtml(value) : plainTextToRichText(value);
    lastEmitted.current = value;
  }, [value, links]);

  function emit() {
    const el = ref.current;
    if (!el) return;
    const html = clean(el.innerHTML);
    lastEmitted.current = html;
    onChange(html);
  }

  function refreshActive() {
    if (!ref.current?.contains(document.getSelection()?.anchorNode ?? null)) return;
    setActive({
      bold: document.queryCommandState("bold"),
      italic: document.queryCommandState("italic"),
      insertUnorderedList: document.queryCommandState("insertUnorderedList"),
      insertOrderedList: document.queryCommandState("insertOrderedList"),
    });
  }

  function run(cmd: Cmd) {
    ref.current?.focus();
    document.execCommand("defaultParagraphSeparator", false, "p");
    document.execCommand(cmd);
    emit();
    refreshActive();
  }

  /** The link the selection is in, if any. */
  function linkHere(): HTMLAnchorElement | null {
    const n = document.getSelection()?.anchorNode ?? null;
    const a = (n instanceof Element ? n : n?.parentElement)?.closest("a") ?? null;
    return a && ref.current?.contains(a) ? a : null;
  }

  function openLink() {
    const sel = document.getSelection();
    if (!sel?.rangeCount || !ref.current?.contains(sel.anchorNode)) return;
    const a = linkHere();
    if (sel.isCollapsed && !a) return;
    if (a) sel.selectAllChildren(a);
    kept.current = sel.getRangeAt(0).cloneRange();
    setHrefError(false);
    setHref(a?.getAttribute("href") ?? "");
  }

  function applyLink(remove = false) {
    const raw = (href ?? "").trim();
    const full = /^[\w-]+(\.[\w-]+)+(\/|$)/.test(raw) ? `https://${raw}` : raw;
    const ok = remove ? null : safeHref(full);
    if (!remove && !ok) return setHrefError(true);
    ref.current?.focus();
    const sel = document.getSelection();
    if (kept.current && sel) {
      sel.removeAllRanges();
      sel.addRange(kept.current);
    }
    if (ok) document.execCommand("createLink", false, ok);
    else document.execCommand("unlink");
    setHref(null);
    emit();
  }

  const plain = links ? linksToPlain(value) : richTextToPlain(value);
  const over = softMax != null && plain.length > softMax;

  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between">
        <label className="text-xs font-medium text-gray-500">{label}</label>
        {softMax != null ? (
          <span className={clsx("text-[11px] tabular-nums", over ? "font-semibold text-amber-600" : "text-gray-400")}>
            {plain.length}/{softMax}
          </span>
        ) : null}
      </div>
      <div className="overflow-hidden rounded-lg border border-brand-900/10 bg-white/75 transition focus-within:ring-2 focus-within:ring-gray-300">
        <div className="flex items-center gap-0.5 border-b border-brand-900/8 bg-gray-50/70 px-1.5 py-1">
          {TOOLS.map(({ cmd, label: name, Icon }) => (
            <button
              key={cmd}
              type="button"
              title={name}
              aria-label={name}
              aria-pressed={active[cmd]}
              // mousedown keeps the text selection the command applies to.
              onMouseDown={(e) => {
                e.preventDefault();
                run(cmd);
              }}
              className={clsx(
                "rounded-md p-1.5 transition",
                active[cmd] ? "bg-brand-700 text-white" : "text-gray-500 hover:bg-gray-200 hover:text-gray-900",
              )}
            >
              <Icon size={14} />
            </button>
          ))}
          {links ? (
            <button
              type="button"
              title="Link (choose some words first)"
              aria-label="Link"
              onMouseDown={(e) => {
                e.preventDefault();
                openLink();
              }}
              className="rounded-md p-1.5 text-gray-500 transition hover:bg-gray-200 hover:text-gray-900"
            >
              <Link2 size={14} />
            </button>
          ) : null}
        </div>
        {href != null ? (
          <div className="border-b border-brand-900/8 bg-gray-50/70 px-2 py-1.5">
            <div className="flex items-center gap-2">
              <input
                autoFocus
                value={href}
                onChange={(e) => {
                  setHref(e.target.value);
                  setHrefError(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    applyLink();
                  }
                  if (e.key === "Escape") setHref(null);
                }}
                placeholder="/shop or https://…"
                aria-label="Link address"
                className="min-w-0 flex-1 rounded-md border border-brand-900/10 bg-white/75 px-2 py-1 text-xs text-gray-900 focus:outline-none"
              />
              <button type="button" onClick={() => applyLink()} className="rounded-md bg-brand-700 px-2 py-1 text-xs text-white">
                Apply
              </button>
              <button type="button" onClick={() => applyLink(true)} className="rounded-md px-1.5 py-1 text-xs text-gray-500 hover:text-gray-900">
                Remove
              </button>
            </div>
            {hrefError ? (
              <p className="mt-1 text-[11px] text-red-600">Use a page on the store, like /shop, or a full address starting with https://.</p>
            ) : null}
          </div>
        ) : null}
        <div className="relative">
          {!plain && placeholder ? (
            <div className="pointer-events-none absolute left-3 top-2 whitespace-pre-line text-sm text-gray-400">
              {placeholder}
            </div>
          ) : null}
          <div
            ref={ref}
            id={id}
            role="textbox"
            aria-multiline="true"
            aria-label={label}
            contentEditable={!readOnly}
            aria-readonly={readOnly || undefined}
            suppressContentEditableWarning
            onInput={readOnly ? undefined : emit}
            onPaste={(e) => {
              e.preventDefault();
              document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
            }}
            onKeyUp={refreshActive}
            onMouseUp={refreshActive}
            onFocus={refreshActive}
            style={{ minHeight: `${rows * 1.5 + 1}rem` }}
            className="px-3 py-2 text-sm leading-6 text-gray-900 outline-none [&_a]:underline [&_a]:underline-offset-2 [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p+p]:mt-2 [&_p+ol]:mt-2 [&_p+ul]:mt-2 [&_ul+p]:mt-2 [&_ol+p]:mt-2 [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-5"
          />
        </div>
      </div>
      {hint ? <p className="text-[11px] text-gray-400">{hint}</p> : null}
    </div>
  );
}
