"use client";

/**
 * The three things you change about a task without opening it: status,
 * priority and due date. Each is a small pill in the brand's look that says
 * what it is at a glance (an icon and a tint) and changes in place: status and
 * priority open a short menu, the due date opens the calendar.
 */

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  Calendar,
  CalendarClock,
  Check,
  ChevronDown,
  CircleCheck,
  CircleDashed,
  CircleDot,
  Plus,
  SignalHigh,
  SignalLow,
  SignalMedium,
} from "lucide-react";
import clsx from "clsx";
import { daysUntil, dueLabel, formatTaskDate } from "@/lib/taskText";
import type { TaskStatus } from "./AddTaskModal";

const PILL =
  "inline-flex h-6 max-w-full items-center gap-1 rounded-full px-2 text-[11px] font-semibold leading-none ring-1 ring-inset transition " +
  "hover:shadow-[0_4px_10px_-6px_rgb(16_41_58/0.45)] focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60 disabled:opacity-60";

/** Nothing set yet: a quiet dashed pill that asks to be filled in. */
const EMPTY =
  "inline-flex h-6 items-center gap-1 rounded-full border border-dashed border-brand-900/20 px-2 text-[11px] font-medium leading-none text-ink-subtle transition " +
  "hover:border-brand-500/60 hover:bg-brand-50/60 hover:text-brand-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60";

type Choice<T extends string> = {
  value: T;
  label: string;
  icon: React.ReactNode;
  /** Tint of the pill when this is the value. */
  tone: string;
  /** Colour of the icon in the menu. */
  iconTone: string;
};

const NEUTRAL = "bg-white/80 text-ink-muted ring-brand-900/12";

export const STATUS_CHOICES: Choice<TaskStatus>[] = [
  { value: "todo", label: "To Do", icon: <CircleDashed size={12} />, tone: NEUTRAL, iconTone: "text-ink-subtle" },
  {
    value: "in_progress",
    label: "In Progress",
    icon: <CircleDot size={12} />,
    tone: "bg-brand-50 text-brand-700 ring-brand-500/30",
    iconTone: "text-brand-600",
  },
  {
    value: "done",
    label: "Done",
    icon: <CircleCheck size={12} />,
    tone: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
    iconTone: "text-emerald-600",
  },
];

export const PRIORITY_CHOICES: Choice<string>[] = [
  {
    value: "High",
    label: "High",
    icon: <SignalHigh size={12} />,
    tone: "bg-rose-50 text-rose-700 ring-rose-600/15",
    iconTone: "text-rose-600",
  },
  {
    value: "Medium",
    label: "Medium",
    icon: <SignalMedium size={12} />,
    tone: "bg-amber-50 text-amber-800 ring-amber-600/20",
    iconTone: "text-amber-600",
  },
  { value: "Low", label: "Low", icon: <SignalLow size={12} />, tone: NEUTRAL, iconTone: "text-ink-subtle" },
];

/* ─── A pill that opens a short menu ─── */

