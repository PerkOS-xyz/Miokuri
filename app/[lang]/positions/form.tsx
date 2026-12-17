"use client";

import { useEffect, useState } from "react";
import { useT } from "@/app/ui/i18n";
import { LOCALE, msg, type T } from "@/lib/i18n";
import type { Flag } from "@/lib/positions/flags";
import type { PerpPosition, Position, PredictionPosition } from "@/lib/positions/types";
import { flagWord, usdWord } from "@/lib/rules/words";

type Item = Position & { notes: Flag[] };
interface Answer { wallet: string; at: string; positions: Item[]; sources: { id: string; name: string; ok: boolean }[]; rules: { read: boolean } }
const SERIOUS = new Set<Flag["code"]>(["liquidation", "status", "dispute", "rule", "claim"]);

/** Paste a wallet, see its open positions. Nothing is connected: an address is public. */
export function PositionsForm() {
  const t = useT();
  const [wallet, setWallet] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [out, setOut] = useState<Answer | null>(null);
  // A link can bring the wallet: /positions?wallet=…
  useEffect(() => {
    const w = new URLSearchParams(window.location.search).get("wallet");
    if (w) { const id = setTimeout(() => setWallet(w.slice(0, 60)), 0); return () => clearTimeout(id); }
  }, []);

  const run = async () => {
    setBusy(true); setErr(""); setOut(null);
    try {
      const r = await fetch(`/api/positions?wallet=${encodeURIComponent(wallet.trim())}&lang=${t.lang}`);
      if (r.status === 400) throw new Error(msg("That doesn't look like a Solana wallet address."));
      if (r.status === 402 || r.status === 429) throw new Error(msg("Too many checks from your connection. Wait a minute; if it still says this, today's free checks are used and start again at 00:00 UTC."));
      if (!r.ok) throw new Error(msg("The markets didn't answer. Try again in a minute."));
      setOut((await r.json()) as Answer);
    } catch (e) { setErr(e instanceof TypeError ? t("The markets didn't answer. Try again in a minute.") : t((e as Error).message)); }
    setBusy(false);
  };

  return (
    <>
      <form onSubmit={(e) => { e.preventDefault(); void run(); }} className="mt-6 rounded-2xl border border-line p-5">
        <label className="text-[13px] text-mute" htmlFor="pos-wallet">{t("Solana wallet address")}</label>
        <input id="pos-wallet" value={wallet} onChange={(e) => setWallet(e.target.value)} required autoComplete="off" spellCheck={false} placeholder="7xKX…"
          className="mt-1.5 w-full rounded-lg border border-line bg-transparent px-3 py-2.5 text-[14px] text-paper outline-none focus:border-paper/60" />
        <button disabled={busy || !wallet.trim()} className="mt-4 w-full rounded-xl bg-paper py-3 text-[15px] font-medium text-ink disabled:opacity-60">{busy ? t("Reading five markets…") : t("Check its open positions")}</button>
        <p className="mt-3 text-[12px] text-dim">{t("Reads Jupiter Perps, Jupiter's Beta markets, Phoenix, Pacifica and Jupiter Prediction.")}</p>
        {err && <p role="alert" className="mt-3 text-[13px] text-alert">{err}</p>}
      </form>
      {out && <><Result out={out} t={t} /><Alerts key={out.wallet} wallet={out.wallet} t={t} /></>}
    </>
  );
}

function Result({ out, t }: { out: Answer; t: T }) {
  const unread = out.sources.filter((s) => !s.ok).map((s) => s.name);
  const weight = (p: Item) => (p.notes.some((n) => SERIOUS.has(n.code)) ? 0 : p.notes.length ? 1 : 2);
  const list = [...out.positions].sort((a, b) => weight(a) - weight(b)), look = list.filter((p) => p.notes.length).length;
  return (
    <section className="mt-8" aria-live="polite">
      {unread.length > 0 && <p className="mb-4 rounded-xl border border-hold/50 px-4 py-3 text-[13px] text-hold">{t("These didn't answer, so a position there would not show: {names}.", { names: unread.join(", ") })}</p>}
      {list.length === 0
        ? <p className="rounded-2xl border border-line p-5 text-[14px] text-paper">{t("No open positions in the markets that answered.")}</p>
        : <>
            <h2 className="font-display text-[24px] text-paper">{t.n(list.length, "{n} position", "{n} positions")} · <span className={look ? "text-hold" : "text-go"}>{look ? t.n(look, "{n} with something to look at", "{n} with something to look at") : t("nothing to point out")}</span></h2>
            {!out.rules.read && <p className="mt-2 text-[13px] text-hold">{t("The record of rule changes didn't answer, so changes are not shown below.")}</p>}
            <ul className="mt-4 space-y-3">{list.map((p, i) => <Card key={i} p={p} t={t} />)}</ul>
          </>}
    </section>
  );
}

