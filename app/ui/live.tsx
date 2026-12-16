"use client";

import NumberFlow, { type Format } from "@number-flow/react";
import { useEffect, useRef, useState } from "react";
import type { T } from "@/lib/i18n";
import { useT } from "./i18n";

/** "+3.2 pts" in the page's language, from a number already written out with its sign. An empty text gives the unit alone. */
export const ptsText = (n: string, t: T) => t("{n} pts||percentage points, short", { n });

/**
 * Live data, made visible. Rule: light is data. A number only moves or flashes when the value behind it changed
 * (a new price, a new decision, a new result). Nothing counts up from zero on load, and nothing moves without a reason.
 */

/** "flash-up" / "flash-down" for ~900 ms after `value` changes (never on the first render). */
export function useFlash(value: number | null | undefined): string {
  const prev = useRef(value);
  const [cls, setCls] = useState("");
  useEffect(() => {
    const before = prev.current;
    prev.current = value;
    if (before == null || value == null || before === value) return;
    const t0 = setTimeout(() => setCls(value > before ? "flash-up" : "flash-down"), 0);
    const t1 = setTimeout(() => setCls(""), 950);
    return () => { clearTimeout(t0); clearTimeout(t1); };
  }, [value]);
  return cls;
}

type Fmt = "pct" | "pts" | "usd" | "signed-usd" | "int" | "cents";
const FORMAT: Record<Fmt, Format> = {
  pct: { maximumFractionDigits: 0 },
  pts: { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "exceptZero" },
  usd: { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 },
  "signed-usd": { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" },
  int: { maximumFractionDigits: 0 },
  cents: { maximumFractionDigits: 1 },
};

/**
 * A live number: its digits roll and it flashes once when the value changes. `pct` and `cents` take a 0..1 value.
 */
export function LiveNum({ value, fmt = "int", className = "", suffix, prefix }: { value: number | null | undefined; fmt?: Fmt; className?: string; suffix?: string; prefix?: string }) {
  const t = useT();
  const flash = useFlash(value);
  if (value == null || !Number.isFinite(value)) return <span className={className}>—</span>;
  const shown = fmt === "pct" || fmt === "cents" || fmt === "pts" ? value * 100 : value;
  const sfx = suffix ?? (fmt === "pct" ? "%" : fmt === "cents" ? "¢" : fmt === "pts" ? ptsText("", t) : "");
  return (
    <span className={`num inline-block px-0.5 ${flash} ${className}`}>
      <NumberFlow value={shown} format={FORMAT[fmt]} prefix={prefix} suffix={sfx} respectMotionPreference />
    </span>
  );
}

/** "Updated 12 s ago", with a ring that fills until the next real refresh. `at` is when the data last arrived. */
export function RefreshRing({ at, every, label }: { at: number | null; every: number; label?: (secs: number | null) => string }) {
  const t = useT();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const first = setTimeout(() => setNow(Date.now()), 0);
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => { clearTimeout(first); clearInterval(id); };
  }, []);
  const p = at != null && now != null ? Math.min(1, (now - at) / every) : 0;
  const secs = at != null && now != null ? Math.max(0, Math.round((now - at) / 1000)) : null;
  return (
    <span className="inline-flex items-center gap-1.5 text-[11.5px] text-mute">
      <span className="refresh-ring relative grid h-3.5 w-3.5 place-items-center" style={{ ["--p" as string]: p }} aria-hidden>
        <span className="h-2 w-2 rounded-full bg-ink" />
      </span>
      <span className="num">{label ? label(secs) : secs == null ? "…" : secs < 60 ? t("updated {n}s ago", { n: secs }) : t("updated {n}m ago||minutes", { n: Math.floor(secs / 60) })}</span>
    </span>
  );
}

/** "Next turn in 3:42": when the desk will look at the markets again, from its last turn and its cadence. */
export function NextTurn({ lastTurnAt, everyMs }: { lastTurnAt: number | null; everyMs: number }) {
  const t = useT();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const first = setTimeout(() => setNow(Date.now()), 0);
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => { clearTimeout(first); clearInterval(id); };
  }, []);
  if (!lastTurnAt || now == null) return null;
  const left = lastTurnAt + everyMs - now;
  const txt = left <= 0 ? t("a turn is due now") : t("next turn in {time}", { time: `${Math.floor(left / 60_000)}:${String(Math.floor((left % 60_000) / 1000)).padStart(2, "0")}` });
  return (
    <span className="inline-flex items-center gap-1.5 text-[11.5px] text-mute">
      <span className="live-dot inline-block h-1.5 w-1.5 rounded-full bg-go" aria-hidden />
      <span className="num">{txt}</span>
    </span>
  );
}
