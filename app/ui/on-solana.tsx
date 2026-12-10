import type { ExecQuote } from "@/lib/ports";

const c1 = (x: number) => `${(x * 100).toFixed(1)}¢`;

/**
 * The same market where it trades on Solana today, with real money and the person's own wallet. Read-only evidence:
 * Miokuri doesn't place this trade, and the venue's own rules (fees, who may buy) are shown as they are.
 */
export function OnSolana({ q, side }: { q: ExecQuote; side: "yes" | "no" }) {
  const S = side.toUpperCase();
  const buy = side === "yes" ? q.buyYes : q.buyNo;
  const sell = side === "yes" ? q.sellYes : q.sellNo;
  const jupiter = q.venue === "Jupiter Predict";
  return (
    <section className="mt-4 rounded-2xl border border-line p-5" aria-label="The same market on Solana">
      <p className="text-[12.5px] text-mute">The same market on Solana</p>
      <ul className="num mt-3 space-y-2 text-[14px]">
        <li className="flex justify-between gap-4"><span className="font-sans text-mute">{q.venue}: one {S} share to buy</span><span className="text-paper">{c1(buy)}</span></li>
        <li className="flex justify-between gap-4"><span className="font-sans text-mute">{q.venue}: one {S} share to sell</span><span className="text-paper">{c1(sell)}</span></li>
      </ul>
      <p className="mt-3 text-[13px] leading-relaxed text-mute">
        {q.venue} fills this same Polymarket market on Solana, with real USDC from your own wallet, and charges its own fee on each trade.
        {jupiter ? " Buying there isn't open from the US, South Korea or Australia." : ""}{" "}
        <a className="link text-paper" href={q.url} target="_blank" rel="noreferrer">Open it on {q.venue} ↗</a>
      </p>
      <p className="mt-1 text-[11.5px] text-dim">Read {new Date(q.at).toUTCString().slice(17, 22)} UTC. Not financial advice.</p>
    </section>
  );
}
