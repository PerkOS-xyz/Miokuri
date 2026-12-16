"use client";

import { useEffect, useState } from "react";
import { useT } from "./i18n";

/** One agent's turn in a decision: who, what it concluded, in one sentence. */
export interface CrewStep {
  role: "scout" | "strategist" | "risk" | "trader" | "auditor";
  name: string;
  state: "pass" | "fail" | "skip" | "info";
  text: string;
}

const STEP_MS = 420;

/**
 * The crew working through one decision, seat by seat. Each agent lights up in turn, says what it concluded, and
 * hands off to the next; a "no" stops the chain and the later seats stay unlit. `runKey` replays the animation
 * (change it when the decision changes). Respects reduced motion.
 */
export function AgentGraph({ steps, runKey, compact }: { steps: CrewStep[]; runKey: string; compact?: boolean }) {
  const t = useT();
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let i = 0;
    const tick = () => { i += 1; setShown(i); };
    const first = setTimeout(() => { setShown(reduce ? steps.length : 0); }, 0);
    if (reduce) return () => clearTimeout(first);
    const timer = setInterval(() => { if (i >= steps.length) { clearInterval(timer); return; } tick(); }, STEP_MS);
    return () => { clearTimeout(first); clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runKey]);

  return (
    <ol className="relative" aria-live="polite">
      {steps.map((s, i) => {
        const on = i < shown;
        const state = s.state;
        const after = state === "skip";
        const tone = !on ? "text-dim" : state === "pass" ? "text-go" : state === "fail" ? "text-wash" : state === "skip" ? "text-dim" : "text-paper";
        const ring = !on ? "border-line opacity-50" : state === "pass" ? "border-go" : state === "fail" ? "border-wash" : state === "skip" ? "border-line opacity-50" : "border-paper/60";
        const last = i === steps.length - 1;
        return (
          <li key={s.role} className={`relative grid grid-cols-[40px_1fr] gap-3 ${compact ? "pb-3" : "pb-4"} last:pb-0`}>
            {!last && <span className={`absolute left-[19px] top-10 h-[calc(100%-36px)] w-px transition-colors duration-300 ${on && i + 1 < shown && steps[i + 1]?.state !== "skip" ? "bg-go/60" : "bg-line"}`} aria-hidden />}
            <span className={`relative h-10 w-10 overflow-hidden rounded-full border-2 transition-all duration-300 ${ring} ${on && i === shown - 1 ? "scale-110" : ""}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/brand/seats/${s.role}.webp`} alt="" width={40} height={40} className={`h-full w-full object-cover ${on && state !== "skip" ? "" : "grayscale"}`} />
            </span>
            <div className={`min-w-0 transition-opacity duration-300 ${on ? "opacity-100" : "opacity-40"}`}>
              <p className="flex items-center gap-2 text-[13px]">
                <span className="text-paper">{s.name}</span>
                <span className={`text-[12px] ${tone}`} aria-hidden>{!on ? "" : state === "pass" ? "✓" : state === "fail" ? "✕" : state === "skip" ? "–" : "•"}</span>
                <span className="sr-only">{state === "pass" ? t("passed||this crew seat approved") : state === "fail" ? t("said no||this crew seat refused") : state === "skip" ? t("not reached||an earlier seat said no") : ""}</span>
              </p>
              <p className={`${compact ? "text-[12.5px]" : "text-[13.5px]"} leading-snug ${after ? "text-dim" : "text-mute"}`}>{s.text}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
