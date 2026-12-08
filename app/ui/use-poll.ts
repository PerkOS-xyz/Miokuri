"use client";
import { useEffect } from "react";

/**
 * Polls `fn` politely. Every open tab multiplies the load on the data store, so:
 *  - a hidden tab does not poll at all, and reads once as soon as it is shown again;
 *  - while nothing changes, the wait grows from `every` to `max` (fn returns false for "unchanged");
 *  - a failure waits longer each time, up to `max * 2`;
 *  - any change brings the wait back to `every`.
 * `fn` may return nothing, which counts as a change (fixed interval, still paused while hidden).
 * A new `fn` (its inputs changed) starts over with an immediate read.
 */
export function usePoll(fn: () => Promise<boolean | void>, every: number, max = every): void {
  useEffect(() => {
    let wait = every, timer: ReturnType<typeof setTimeout> | undefined, running = false, stopped = false, last = 0;
    const schedule = () => { clearTimeout(timer); if (!stopped && document.visibilityState !== "hidden") timer = setTimeout(tick, wait); };
    async function tick() {
      if (running || stopped) return;
      running = true; last = Date.now();
      try {
        const changed = await fn();
        wait = changed === false ? Math.min(Math.round(wait * 1.5), max) : every;
      } catch {
        wait = Math.min(wait * 2, max * 2);
      }
      running = false;
      schedule();
    }
    const onVisible = () => {
      if (document.visibilityState === "hidden") { clearTimeout(timer); return; }
      wait = every;
      if (Date.now() - last >= every) void tick(); else schedule();
    };
    timer = setTimeout(tick, 0);
    document.addEventListener("visibilitychange", onVisible);
    return () => { stopped = true; clearTimeout(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [fn, every, max]);
}
