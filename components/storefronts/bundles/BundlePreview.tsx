"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Monitor, RefreshCw, Smartphone } from "lucide-react";
import clsx from "clsx";
import { bundleApi, errorText } from "./shared";

/** Desktop pages need their full width; they're drawn at it and scaled to fit. */
const WIDTH = { desktop: 1280, phone: 390 };

/**
 * The bundle's real page on the store, unpublished edits included. It reloads
 * in place when `version` changes, and a click on something in it names the
 * field it came from.
 */
export default function BundlePreview({
  id,
  version,
  show,
  onField,
}: {
  id: string;
  version: number;
  /** What's being worked on, brought into view. */
  show: { field: string; index: number } | null;
  onField: (field: string, index: number | null) => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [device, setDevice] = useState<"desktop" | "phone">("desktop");
  const [ready, setReady] = useState(false);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [reload, setReload] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const field = useRef(onField);
  useEffect(() => {
    field.current = onField;
  }, [onField]);

  useEffect(() => {
    let here = true;
    bundleApi<{ url: string }>(`/preview?id=${id}`)
      .then((r) => here && setUrl(`${r.url}&bare=1&edit=1`))
      .catch((e) => here && setError(errorText(e)));
    return () => {
      here = false;
    };
  }, [id]);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const read = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const m = e.data as { src?: string; type?: string; field?: unknown; index?: unknown };
      if (m?.src !== "bundle-edit") return;
      if (m.type === "ready") setReady(true);
      if (m.type === "field" && typeof m.field === "string") field.current(m.field, typeof m.index === "number" ? m.index : null);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // Refreshed in place, so its scroll stays where it was.
  useEffect(() => {
    if (version > 0) frame.current?.contentWindow?.postMessage({ src: "bundle-edit", type: "refresh" }, "*");
  }, [version]);

  // Again after each refresh: a new moment has only just been drawn.
  useEffect(() => {
    if (!show || !ready) return;
    const t = window.setTimeout(
      () => frame.current?.contentWindow?.postMessage({ src: "bundle-edit", type: "show", ...show }, "*"),
      version > 0 ? 1100 : 100,
    );
    return () => window.clearTimeout(t);
  }, [show, ready, version]);

  const again = useCallback(() => {
    setReady(false);
    setReload((n) => n + 1);
  }, []);

  const width = WIDTH[device];
  const scale = box.w ? Math.min(1, box.w / width) : 1;

  return (
    <section className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-line bg-surface">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <p className="min-w-0 flex-1 truncate text-xs text-ink-muted">Live preview. Click something to edit it.</p>
        <span className="inline-flex rounded-lg bg-surface-sunken p-0.5">
          {(
            [
              ["desktop", Monitor, "Desktop"],
              ["phone", Smartphone, "Phone"],
            ] as const
          ).map(([d, Icon, name]) => (
            <button
              key={d}
              type="button"
              aria-pressed={device === d}
              onClick={() => setDevice(d)}
              className={clsx("inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs", device === d ? "bg-surface font-medium text-ink shadow-sm" : "text-ink-muted")}
            >
              <Icon size={13} /> {name}
            </button>
          ))}
        </span>
        <button type="button" onClick={again} aria-label="Reload the preview" className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-sunken hover:text-ink">
          <RefreshCw size={14} />
        </button>
      </div>
      <div ref={wrap} className="relative min-h-0 flex-1 overflow-hidden bg-surface-sunken">
        {error ? (
          <p className="p-6 text-sm text-ink-muted">{error}</p>
        ) : (
          <>
            {!ready ? (
              <div className="absolute inset-0 z-10 grid place-items-center bg-surface/70">
                <Loader2 size={18} className="animate-spin text-ink-muted" />
              </div>
            ) : null}
            {url && box.w ? (
              <iframe
                key={reload}
                ref={frame}
                src={url}
                title="Bundle page on the store"
                // Pages without the editing script still show.
                onLoad={() => window.setTimeout(() => setReady(true), 400)}
                className="absolute top-0 origin-top-left bg-white"
                style={{
                  width,
                  height: box.h / scale,
                  transform: `scale(${scale})`,
                  left: Math.max(0, (box.w - width * scale) / 2),
                }}
              />
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}