function PillMenu<T extends string>({
  value,
  choices,
  onChange,
  label,
  emptyLabel,
}: {
  value: T | null;
  choices: Choice<T>[];
  onChange: (v: T) => void;
  /** Said to screen readers, e.g. "Status of Order labels". */
  label: string;
  emptyLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number; up: boolean } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const current = choices.find((c) => c.value === value) ?? null;

  // The list sits in a card that clips what hangs out of it, so the menu is
  // drawn on the page itself, placed under (or, near the bottom, over) the pill.
  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    const up = window.innerHeight - r.bottom < 150;
    setPos({ left: Math.min(r.left, window.innerWidth - 176), top: up ? r.top - 6 : r.bottom + 6, up });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btn.current?.contains(t) || menu.current?.contains(t)) return;
      close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        close();
        btn.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  return (
    <>
      <button
        ref={btn}
        type="button"
        aria-label={`${label}: ${current?.label ?? "not set"}. Change`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className={current ? clsx(PILL, current.tone) : EMPTY}
      >
        {current ? (
          <>
            {current.icon}
            <span className="truncate">{current.label}</span>
            <ChevronDown size={10} className={clsx("shrink-0 opacity-50 transition-transform", open && "rotate-180")} />
          </>
        ) : (
          <>
            <Plus size={10} />
            {emptyLabel ?? "Set"}
          </>
        )}
      </button>

      {open && pos
        ? createPortal(
            <div
              ref={menu}
              role="menu"
              aria-label={label}
              onClick={(e) => e.stopPropagation()}
              style={{ left: pos.left, top: pos.top, transform: pos.up ? "translateY(-100%)" : undefined }}
              className="fixed z-[80] w-44"
            >
              <div className="glass-menu p-1">
                {choices.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={c.value === value}
                    autoFocus={c.value === value}
                    onClick={() => {
                      setOpen(false);
                      if (c.value !== value) onChange(c.value);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-ink transition hover:bg-brand-50 focus:bg-brand-50 focus:outline-none"
                  >
                    <span className={c.iconTone}>{c.icon}</span>
                    {c.label}
                    {c.value === value ? <Check size={12} className="ml-auto text-brand-600" /> : null}
                  </button>
                ))}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

export function StatusPill({
  value,
  onChange,
  taskName,
}: {
  value: TaskStatus | null;
  onChange: (s: TaskStatus) => void;
  taskName: string;
}) {
  return <PillMenu value={value ?? "todo"} choices={STATUS_CHOICES} onChange={onChange} label={`Status of ${taskName}`} />;
}

export function PriorityPill({
  value,
  onChange,
  taskName,
}: {
  value: string | null;
  onChange: (p: string) => void;
  taskName: string;
}) {
  return (
    <PillMenu
      value={value}
      choices={PRIORITY_CHOICES}
      onChange={onChange}
      label={`Priority of ${taskName}`}
      emptyLabel="Priority"
    />
  );
}

/* ─── Due date: says how soon, opens the calendar ─── */

export function DuePill({
  value,
  done,
  onChange,
  taskName,
}: {
  value: string | null;
  /** A finished task is never late: its date goes quiet. */
  done: boolean;
  onChange: (d: string | null) => void;
  taskName: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const days = value ? daysUntil(value) : null;
  const late = days !== null && days < 0 && !done;
  const today = days === 0 && !done;
  const soon = days !== null && days > 0 && days <= 2 && !done;

  const tone = done
    ? "bg-transparent text-ink-subtle ring-transparent"
    : late
      ? "bg-rose-50 text-rose-700 ring-rose-600/15"
      : today
        ? "bg-amber-50 text-amber-800 ring-amber-600/20"
        : soon
          ? "bg-brand-50 text-brand-700 ring-brand-500/30"
          : NEUTRAL;

  return (
    <span className="relative inline-flex max-w-full" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        aria-label={value ? `Due date of ${taskName}: ${dueLabel(value)}. Change` : `Set a due date for ${taskName}`}
        title={value ? `${dueLabel(value)}. Click to change` : "Set a due date"}
        onClick={() => {
          const el = input.current;
          if (!el) return;
          // Opens the browser's own calendar (it has Clear and Today in it).
          if (typeof el.showPicker === "function") el.showPicker();
          else el.focus();
        }}
        className={value ? clsx(PILL, "tabular-nums", tone) : EMPTY}
      >
        {value ? (
          <>
            {late ? <AlertCircle size={12} /> : today || soon ? <CalendarClock size={12} /> : <Calendar size={12} />}
            <span className="truncate">{formatTaskDate(value)}</span>
          </>
        ) : (
          <>
            <Plus size={10} />
            Date
          </>
        )}
      </button>
      <input
        ref={input}
        type="date"
        tabIndex={-1}
        aria-hidden
        value={value ? value.slice(0, 10) : ""}
        onChange={(e) => onChange(e.target.value || null)}
        className="pointer-events-none absolute bottom-0 left-0 h-0 w-0 opacity-0"
      />
    </span>
  );
}
