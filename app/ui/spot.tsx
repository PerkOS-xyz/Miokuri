"use client";

import { useEffect } from "react";

/**
 * One listener for every `.spot` card on the page (Tadashi's market grid): the spotlight follows the pointer inside
 * the card. The light's color is the card's own data, set by the card as `--glow` (green: a gap in its favor).
 */
export function SpotTracker() {
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest?.(".spot") as HTMLElement | null;
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty("--mx", `${e.clientX - r.left}px`);
      el.style.setProperty("--my", `${e.clientY - r.top}px`);
    };
    document.addEventListener("pointermove", move, { passive: true });
    return () => document.removeEventListener("pointermove", move);
  }, []);
  return null;
}
