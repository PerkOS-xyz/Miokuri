"use client";

import { useEffect } from "react";
import type { FunnelEvent } from "@/lib/funnel";

/** Sends one anonymous funnel step (no cookie, nothing about the visitor). Never throws. */
export function track(e: FunnelEvent) {
  try {
    const body = JSON.stringify({ e });
    if (typeof navigator !== "undefined" && navigator.sendBeacon) navigator.sendBeacon("/api/event", new Blob([body], { type: "application/json" }));
    else void fetch("/api/event", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => undefined);
  } catch { /* a counter never breaks the page */ }
}

/** Counts one view of the page it sits on. */
export function Track({ e }: { e: FunnelEvent }) {
  useEffect(() => { track(e); }, [e]);
  return null;
}

/** A link that also counts a step when pressed (for server-rendered pages). */
export function TrackedLink({ e, className, href, children, external }: { e: FunnelEvent; className?: string; href: string; children: React.ReactNode; external?: boolean }) {
  return <a href={href} className={className} onClick={() => track(e)} {...(external ? { target: "_blank", rel: "noreferrer" } : {})}>{children}</a>;
}
