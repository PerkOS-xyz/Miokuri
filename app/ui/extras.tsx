"use client";

import { NET } from "@/lib/network";

import { useState } from "react";
import { type Any } from "./kit";

/** Recomputes the receipt's SHA-256 in this browser from the exact bytes the desk hashed, and compares it with the root. */
export function Verify({ id, root, anchorUrl }: { id: string; root: string; anchorUrl: string | null }) {
  const [st, setSt] = useState<"idle" | "busy" | "ok" | "bad" | "err">("idle");
  const run = async () => {
    setSt("busy");
    try {
      const res = await fetch(`/api/receipt/${id}`, { cache: "no-store" });
      const j = await res.json();
      const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(j.canonical));
      const hex = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
      setSt(hex === root && hex === j.root ? "ok" : "bad");
    } catch { setSt("err"); }
  };
  if (st === "ok") return <span className="text-go">✓ hash recomputed in your browser: it matches{anchorUrl ? <> · <a className="link" href={anchorUrl} target="_blank" rel="noreferrer">same root on {NET.label}</a></> : ""}</span>;
  if (st === "bad") return <span className="text-alert">✕ the recomputed hash does not match this root</span>;
  return <button onClick={run} disabled={st === "busy"} className="rounded-md border border-line px-2 py-1 text-paper hover:border-go">{st === "busy" ? "Hashing…" : st === "err" ? "Could not fetch, retry" : "Verify in your browser"}</button>;
}

/**
 * Hindsight for a signal the desk let go: what copying it would be worth now, per share, after the costs it was quoted.
 * Unrealised and marked at the source's current price. Positive means letting go has cost so far: that goes on the record too.
 */
export function hindsight(r: Any, pSourceNow: number | null | undefined): number | null {
  if (r.outcome !== "NOT_COPIED" || pSourceNow == null || r.risk?.pAmm == null) return null;
  const yes = r.signal.side === "yes";
  const entry = yes ? r.risk.pAmm : 1 - r.risk.pAmm;
  const mark = yes ? pSourceNow : 1 - pSourceNow;
  return mark - entry - (r.risk.costs?.totalCost ?? 0);
}

const SHORT: Record<string, string> = { freshness: "fresh", edge: "edge clears cost", sizing: "size fits", exposure: "inside caps", mandate: "mandate allows" };

/** Where signals stop: how many of the decisions on record got past each fixed gate, in order. Zeros are shown, not hidden. */
export function Funnel({ receipts }: { receipts: Any[] }) {
  if (!receipts.length) return null;
  const gates: Any[] = receipts[0].risk.gates;
  const steps: { k: string; n: number }[] = [{ k: "signals read", n: receipts.length }];
  gates.forEach((g, i) => steps.push({ k: SHORT[g.id] ?? g.label, n: receipts.filter((r) => r.risk.gates.slice(0, i + 1).every((x: Any) => x.pass)).length }));
  steps.push({ k: "copied on-chain", n: receipts.filter((r) => r.outcome === "COPIED").length });
  const max = Math.max(receipts.length, 1);
  return (
    <div className="grid gap-x-3 gap-y-1.5 sm:grid-cols-7">
      {steps.map((s, i) => (
        <div key={s.k} className="min-w-0">
          <div className="flex items-baseline justify-between gap-2 sm:block">
            <div className="num text-[19px] leading-none">{s.n}</div>
            <div className="mt-1 truncate text-[10px] uppercase tracking-[0.1em] text-dim" title={s.k}>{s.k}</div>
          </div>
          <div className="mt-1.5 h-1 overflow-hidden rounded bg-ink-3"><div className={`h-full rounded ${i === steps.length - 1 ? "bg-go" : "rail-fill"}`} style={{ width: `${(s.n / max) * 100}%`, transition: "width 0.9s ease-out" }} /></div>
        </div>
      ))}
    </div>
  );
}

const KIND: Record<string, string> = { tighten: "border-alert/60 text-alert", demote: "border-alert/60 text-alert", relax: "border-go/50 text-go", promote: "border-go/50 text-go" };
const FIELD: Record<string, (v: Any) => string> = {
  minEdgeBps: (v) => `${(Number(v) / 100).toFixed(2)} pts`,
  weight: (v) => `${Number(v).toFixed(2)}×`,
  mode: (v) => String(v),
};
const NAME: Record<string, string> = { minEdgeBps: "edge bar", weight: "size", mode: "mode" };

/** Autolearning: every change the desk made to itself, with its evidence, hashed and anchored like a receipt. */
const LESSONS_PAGE = 2;

export function Learned({ learning }: { learning: Any }) {
  const lessons: Any[] = learning?.lessons ?? [];
  const [all, setAll] = useState(false);
  return (
    <section className="panel px-4 py-4 sm:px-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-lg">What it learned</h2>
        <span className={`label ${learning?.on ? "text-go" : "text-dim"}`}>{learning?.on ? "autolearning on" : "learning paused"}</span>
      </div>
      <p className="mt-1.5 text-[12.5px] leading-relaxed text-mute">
        After every turn the desk marks its own receipts at the source&apos;s current price: what its copies are worth, and what the signals it let go would have made after costs. When a source&apos;s record is clear, it moves one setting one small step, inside the rails. Each lesson counts only decisions made since the previous one, and it never asks for more than 0.3 pts less edge than the Strategist set. Risk never learns.
      </p>
      {lessons.length === 0 ? (
        <p className="mt-3 text-[12.5px] text-dim">No lesson yet: no source has a clear enough record. A move needs at least three decisions, each ten minutes old, pointing the same way.</p>
      ) : lessons.slice(0, all ? lessons.length : LESSONS_PAGE).map((l) => (
        <div key={l.id} className="mt-3 border-t border-line pt-3">
          <div className="flex items-center gap-2 text-[11px]">
            <span className={`rounded border px-1.5 py-0.5 uppercase tracking-wider ${KIND[l.kind] ?? "border-line text-mute"}`}>{l.kind}</span>
            <span className="truncate text-mute">{l.sourceLabel}</span>
            <span className="num ml-auto shrink-0 text-dim">{l.id}</span>
          </div>
          <p className="num mt-1.5 text-xs text-paper">
            {l.changes.map((c: Any) => `${NAME[c.field] ?? c.field} ${(FIELD[c.field] ?? String)(c.from)} → ${(FIELD[c.field] ?? String)(c.to)}`).join(" · ")}
          </p>
          <p className="mt-1 text-[12.5px] leading-relaxed text-paper/85">{l.why}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-dim">
            <span>evidence: {l.evidence.slice(-4).join(", ")}{l.evidence.length > 4 ? ` +${l.evidence.length - 4}` : ""}</span>
            <Verify id={l.id} root={l.root} anchorUrl={l.anchorUrl} />
          </div>
        </div>
      ))}
      {lessons.length > LESSONS_PAGE && (
        <button onClick={() => setAll(!all)} className="mt-3 w-full rounded-lg border border-line px-3 py-1.5 text-xs text-mute hover:text-paper">
          {all ? "Show the latest only" : `Show ${lessons.length - LESSONS_PAGE} earlier lesson${lessons.length - LESSONS_PAGE === 1 ? "" : "s"}`}
        </button>
      )}
    </section>
  );
}
