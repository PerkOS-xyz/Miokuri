"use client";

import { LiveNum } from "./live";
import { sideWord } from "@/lib/explain";
import { msg } from "@/lib/i18n";
import type { TwoMarkets } from "@/lib/implied";
import { useT } from "./i18n";
import { Rich } from "./rich";

const pc = (x: number) => (x < 0.01 && x > 0 ? "<1%" : x > 0.99 && x < 1 ? ">99%" : `${Math.round(x * 100)}%`);
const usd = (x: number) => `$${x.toLocaleString("en-US", { maximumFractionDigits: x < 100 ? 2 : 0 })}`;
const ASK: Record<TwoMarkets["kind"], string> = {
  "touch-down": msg("Will {asset} dip to {price}? Chance of {side}:"),
  "touch-up": msg("Will {asset} reach {price}? Chance of {side}:"),
  above: msg("Will {asset} close above {price}? Chance of {side}:"),
  below: msg("Will {asset} close below {price}? Chance of {side}:"),
};
/** Under this many points (as shown, rounded) the two markets "roughly agree". */
const AGREE = 5;

/**
 * "Two markets, one question": the prediction market's chance and the chance the perp market implies for the same
 * price question, side by side, for the side being looked at. No state.
 */
export function TwoMarketsBlock({ data, side = "yes", crowdName = "Polymarket", then }: { data: TwoMarkets; side?: "yes" | "no"; crowdName?: string; then?: { crowd: number; perp: number } }) {
  const t = useT();
  const S = sideWord(side, t);
  const perp = side === "yes" ? data.perpYes : 1 - data.perpYes;
  const crowd = data.crowdYes == null ? null : side === "yes" ? data.crowdYes : 1 - data.crowdYes;
  // The sentence uses the same rounded numbers the bars show, so the two always add up.
  const gap = crowd == null ? null : Math.round(crowd * 100) - Math.round(perp * 100);
  const bar = (p: number, tone: string) => (
    <span className="relative block h-2 flex-1 overflow-hidden rounded-full bg-ink-3"><span className={`absolute inset-y-0 left-0 rounded-full transition-[width] duration-700 ease-out motion-reduce:transition-none ${tone}`} style={{ width: `${Math.max(1, Math.round(p * 100))}%` }} /></span>
  );
  return (
    <section className="spot mt-4 rounded-2xl border border-line p-5" aria-label={t("Two markets, one question")}
      style={{ ["--glow" as string]: gap != null && Math.abs(gap) >= AGREE ? "var(--hold)" : "var(--accent)" }}>
      <p className="text-[12.5px] uppercase tracking-[0.14em] text-sol">{t("Two markets, one question")}</p>
      <p className="mt-1 text-[14px] text-paper">{t(ASK[data.kind], { asset: data.asset, price: usd(data.level), side: S })}</p>
      <ul className="num mt-3 space-y-2.5 text-[13px]">
        {crowd != null && (
          <li className="flex items-center gap-3"><span className="w-[150px] shrink-0 font-sans text-mute">{t("{who} (the crowd)", { who: crowdName })}</span>{bar(crowd, "bg-src")}<span className="w-14 shrink-0 text-right text-paper">{crowd > 0.01 && crowd < 0.99 ? <LiveNum value={crowd} fmt="pct" /> : pc(crowd)}</span></li>
        )}
        <li className="flex items-center gap-3"><span className="w-[150px] shrink-0 font-sans text-mute">{t("{venue} {asset} perp", { venue: data.venue, asset: data.asset })}</span>{bar(perp, "rail-fill")}<span className="w-14 shrink-0 text-right text-paper">~{perp > 0.01 && perp < 0.99 ? <LiveNum value={perp} fmt="pct" /> : pc(perp)}</span></li>
      </ul>
      {gap != null && (
        <p className="mt-3 text-[14px] leading-relaxed text-paper">
          {gap === 0
            ? t("The two markets agree.")
            : Math.abs(gap) < AGREE
              ? t.n(Math.abs(gap), "The two markets roughly agree: {n} point apart.", "The two markets roughly agree: {n} points apart.")
              : <Rich tags={{ b: (c) => <b>{c}</b> }} text={t(gap > 0
                ? "The prediction market prices {side} <b>{n} points higher</b> than the perp implies."
                : "The prediction market prices {side} <b>{n} points lower</b> than the perp implies.", { side: S, n: Math.abs(gap) })} />}
        </p>
      )}
      {then && (
        <p className="num mt-2 text-[12.5px] text-mute">{t("At decision time: crowd {crowd}% · perp {perp}%. Miokuri priced the trade at the lower of the two. The bars above are today's.", { crowd: (then.crowd * 100).toFixed(1), perp: (then.perp * 100).toFixed(1) })}</p>
      )}
      <p className="mt-2 text-[12px] leading-relaxed text-dim">
        {t.n(Math.round(data.days),
          "The perp's side: {asset} at {price} on {venue}, moving about {vol}% a year over the last 30 days, {n} day left.",
          "The perp's side: {asset} at {price} on {venue}, moving about {vol}% a year over the last 30 days, {n} days left.",
          { asset: data.asset, price: usd(data.spot), venue: data.venue, vol: Math.round(data.vol * 100) })}{" "}
        {t("Turned into a chance with the textbook random-walk model. An estimate for comparison, not a prediction and not advice.")}
      </p>
    </section>
  );
}
