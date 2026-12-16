"use client";

import { LiveNum } from "./live";
import { NET } from "@/lib/network";

import { useState } from "react";
import { sideWord } from "@/lib/explain";
import { msg } from "@/lib/i18n";
import { Verify } from "./extras";
import { useHref, useT } from "./i18n";
import { type Any, Counter, ago } from "./kit";
import { Rich } from "./rich";

const usd = (x: number) => `${x < 0 ? "−" : ""}$${Math.abs(x).toFixed(2)}`;
const cents = (x: number) => `${Math.round(x * 100)}¢`;
const shortQ = (q: string) => q.replace(/^Will (the )?/, "").replace(/ by December 31, 2026\?$| in 2026\?$| of 2026\?$| 2026\?$/, "").replace(/\?$/, "");
const KIND: Record<string, { word: string; tone: string }> = {
  bought: { word: msg("Bought||what the desk did with a signal"), tone: "text-go" },
  practice: { word: msg("Practice||what the desk did: a practice copy"), tone: "text-hold" },
  "let-go": { word: msg("Let go||what the desk did with a signal"), tone: "text-paper" },
};

/** Marks inside a sentence: a figure, and a bright word. */
const num = (c: string) => <span className="num">{c}</span>;
const bright = (c: string) => <span className="text-paper">{c}</span>;

/**
 * The public track record: every buy (valued at what selling it would pay now) and every distinct no (judged by how the
 * crowd moved after it). The bad news is shown with the same weight as the good. Each row links its receipt on Solana
 * and can be re-hashed in the visitor's browser, so nothing here has to be taken on trust.
 */
