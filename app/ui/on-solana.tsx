"use client";

import { sideWord } from "@/lib/explain";
import type { ExecQuote } from "@/lib/ports";
import { useT } from "./i18n";

const c1 = (x: number) => `${(x * 100).toFixed(1)}¢`;

/**
 * The same market where it trades on Solana today, with real money and the person's own wallet. Read-only evidence:
 * Miokuri doesn't place this trade, and the venue's own rules (fees, who may buy) are shown as they are.
 */
export function OnSolana({ q, side }: { q: ExecQuote; side: "yes" | "no" }) {
  const t = useT(), S = sideWord(side, t);
  const buy = side === "yes" ? q.buyYes : q.buyNo;
  const sell = side === "yes" ? q.sellYes : q.sellNo;
  const jupiter = q.venue === "Jupiter Predict";
  return (
    <section className="mt-4 rounded-2xl border border-line p-5" aria-label={t("The same market on Solana")}>
      <p className="text-[12.5px] text-mute">{t("The same market on Solana")}</p>
      <ul className="num mt-3 space-y-2 text-[14px]">
        <li className="flex justify-between gap-4"><span className="font-sans text-mute">{t("{venue}: one {side} share to buy", { venue: q.venue, side: S })}</span><span className="text-paper">{c1(buy)}</span></li>
        <li className="flex justify-between gap-4"><span className="font-sans text-mute">{t("{venue}: one {side} share to sell", { venue: q.venue, side: S })}</span><span className="text-paper">{c1(sell)}</span></li>
      </ul>
      <p className="mt-3 text-[13px] leading-relaxed text-mute">
        {t("{venue} fills this same Polymarket market on Solana, with real USDC from your own wallet, and charges its own fee on each trade.", { venue: q.venue })}
        {jupiter ? ` ${t("Buying there isn't open from the US, South Korea or Australia.")}` : ""}{" "}
        <a className="link text-paper" href={q.url} target="_blank" rel="noreferrer">{t("Open it on {venue} ↗", { venue: q.venue })}</a>
      </p>
      <p className="mt-1 text-[11.5px] text-dim">{t("Read {time} UTC. Not financial advice.||the prices were read at this time", { time: new Date(q.at).toUTCString().slice(17, 22) })}</p>
    </section>
  );
}
