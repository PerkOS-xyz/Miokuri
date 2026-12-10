"use client";

import { seatTitle } from "@/lib/crew";
import { NET } from "@/lib/network";

import NumberFlow from "@number-flow/react";
import { useEffect, useState } from "react";
import { useFlash } from "./live";

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Any = any;

export const pct = (v: number | null | undefined, d = 1) => (v == null ? "—" : `${(v * 100).toFixed(d)}%`);
export const pts = (v: number) => `${(v * 100).toFixed(1)} pts`;
export const short = (a: string, n = 4) => (a ? `${a.slice(0, n)}…${a.slice(-n)}` : "");
export const ago = (ts: number) => {
  if (!ts) return "never";
  const s = Math.max(Math.floor((Date.now() - ts) / 1000), 0);
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`;
};
export const clock = (ts: number) => new Date(ts).toLocaleTimeString([], { hour12: false, hour: "2-digit", minute: "2-digit" });

/** Outcome vocabulary. A refusal is not an error: it is the name of the product, so it reads "Let go" in a calm tone. */
export const OUTCOME: Record<string, { name: string; tone: string; text: string; border: string; dot: string }> = {
  COPIED: { name: "Copied", tone: "go", text: "text-go", border: "border-go/50", dot: "bg-go" },
  PAPER: { name: "Paper copy", tone: "hold", text: "text-hold", border: "border-hold/50", dot: "bg-hold" },
  NOT_COPIED: { name: "Let go", tone: "wash", text: "text-wash", border: "border-wash/40", dot: "bg-wash" },
  FAILED: { name: "Failed", tone: "dim", text: "text-mute", border: "border-line", dot: "bg-dim" },
};
export const kindOf = (t: string) => (t === "market_prob" ? "market price" : t === "wallet" ? "wallet fill" : "X call");

/** Each seat's colour, from the brand kit: used for its portrait ring and its lines in activity lists. */
export const SEAT_COLOR: Record<string, string> = { scout: "#03E1FF", strategist: "#9945FF", risk: "#a8a29e", trader: "#14F195", auditor: "#DC1FFF" };

/** Each seat with its crew member: `title` is "Name · Seat" (see lib/crew). */
export const SEATS: { role: string; title: string; job: string }[] = [
  { role: "scout", title: seatTitle("scout"), job: "Turns outside sources into structured signals" },
  { role: "strategist", title: seatTitle("strategist"), job: "Decides what to follow and how hard" },
  { role: "risk", title: seatTitle("risk"), job: "Five fixed gates. No model, no discretion" },
  { role: "trader", title: seatTitle("trader"), job: "Executes the strategy inside the mandate" },
  { role: "auditor", title: seatTitle("auditor"), job: "Writes and anchors a receipt per decision" },
];

/** A number that eases to its new value instead of jumping. */
export function Counter({ value, decimals = 0, prefix = "", suffix = "", plain }: { value: number; decimals?: number; prefix?: string; suffix?: string; /** Plain text (inside a gradient-clipped heading, where rolling digits would render invisible). */ plain?: boolean }) {
  // Shown as it is on load (counting up from zero made real figures look like a show); when the desk's data changes,
  // the digits roll to the new value and flash once in its direction.
  const flash = useFlash(value);
  if (plain) return <span className={`num ${flash}`}>{prefix}{value.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}{suffix}</span>;
  return (
    <span className={`num inline-block ${flash}`}>
      <NumberFlow value={value} format={{ minimumFractionDigits: decimals, maximumFractionDigits: decimals }} prefix={prefix} suffix={suffix} respectMotionPreference />
    </span>
  );
}

/** Reveals a hash left to right while the rest still churns: the Auditor writing the root. */
export function Scramble({ text, active }: { text: string; active: boolean }) {
  const [n, setN] = useState(active ? 0 : text.length);
  const [salt, setSalt] = useState(0);
  useEffect(() => {
    if (!active) return;
    let i = 0;
    const t = setInterval(() => { i += 2; setN(Math.min(i, text.length)); setSalt((x) => x + 1); if (i >= text.length) clearInterval(t); }, 45);
    return () => clearInterval(t);
  }, [text, active]);
  const HEX = "0123456789abcdef";
  const shown = Math.min(n, text.length);
  let rest = "";
  for (let k = shown; k < text.length; k++) rest += HEX[(k * 7 + salt * 5 + text.charCodeAt(k)) % 16];
  return <span className="num"><span className="text-paper">{text.slice(0, shown)}</span><span className="text-dim">{rest}</span></span>;
}

/** The running tape of decisions across the top of the desk. */
export function Tape({ receipts, onPick, fresh }: { receipts: Any[]; onPick: (id: string) => void; fresh?: Set<string> }) {
  if (!receipts.length) return null;
  const items = receipts.slice(0, 14);
  const row = (dup: boolean) => (
    <div className="flex shrink-0 items-center" aria-hidden={dup}>
      {items.map((r) => {
        const o = OUTCOME[r.outcome] ?? OUTCOME.FAILED;
        return (
          <button key={(dup ? "b" : "a") + r.id} tabIndex={dup ? -1 : 0} onClick={() => onPick(r.id)} className={`group flex items-center gap-2.5 whitespace-nowrap rounded px-5 py-2 text-[11.5px] ${fresh?.has(r.id) ? "arrive" : ""}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${o.dot}`} />
            <span className={`font-medium uppercase tracking-[0.14em] ${o.text}`}>{o.name}</span>
            <span className="text-mute">{kindOf(r.signal.sourceType)}</span>
            <span className="num text-dim">gap {pts(r.risk.costs.gapGross)} · cost {pts(r.risk.costs.totalCost)}</span>
            {r.execution && !r.execution.error && <span className="num text-paper/80">{r.execution.amountInUsdc} {NET.unit} {String(r.signal.side).toUpperCase()}</span>}
            <span className="num text-dim group-hover:text-paper">{r.id}</span>
          </button>
        );
      })}
    </div>
  );
  return (
    <div className="tape relative overflow-hidden border-b border-line bg-ink-2/70">
      <div className="tape-track flex w-max">{row(false)}{row(true)}</div>
      <div className="pointer-events-none absolute inset-y-0 left-0 w-16 bg-gradient-to-r from-ink to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 right-0 w-44 bg-gradient-to-l from-ink via-ink to-transparent" />
      <div className="absolute inset-y-0 right-3 flex items-center"><span className="rounded-md border border-go/50 bg-ink px-2 py-0.5 text-[9.5px] font-medium uppercase tracking-[0.16em] text-go" title={NET.isMainnet ? "Real USDC on Solana mainnet" : "Test tokens with no value"}>{NET.isMainnet ? "Mainnet · real USDC" : "Devnet · test tokens"}</span></div>
    </div>
  );
}