export function TrackRecord({ s }: { s: Any }) {
  const t = useT(), h = useHref();
  const rec = s.record;
  const [all, setAll] = useState(false);
  if (!rec) return null;
  const sourceName: string = s.source?.name ?? "Polymarket";
  const nameOf = (pda: string) => { const m = s.markets.find((x: Any) => x.pda === pda); return m ? shortQ(m.name) : t("A market it no longer watches"); };
  const b = rec.bought, n = rec.letGo;
  const rows: Any[] = all ? rec.rows : rec.rows.slice(0, 6);

  return (
    <section className="mt-14" aria-label={t("Track record")} id="track-record">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-[28px]">{t("The record, in public")}</h2>
        <span className="text-[12.5px] text-dim">{t("every buy valued at what selling it would pay right now, fees included")}</span>
      </div>
      <DeskFull caps={s.caps} now={s.servedAt} />

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        {/* Buys */}
        <div className="spot rounded-2xl border border-line p-5" style={{ ["--glow" as string]: b.priced > 0 && b.pnl < 0 ? "var(--down)" : "var(--go)" }}>
          <p className="text-[12.5px] text-mute">{t("When it said yes")}</p>
          <p className="mt-2 text-[15px] leading-relaxed text-paper">
            <Rich text={t.n(b.n, "Bought <v>{n}</v> time with <v>{usd}</v>, fees included.", "Bought <v>{n}</v> times with <v>{usd}</v>, fees included.", { usd: usd(b.usdc) })} tags={{ v: num }} />
          </p>
          {b.priced > 0 ? (
            <>
              <p className="num mt-3 text-[30px] leading-none"><LiveNum value={b.pnl} fmt="signed-usd" className={b.pnl >= 0 ? "text-go" : "text-alert"} /></p>
              <p className="mt-2 text-[12.5px] leading-relaxed text-mute">
                {b.priced === b.positions
                  ? t("What selling every position back into the pool would pay right now: {usd}, fees included. Unrealised: no market has resolved yet.", { usd: usd(b.exit) })
                  : t("What selling {n} of {total} positions back into the pool would pay right now: {usd}, fees included. Unrealised: no market has resolved yet.", { n: b.priced, total: b.positions, usd: usd(b.exit) })}
                {b.topShare != null && b.topShare >= 0.5 ? ` ${t("One position is {pct}% of that result, so it says little yet.", { pct: Math.round(b.topShare * 100) })}` : null}
              </p>
              <p className="mt-1.5 text-[12px] leading-relaxed text-dim">{t("For reference only: at {source}'s price the same shares would be {usd}. The desk buys because the pool is cheaper than {source}, so that number counts the discount as a win.", { source: sourceName, usd: usd(b.reference) })}</p>
            </>
          ) : <p className="mt-3 text-[13px] text-mute">{t("No buy can be priced right now.")}</p>}
        </div>

        {/* Noes */}
        <div className="spot rounded-2xl border border-line p-5" style={{ ["--glow" as string]: "var(--hold)" }}>
          <p className="text-[12.5px] text-mute">{t("When it said no")}</p>
          <p className="mt-2 text-[15px] leading-relaxed text-paper">
            <Rich tags={{ v: num, m: (c) => <span className="text-mute">{c}</span> }} text={n.n > n.cases
              ? t.n(n.cases, "In its latest 150 decisions, let <v>{n}</v> distinct trade go<m> (re-checked {times} times: the desk looks again every turn)</m>.", "In its latest 150 decisions, let <v>{n}</v> distinct trades go<m> (re-checked {times} times: the desk looks again every turn)</m>.", { times: n.n })
              : t.n(n.cases, "In its latest 150 decisions, let <v>{n}</v> distinct trade go.", "In its latest 150 decisions, let <v>{n}</v> distinct trades go.")} />
          </p>
          {n.judged > 0 ? (
            <>
              <div className="mt-3 flex items-end gap-5">
                <div><p className="num text-[30px] leading-none text-go"><Counter value={n.away} /></p><p className="mt-1.5 text-[11.5px] text-dim">{t("crowd moved away")}</p></div>
                <div><p className="num text-[30px] leading-none text-hold"><Counter value={n.toward} /></p><p className="mt-1.5 text-[11.5px] text-dim">{t("crowd moved toward it")}</p></div>
                <div><p className="num text-[30px] leading-none text-mute"><Counter value={n.flat} /></p><p className="mt-1.5 text-[11.5px] text-dim">{t("no real move")}</p></div>
              </div>
              <p className="mt-3 text-[12.5px] leading-relaxed text-mute">
                {t("How {source}'s price for that side moved after the no. Moving away means the no looks right so far; moving toward it means it looks wrong so far. Markets haven't resolved, so neither is final.", { source: sourceName })}
              </p>
            </>
          ) : <p className="mt-3 text-[13px] text-mute">{t("Noes are judged after ten minutes, once the price has had time to move.")}</p>}
        </div>

        {/* Verify */}
        <div className="spot rounded-2xl border border-line p-5" style={{ ["--glow" as string]: "var(--alert)" }}>
          <p className="text-[12.5px] text-mute">{t("Don't trust us, check")}</p>
          <p className="mt-2 text-[14px] leading-relaxed text-paper">{t("Every decision is a receipt. Its fingerprint (a SHA-256 hash) is written on Solana the moment it's made, so it can't be edited later.")}</p>
          <ol className="mt-3 space-y-1.5 text-[12.5px] leading-relaxed text-mute">
            <li><Rich text={t("1. Pick any row below and press <b>Verify</b>: your browser recomputes the hash.")} tags={{ b: bright }} /></li>
            <li><Rich text={t("2. Open <b>On Solana</b> and compare it with the one in the transaction.")} tags={{ b: bright }} /></li>
            <li><Rich text={t("3. Or download the receipt and run <x/> on it yourself.||a command goes there")} tags={{ x: () => <code className="num text-paper">shasum -a 256</code> }} /></li>
          </ol>
        </div>
      </div>

      {rows.length > 0 && (
        <div className="mt-5 overflow-hidden rounded-2xl border border-line">
          <ul className="divide-y divide-line">
            {rows.map((r) => {
              const good = r.perShare == null ? null : r.kind === "let-go" ? r.perShare <= 0 : r.perShare >= 0;
              return (
                <li key={r.id} className="grid gap-x-4 gap-y-1.5 px-4 py-3 text-[13px] sm:grid-cols-[92px_1fr_auto] sm:items-center">
                  <span className={`text-[12px] font-medium uppercase tracking-wider ${KIND[r.kind]?.tone}`}>{KIND[r.kind] && t(KIND[r.kind].word)}</span>
                  <div className="min-w-0">
                    <p className="truncate text-paper/90">{nameOf(r.marketPda)} · <span className="uppercase">{sideWord(r.side, t)}</span></p>
                    <p className="num mt-0.5 text-[12px] text-mute">
                      {r.kind === "let-go"
                        ? r.now == null ? t("crowd {then} then · now no price", { then: cents(r.then) }) : t("crowd {then} then · now {now}", { then: cents(r.then), now: cents(r.now) })
                        : r.now == null ? t("paid {then} a share · sells for no price", { then: cents(r.then) }) : t("paid {then} a share · sells for {now}", { then: cents(r.then), now: cents(r.now) })}
                      {r.perShare != null && <> · <span className={good ? "text-go" : "text-hold"}>{Math.abs(r.perShare) < 0.005 ? t("no real move") : r.kind !== "let-go" ? `${r.perShare > 0 ? "+" : "−"}${cents(Math.abs(r.perShare))}`
                        : r.perShare > 0 ? t("moved toward {cents}||how far the crowd's price moved toward that side after the no", { cents: cents(Math.abs(r.perShare)) }) : t("moved away {cents}||how far the crowd's price moved away from that side after the no", { cents: cents(Math.abs(r.perShare)) })}</span></>}
                      {" · "}{ago(r.ts, t)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]">
                    <Verify id={r.id} root={r.root} anchorUrl={r.anchorUrl} />
                    {r.anchorUrl && <a className="link text-mute" href={r.anchorUrl} target="_blank" rel="noreferrer">{t("On Solana ↗")}</a>}
                    <a className="link text-mute" href={`/api/receipt/${r.id}?raw=1`} download title={t("The exact bytes that were hashed")}>{t("Download")}</a>
                    <a className="link text-paper" href={h(`/r/${r.id}`)} target="_blank" rel="noreferrer" title={t("A page for this decision, with a card for X")}>{t("Share ↗")}</a>
                  </div>
                </li>
              );
            })}
          </ul>
          {rec.rows.length > 6 && (
            <button onClick={() => setAll(!all)} className="w-full border-t border-line py-2.5 text-[12.5px] text-mute hover:text-paper">
              {all ? t("Show fewer") : t("Show the last {n}", { n: rec.rows.length })}
            </button>
          )}
        </div>
      )}
      <Earns e={s.economics} />
      <p className="mt-3 text-[12px] leading-relaxed text-dim">
        {NET.isMainnet ? t("Real USDC on Solana mainnet.") : t("Test money on Solana devnet.")} {t("The markets haven't resolved yet, so every number here moves with the price. Buys are valued at what selling them back into the pool would pay; a no is judged by how the crowd's price moved after it. Past results don't predict future ones.")}
      </p>
    </section>
  );
}

