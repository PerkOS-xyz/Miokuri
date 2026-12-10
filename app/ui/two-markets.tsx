import { LiveNum } from "./live";
import type { TwoMarkets } from "@/lib/implied";

const pc = (x: number) => (x < 0.01 && x > 0 ? "<1%" : x > 0.99 && x < 1 ? ">99%" : `${Math.round(x * 100)}%`);
const usd = (x: number) => `$${x.toLocaleString("en-US", { maximumFractionDigits: x < 100 ? 2 : 0 })}`;
const KIND: Record<TwoMarkets["kind"], string> = { "touch-down": "dip to", "touch-up": "reach", above: "close above", below: "close below" };
/** Under this many points (as shown, rounded) the two markets "roughly agree". */
const AGREE = 5;

/**
 * "Two markets, one question": the prediction market's chance and the chance the perp market implies for the same
 * price question, side by side, for the side being looked at. Server-rendered, no state.
 */
export function TwoMarketsBlock({ t, side = "yes", crowdName = "Polymarket", then }: { t: TwoMarkets; side?: "yes" | "no"; crowdName?: string; then?: { crowd: number; perp: number } }) {
  const S = side.toUpperCase();
  const perp = side === "yes" ? t.perpYes : 1 - t.perpYes;
  const crowd = t.crowdYes == null ? null : side === "yes" ? t.crowdYes : 1 - t.crowdYes;
  // The sentence uses the same rounded numbers the bars show, so the two always add up.
  const gap = crowd == null ? null : Math.round(crowd * 100) - Math.round(perp * 100);
  const bar = (p: number, tone: string) => (
    <span className="relative block h-2 flex-1 overflow-hidden rounded-full bg-ink-3"><span className={`absolute inset-y-0 left-0 rounded-full transition-[width] duration-700 ease-out motion-reduce:transition-none ${tone}`} style={{ width: `${Math.max(1, Math.round(p * 100))}%` }} /></span>
  );
  return (
    <section className="spot mt-4 rounded-2xl border border-line p-5" aria-label="Two markets, one question"
      style={{ ["--glow" as string]: gap != null && Math.abs(gap) >= AGREE ? "var(--hold)" : "var(--accent)" }}>
      <p className="text-[12.5px] uppercase tracking-[0.14em] text-sol">Two markets, one question</p>
      <p className="mt-1 text-[14px] text-paper">Will {t.asset} {KIND[t.kind]} {usd(t.level)}? Chance of {S}:</p>
      <ul className="num mt-3 space-y-2.5 text-[13px]">
        {crowd != null && (
          <li className="flex items-center gap-3"><span className="w-[150px] shrink-0 font-sans text-mute">{crowdName} (the crowd)</span>{bar(crowd, "bg-src")}<span className="w-14 shrink-0 text-right text-paper">{crowd > 0.01 && crowd < 0.99 ? <LiveNum value={crowd} fmt="pct" /> : pc(crowd)}</span></li>
        )}
        <li className="flex items-center gap-3"><span className="w-[150px] shrink-0 font-sans text-mute">{t.venue} {t.asset} perp</span>{bar(perp, "rail-fill")}<span className="w-14 shrink-0 text-right text-paper">~{perp > 0.01 && perp < 0.99 ? <LiveNum value={perp} fmt="pct" /> : pc(perp)}</span></li>
      </ul>
      {gap != null && (
        <p className="mt-3 text-[14px] leading-relaxed text-paper">
          {gap === 0
            ? <>The two markets agree.</>
            : Math.abs(gap) < AGREE
              ? <>The two markets roughly agree: {Math.abs(gap)} point{Math.abs(gap) === 1 ? "" : "s"} apart.</>
              : <>The prediction market prices {S} <b>{Math.abs(gap)} points {gap > 0 ? "higher" : "lower"}</b> than the perp implies.</>}
        </p>
      )}
      {then && (
        <p className="num mt-2 text-[12.5px] text-mute">At decision time: crowd {(then.crowd * 100).toFixed(1)}% · perp {(then.perp * 100).toFixed(1)}%. Miokuri priced the trade at the lower of the two. The bars above are today&apos;s.</p>
      )}
      <p className="mt-2 text-[12px] leading-relaxed text-dim">
        The perp&apos;s side: {t.asset} at {usd(t.spot)} on {t.venue}, moving about {Math.round(t.vol * 100)}% a year over the last 30 days, {Math.round(t.days)} day{Math.round(t.days) === 1 ? "" : "s"} left.
        Turned into a chance with the textbook random-walk model. An estimate for comparison, not a prediction and not advice.
      </p>
    </section>
  );
}
