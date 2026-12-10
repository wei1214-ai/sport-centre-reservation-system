"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

/**
 * Top navigation progress bar.
 *
 * Starts when a same-origin link is clicked and only completes once the
 * pathname actually changes — i.e. when the new page has been committed —
 * instead of stopping as soon as the HTML shell arrives like the browser
 * spinner does. A fallback timeout covers same-page or failed navigations.
 */
export function NavigationProgress() {
  const pathname = usePathname();
  const [width, setWidth] = React.useState(0);
  const [visible, setVisible] = React.useState(false);

  const activeRef = React.useRef(false);
  const trickleRef = React.useRef<number | null>(null);
  const timersRef = React.useRef<number[]>([]);
  const firstRenderRef = React.useRef(true);

  const clearTrickle = React.useCallback(() => {
    if (trickleRef.current !== null) {
      window.clearInterval(trickleRef.current);
      trickleRef.current = null;
    }
  }, []);

  const complete = React.useCallback(() => {
    if (!activeRef.current) return;
    activeRef.current = false;
    clearTrickle();
    setWidth(100);
    const hide = window.setTimeout(() => {
      setVisible(false);
      setWidth(0);
    }, 250);
    timersRef.current.push(hide);
  }, [clearTrickle]);

  const start = React.useCallback(() => {
    if (activeRef.current) return;
    activeRef.current = true;
    setVisible(true);
    setWidth(12);
    trickleRef.current = window.setInterval(() => {
      setWidth((w) => (w >= 90 ? w : w + (90 - w) * 0.12));
    }, 180);
    const fallback = window.setTimeout(complete, 4000);
    timersRef.current.push(fallback);
  }, [complete]);

  // A new pathname means the navigation has actually landed.
  React.useEffect(() => {
    if (firstRenderRef.current) {
      firstRenderRef.current = false;
      return;
    }
    complete();
  }, [pathname, complete]);

  // Start on any same-origin link click (capture phase, before navigation).
  React.useEffect(() => {
    function onClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const anchor = (event.target as HTMLElement | null)?.closest<HTMLAnchorElement>("a[href]");
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const href = new URL(anchor.href, window.location.href);
      if (href.origin !== window.location.origin) return;
      if (href.pathname === window.location.pathname && href.hash) return;
      start();
    }

    document.addEventListener("click", onClick, true);
    const timers = timersRef.current;
    return () => {
      document.removeEventListener("click", onClick, true);
      clearTrickle();
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [start, clearTrickle]);

  if (!visible) return null;

  return (
    <div
      aria-hidden
      className="fixed inset-x-0 top-0 z-[100] h-[3px] bg-brand transition-[width,opacity] duration-200 ease-out"
      style={{ width: `${width}%`, opacity: width >= 100 ? 0 : 1 }}
    />
  );
}