/** One calm line instead of a wall of identical noes: the daily cap is reached, when it frees up, and how many repeats were only counted. */
/** `now` is when the desk's state was served, so the countdown belongs to the same reading as the caps. */
export function DeskFull({ caps, now }: { caps: Any; now?: number | null }) {
  const t = useT();
  if (!caps || (!caps.full && !caps.repeats)) return null;
  const hrs = caps.resetsAt && now ? Math.max(0, (caps.resetsAt - now) / 3_600_000) : null;
  const cap = caps.dailyCap;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-hold/40 bg-hold/5 px-4 py-2.5 text-[12.5px]" role="status">
      {caps.full
        ? <span className="text-paper">{hrs == null ? t("Desk full for today: it spent its ${cap} daily limit.", { cap })
          : hrs < 1 ? t("Desk full for today: it spent its ${cap} daily limit · room again in under an hour.", { cap })
          : t("Desk full for today: it spent its ${cap} daily limit · room again in about {hours} h.", { cap, hours: Math.round(hrs) })}</span>
        : <span className="text-paper">{t("Some markets are at their limit.")}</span>}
      {caps.repeats > 0 && <span className="text-mute">{t.n(caps.repeats, "{n} repeat of the same capped answer was counted, not written again.", "{n} repeats of the same capped answer were counted, not written again.")}</span>}
    </div>
  );
}

/**
 * How Miokuri earns, said plainly and with its own numbers: a small fee on copies only, taken in the same transaction,
 * what one decision costs in AI, and how many of its yes decisions would still be a yes for a copier at each fee level.
 */
