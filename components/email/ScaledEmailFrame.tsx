"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";

/**
 * An email preview that is always laid out at a real inbox width.
 *
 * Our emails put columns side by side only when the window is at least about
 * 624px wide (600px of email plus its page margin); narrower than that they
 * stack, as they should on a phone. A preview box is often narrower than that
 * (half of a modal, a side panel, and everything is drawn at 0.8 size on
 * desktop), so an iframe that simply fills its box showed the phone layout and
 * called it "desktop". Here the iframe is given the full desktop width and
 * then shrunk with a transform to fit the box, so the layout is the desktop
 * one at any size.
 *
 * Widths are set inline, in real pixels, on purpose: sizes in class names are
 * multiplied by the app's --ui-scale, and an email's breakpoint is not.
 */

/** The narrowest window that still shows the desktop layout, with a little room. */
export const EMAIL_DESKTOP_WIDTH = 660;
export const EMAIL_PHONE_WIDTH = 390;

export default function ScaledEmailFrame({
  html,
  title,
  device = "desktop",
  autoHeight = false,
  sandbox = "",
  className,
  style,
}: {
  html: string;
  title: string;
  device?: "desktop" | "phone";
  /** Grow to the email's full height instead of filling the box and scrolling inside.
      Needs `allow-same-origin` in `sandbox` so the height can be read. */
  autoHeight?: boolean;
  sandbox?: string;
  /** For the box. Without autoHeight it must give the box a height (h-full, flex-1…). */
  className?: string;
  style?: CSSProperties;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [contentH, setContentH] = useState(480);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Desktop: at least the desktop width, wider when the box has the room.
  // Phone: a phone's width, centred.
  const layoutW = device === "phone" ? EMAIL_PHONE_WIDTH : Math.max(size.w, EMAIL_DESKTOP_WIDTH);
  const scale = size.w > 0 ? Math.min(1, size.w / layoutW) : 1;
  const left = Math.max(0, (size.w - layoutW * scale) / 2);
  const frameH = autoHeight ? contentH : size.h / scale;

  return (
    <div
      ref={box}
      className={className}
      style={{ position: "relative", overflow: "hidden", ...(autoHeight ? { height: Math.ceil(contentH * scale) } : null), ...style }}
    >
      {size.w > 0 && (
        <iframe
          title={title}
          srcDoc={html}
          sandbox={sandbox}
          onLoad={
            autoHeight
              ? (e) => {
                  const doc = (e.target as HTMLIFrameElement).contentDocument;
                  if (doc?.documentElement) setContentH(doc.documentElement.scrollHeight + 4);
                }
              : undefined
          }
          style={{
            position: "absolute",
            top: 0,
            left,
            width: layoutW,
            height: frameH,
            border: 0,
            background: "#fff",
            transform: scale < 1 ? `scale(${scale})` : undefined,
            transformOrigin: "top left",
          }}
        />
      )}
    </div>
  );
}
