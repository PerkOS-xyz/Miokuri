"use client";

import { NET } from "@/lib/network";
import type { Me } from "../visitor";
import { SEAT_COLOR, ago } from "./kit";

/**
 * What the crew actually did for this visitor, newest first: their own copies and their autopilot's buys and noes,
 * each with the seat that acted and its transaction. Only recorded events: nothing is shown as "working" here.
 */
type Item = { key: string; ts: number; seat: "trader" | "risk" | "you"; tone: string; title: string; text: string; tx?: string | null };

export function CrewActivity({ me, limit = 6 }: { me: Me; limit?: number }) {
  const items: Item[] = [
    ...(me.autopilot?.log ?? []).map((n, i) => ({
      key: `a${i}:${n.ts}`, ts: n.ts,
      // The Trader seat spends; a "no" from the autopilot is its rules (and Risk's limit) saying no.
      seat: n.kind === "bought" || n.kind === "failed" ? "trader" as const : "risk" as const,
      tone: n.kind === "bought" ? "text-go" : n.kind === "failed" ? "text-alert" : "text-wash",
      title: n.kind === "bought" ? "Your autopilot bought" : n.kind === "failed" ? "Your autopilot couldn't trade" : "Your autopilot waited",
      text: n.text, tx: n.tx,
    })),
    ...me.copies.map((c) => ({
      key: `c${c.tx}`, ts: c.ts, seat: "you" as const, tone: "text-go", title: "You copied a decision",
      text: `${c.side.toUpperCase()} for $${c.usdc.toFixed(2)} · receipt ${c.receiptId}`, tx: c.tx,
    })),
  ].sort((a, b) => b.ts - a.ts).slice(0, limit);

  return (
    <section className="rounded-2xl border border-line p-5" aria-label="Activity for you">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h2 className="whitespace-nowrap font-display text-[22px]">Activity for you</h2>
        <span className="text-[12px] text-dim">your copies and your autopilot, newest first</span>
      </div>
      {items.length === 0 ? (
        <p className="mt-3 text-[14px] leading-relaxed text-mute">Nothing yet. When you copy a decision or your autopilot acts, each step shows up here with its transaction.</p>
      ) : (
        <ol className="mt-3 space-y-3">
          {items.map((it) => (
            <li key={it.key} className="flex gap-3">
              {it.seat === "you" ? (
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-paper/40 bg-ink-3 text-[11px] text-paper">You</span>
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`/brand/seats/${it.seat}.webp`} alt={it.seat} width={36} height={36} className="h-9 w-9 shrink-0 rounded-full object-cover" style={{ boxShadow: `0 0 0 2px ${SEAT_COLOR[it.seat]}66` }} />
              )}
              <div className="min-w-0 text-[13px] leading-relaxed">
                <p><span className={it.tone}>{it.title}</span> <span className="text-dim">· {ago(it.ts)}</span>{it.tx && <> · <a className="link" href={NET.tx(it.tx)} target="_blank" rel="noreferrer">on Solana ↗</a></>}</p>
                <p className="text-mute">{it.text}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