function Earns({ e }: { e: Any }) {
  const t = useT();
  if (!e) return null;
  const pct = (bps: number) => `${Number((bps / 100).toFixed(2))}%`;
  const s = e.sensitivity;
  return (
    <div className="mt-5 rounded-2xl border border-line p-5" aria-label={t("How Miokuri earns")}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[16px] text-paper">{t("How Miokuri earns")}</p>
        <a className="link text-[12px] text-mute" href={e.feeAccountUrl} target="_blank" rel="noreferrer">{t("Fee account on Solana ↗")}</a>
      </div>
      <div className="mt-3 grid gap-5 text-[13px] leading-relaxed text-mute lg:grid-cols-3">
        <p>
          <Rich text={t("<b>{pct} of each trade you copy</b>, taken from your own wallet in the same transaction as the buy.", { pct: pct(e.feeBps) })} tags={{ b: bright }} />{" "}
          {e.liquidityFund?.poolShare > 0
            ? <Rich text={t("{rest}% goes to Miokuri's fee account and <b>{share}% goes back into the market's pool</b>, so the markets you trade get deeper as they're used.", { rest: 100 - e.liquidityFund.poolShare, share: e.liquidityFund.poolShare })} tags={{ b: bright }} />
            : t("It goes only to Miokuri's fee account.")}
          {" "}{t("Miokuri charges nothing on your own moves (the pool's own fee still applies), and never holds your money.")}
          <span className="num mt-2 block text-dim">{e.feeCopies > 0
            ? NET.isMainnet ? t.n(e.feeCopies, "So far: {usd} from {n} copied trade", "So far: {usd} from {n} copied trades", { usd: usd(e.feesCollected) }) : t.n(e.feeCopies, "So far: {usd} from {n} copied trade (test money)", "So far: {usd} from {n} copied trades (test money)", { usd: usd(e.feesCollected) })
            : NET.isMainnet ? t("No copies yet: the first one starts this record.") : t("No copies yet on this devnet desk: the first one starts this record.")}</span>
          {e.liquidityFund?.poolShare > 0 && (e.liquidityFund.received > 0 || e.liquidityFund.deposited > 0) && (
            <span className="num mt-1 block text-dim">
              {e.liquidityFund.owed > 0 ? t("Back into the pools: {usd} deposited, {owed} waiting for the next deposit", { usd: usd(e.liquidityFund.deposited), owed: usd(e.liquidityFund.owed) }) : t("Back into the pools: {usd} deposited", { usd: usd(e.liquidityFund.deposited) })}
              {e.liquidityFund.deposits?.[0]?.url && <> · <a className="link" href={e.liquidityFund.deposits[0].url} target="_blank" rel="noreferrer">{t("latest deposit ↗")}</a></>}
            </span>
          )}
        </p>
        <p>
          <Rich text={t("<b>The fee is a cost like any other.</b> A copy only goes through when what's left under the fair price, at the price you pay with the fee, still clears the bar Miokuri asked of itself.")} tags={{ b: bright }} />
          <span className="num mt-2 block text-dim">{t("AI cost per decision: ${usd}, decided once for everyone", { usd: e.aiPerDecision.toFixed(4) })}</span>
        </p>
        {s?.yes > 0 && (
          <div>
            {(() => { const at = s.levels.find((l: Any) => l.bps === e.feeBps); return at ? <p className="mb-2 text-[14px] text-paper"><Rich text={t("At today's {pct} fee, <v>{n} of Miokuri's {total} recent buys</v> would still be worth it for someone copying them.", { pct: pct(e.feeBps), n: at.stillYes, total: s.yes })} tags={{ v: (c) => <span className={at.stillYes / s.yes < 0.5 ? "text-hold" : "text-go"}>{c}</span> }} /></p> : null; })()}
            <p className="text-paper">{t("Of its {n} recent yes decisions, still a yes for you with a fee of||a row of fees follows, each with its count", { n: s.yes })}</p>
            <ul className="num mt-2 grid grid-cols-5 gap-1.5 text-center">
              {s.levels.map((l: Any) => (
                <li key={l.bps} className={`rounded-lg border px-1 py-1.5 ${l.bps === e.feeBps ? "border-paper/60 text-paper" : "border-line"}`}>
                  <span className="block text-[15px]">{l.stillYes}</span>
                  <span className="block text-[10.5px] text-dim">{pct(l.bps)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