/** Asks for alerts about the wallet on screen: a link, good for a day, that opens the bot. Not shown while the alerts are off. */
function Alerts({ wallet, t }: { wallet: string; t: T }) {
  const [on, setOn] = useState(false), [busy, setBusy] = useState(false), [link, setLink] = useState(""), [err, setErr] = useState("");
  useEffect(() => { let live = true; fetch("/api/alerts").then((r) => r.json()).then((d) => { if (live) setOn(d?.telegram === true); }).catch(() => undefined); return () => { live = false; }; }, []);
  if (!on) return null;
  const ask = async () => {
    setBusy(true); setErr("");
    const r = await fetch("/api/alerts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet, lang: t.lang }) }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as { link?: string; error?: string } | null;
    if (r?.ok && j?.link?.startsWith("https://t.me/")) setLink(j.link); else setErr(j?.error ? t(j.error) : t("Alerts aren't available right now."));
    setBusy(false);
  };
  return (
    <section className="mt-4 rounded-2xl border border-line bg-ink-2/60 p-5">
      <p className="text-[15px] text-paper">{t("Know without coming back to look")}</p>
      <p className="mt-1.5 text-[13.5px] leading-relaxed text-mute">{t("Miokuri writes to you on Telegram when the price nears a liquidation, a market changes its rules, a result is disputed, a market is about to close or a payout is waiting. Free, one wallet per chat. Perps are read every 15 minutes and predictions every hour: a sudden move can be faster than the message.")}</p>
      {link ? <a href={link} target="_blank" rel="noreferrer" className="mt-4 inline-block rounded-xl bg-paper px-5 py-2.5 text-[14px] font-medium text-ink">{t("Open Telegram and press Start ↗")}</a>
        : <button type="button" onClick={() => void ask()} disabled={busy} className="mt-4 rounded-xl border border-line px-5 py-2.5 text-[14px] text-paper hover:border-paper/60 disabled:opacity-60">{busy ? t("One moment…") : t("Get alerts on Telegram")}</button>}
      <p className="mt-3 text-[12px] text-dim">{t("Only your chat and this wallet are kept. Send /stop to the bot and both are deleted.")}</p>
      {err && <p role="alert" className="mt-2 text-[13px] text-alert">{err}</p>}
    </section>
  );
}

const price = (n: number, t: T) => new Intl.NumberFormat(LOCALE[t.lang], { maximumSignificantDigits: n >= 1000 ? 7 : 5 }).format(n);
const signed = (n: number, t: T) => `${n > 0 ? "+" : ""}${usdWord(n, t)}`;
const tone = (n: number | null) => (n == null || Math.abs(n) < 0.005 ? "text-paper" : n > 0 ? "text-go" : "text-alert");

function Card({ p, t }: { p: Item; t: T }) {
  const serious = p.notes.some((n) => SERIOUS.has(n.code));
  return (
    <li className={`rounded-2xl border p-5 ${serious ? "border-hold/60" : "border-line"}`}>
      <p className="text-[12px] text-dim">{p.venueName}</p>
      {p.kind === "perp"
        ? <p className="mt-1 text-[17px] text-paper">{p.symbol} · {p.side === "long" ? t("Long||a position that gains when the price rises") : t("Short||a position that gains when the price falls")}</p>
        : <p className="mt-1 text-[17px] leading-snug text-paper">{p.event}{p.question && !/^(yes|no)$/i.test(p.question) ? ` · ${p.question}` : ""} · {p.side === "yes" ? t("YES") : t("NO")}</p>}
      {p.notes.length > 0 && <ul className="mt-3 space-y-1.5">{p.notes.map((n, i) => <li key={i} className={`text-[13.5px] leading-relaxed ${SERIOUS.has(n.code) ? "text-hold" : "text-mute"}`}>• {flagWord(n, t)}</li>)}</ul>}
      <dl className="num mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-[13.5px] sm:grid-cols-3">{p.kind === "perp" ? <Perp p={p} t={t} /> : <Prediction p={p} t={t} />}</dl>
      {p.kind === "perp" && !p.openFeeCounted && <p className="mt-3 text-[12px] text-dim">{p.netUsd == null ? t("{name} doesn't say here what was paid to open it or in funding, so the final result is not worked out.", { name: p.venueName }) : t("Without the fee paid to open it: {name} doesn't publish it here.", { name: p.venueName })}</p>}
      <a href={p.url} target="_blank" rel="noreferrer" className="mt-4 inline-block text-[13px] text-mute hover:text-paper">{t("Open {name} ↗", { name: p.venueName })}</a>
    </li>
  );
}
const Row = ({ k, v, c = "text-paper" }: { k: string; v: string; c?: string }) => <div><dt className="text-[12px] text-dim">{k}</dt><dd className={c}>{v}</dd></div>;

function Perp({ p, t }: { p: PerpPosition; t: T }) {
  const none = t("not published");
  return (
    <>
      <Row k={t("Size")} v={usdWord(p.sizeUsd, t)} />
      <Row k={t("Entry → price now")} v={`${price(p.entry, t)} → ${price(p.mark, t)}`} />
      <Row k={t("Closed by force at")} v={p.liquidation == null ? t("no price today||the account holds enough that no price would close it") : `${price(p.liquidation, t)} (${t("{pct}% away", { pct: Math.round((p.toLiquidation ?? 0) * 1000) / 10 })})`} />
      <Row k={t("Result from the price")} v={signed(p.priceUsd, t)} c={tone(p.priceUsd)} />
      <Row k={p.openFeeCounted ? t("Fees so far") : t("Funding so far")} v={p.paidUsd == null ? none : signed(-p.paidUsd, t)} />
      <Row k={t("Fee to close now")} v={p.exitUsd == null ? none : usdWord(p.exitUsd, t)} />
      {p.netUsd != null && <Row k={t("Result if closed now")} v={signed(p.netUsd, t)} c={tone(p.netUsd)} />}
    </>
  );
}
function Prediction({ p, t }: { p: PredictionPosition; t: T }) {
  return (
    <>
      <Row k={t("Paid")} v={usdWord(p.costUsd, t)} />
      {p.claimUsd > 0 ? <Row k={t("To collect")} v={usdWord(p.claimUsd, t)} c="text-go" /> : <Row k={t("If you sold now")} v={p.sellUsd == null ? (p.open ? t("no buyers now") : t("closed||market state")) : usdWord(p.sellUsd, t)} />}
      {p.netUsd != null && <Row k={t("Result")} v={signed(p.netUsd, t)} c={tone(p.netUsd)} />}
    </>
  );
}
