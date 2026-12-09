"use client";

import { track } from "./ui/track";
import { NET } from "@/lib/network";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import type { MarketAccount } from "@pm-amm/sdk";
import { copyWithFeeIxs } from "@/lib/copy-fee";
import { txErrorText } from "@/lib/tx-error";
import { feeConfig, feeParts, splitFee } from "@/lib/fees";
import { CHAIN, createBurnerClient, getBalances } from "@/lib/burner/burner";
import { fetchMarkets, marketState, minOutput, quoteSwap } from "@/lib/solana/pm-amm-helpers";
import { memberMessage, type MemberPayload } from "@/lib/member";
import type { AutopilotRules, MemberStrategy } from "@/lib/types";
import type { PageWallet } from "./wallet-root";
import { usePoll } from "./ui/use-poll";

interface Mk { pda: string; name: string; pSource: number | null }
export interface Src { id: string; label: string; type: string; url?: string; signals?: number }
/** A decision the visitor wants to copy: same market, same side, no worse a price than the agent allowed itself. */
export interface CopyRequest { receiptId: string; marketPda: string; side: "yes" | "no"; maxAvgPrice: number; headline: string }
export interface AutopilotView {
  available: boolean; provider: string; account: string | null; exists: boolean; granted: boolean; balance: number;
  /** Which derivable address is the visitor's (0 unless someone squatted the first), how many were squatted, and the autopilot's public key. */
  slot?: number; taken?: number; agentKey?: string | null;
  rules: AutopilotRules | null; spent: { day: number; total: number };
  log: { ts: number; kind: "bought" | "skipped" | "failed"; text: string; receiptId?: string; tx?: string }[];
}
export type StrategyCard = ReturnType<typeof import("@/lib/social-view").strategyCard>;
export interface Me {
  /** When the page last read these numbers (set by the page, not the server). */
  fetchedAt?: number;
  /** True when this browser is signed in as this wallet: only then are the private fields (settings, autopilot log, practice, follows) filled in. */
  session?: boolean;
  member: { favorites: string[]; strategy: MemberStrategy | null; autopilot?: AutopilotRules | null; practice?: { template: string; stakeUsdc: number; since: number } | null; updatedAt: number };
  autopilot?: AutopilotView;
  positions: { pda: string; name: string; yes: number; no: number; pAmm: number | null; pSource: number | null; spentHere: number; valueAtAmm: number | null; valueAtSource: number | null }[];
  copies: { tx: string; ts: number; side: string; usdc: number; receiptId: string; headline: string; agentAvg: number | null; maxAvg: number | null; marketPda: string }[];
  matches: { id: string; ts: number; headline: string; sourceId: string; marketPda: string; side: "yes" | "no"; maxAvgPrice: number; edgeNet: number; favorite: boolean; priceNow: number | null; open: boolean }[];
  geo?: { country: string | null; blocked: boolean; enforced: boolean };
  pro?: { usdPerMonth: number; joined: boolean; count: number };
  practice?: { template: string; name: string; rule: string; since: number; stakeUsdc: number; result: import("@/lib/practice").PracticeResult } | null;
  social?: { profile: import("@/lib/social").Profile | null; strategies: StrategyCard[]; following: (StrategyCard & { paidUntil: number | null; active: boolean })[] };
}
interface Props {
  view: "panel" | "mydesk";
  wallet: PageWallet | null;
  me: Me | null;
  reloadMe: () => void;
  markets: Mk[];
  sources: Src[];
  copy: CopyRequest | null;
  onCopyDone: () => void;
  onTrade: () => void;
  /** Connect, then stay here (copy flow) or go to My desk. */
  connect: (then: "stay" | "me") => void;
  goMe: () => void;
}

export const DEFAULT_STAKE = 5;
export const DEFAULT_STRATEGY: MemberStrategy = { stakeUsdc: 5, minEdgeBps: 150, onlyFavorites: false };
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
/** Signing time for a save (called from an event handler, never during render). */
const nowMs = () => Date.now();
const solTx = (sig: string) => `https://solscan.io/tx/${sig}${NET.explorerSuffix}`;
/** Miokuri's fee on copies, the same numbers the server checks. */
export const FEE = feeConfig();
export const ready = (w: PageWallet | null): w is PageWallet & { publicKey: PublicKey } => !!w && !!w.publicKey && !!w.client && (w.status === "ready" || w.status === "error");

export default function VisitorViews(props: Props) {
  return props.view === "mydesk" ? <MyDesk {...props} /> : <TradeMirrors {...props} />;
}

/** Reading the mirrors, buying, copying and topping up: shared by both views. */
export function useTrader(wallet: PageWallet | null, markets: Mk[], onTrade: () => void) {
  const client = wallet?.client ?? null, publicKey = wallet?.publicKey ?? null, balances = wallet?.balances ?? null;
  const [accts, setAccts] = useState<Record<string, MarketAccount>>({});
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ text: string; url?: string; copied?: boolean } | null>(null);
  const [gasAsked, setGasAsked] = useState(false);
  const pdas = markets.map((m) => m.pda).join(",");
  // Quotes are readable before connecting: a throwaway, never-funded key that only reads the markets.
  const reader = useMemo(() => client ?? createBurnerClient(new Connection(CHAIN.rpc, "confirmed"), Keypair.generate()), [client]);

  const read = useCallback(async () => {
    if (!pdas) return;
    try {
      const list = pdas.split(",");
      const rows = await fetchMarkets(reader, list.map((p) => new PublicKey(p)));
      const next: Record<string, MarketAccount> = {};
      rows.forEach((r, i) => { if (r) next[list[i]] = r; });
      setAccts(next);
    } catch { /* RPC rate limit: next tick */ }
  }, [reader, pdas]);
  usePoll(read, 20_000);

  // The public faucet gives little or no SOL: the desk tops the wallet up to enough for fees and the Autopilot's setup.
  useEffect(() => {
    if (!publicKey || !balances || gasAsked || balances.sol >= 0.02) return;
    const t = setTimeout(async () => {
      setGasAsked(true);
      await fetch("/api/gas", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: publicKey.toBase58() }) }).catch(() => undefined);
      wallet?.refresh();
    }, 0);
    return () => clearTimeout(t);
  }, [publicKey, balances, gasAsked, wallet]);

  const buy = async (pda: string, side: "yes" | "no", stake: number, copyOf?: CopyRequest) => {
    if (busy || !client || !publicKey || !wallet) return false;
    setBusy(copyOf ? "copy:" + copyOf.receiptId : pda + side); setMsg(null);
    let ok = false;
    try {
      const [fresh] = await fetchMarkets(client, [new PublicKey(pda)]);
      const now = fresh ?? accts[pda];
      if (!now) throw new Error("market not loaded yet");
      const dir = side === "yes" ? "usdcToYes" : "usdcToNo";
      // A copy pays Miokuri's fee out of the amount, in the same transaction; the visitor's own moves are free.
      const fee = copyOf ? splitFee(stake, FEE.bps) : { fee: 0, trade: stake };
      const q = quoteSwap(now, dir, fee.trade * 1e6);
      // A copy keeps the agent's own price limit, all-in: never more per share, fee included, than the agent allowed itself.
      let minOut = minOutput(q, 150);
      if (copyOf) {
        const avg = stake / (q.out / 1e6);
        if (avg > copyOf.maxAvgPrice) throw new Error(`the price is ${(avg * 100).toFixed(1)}c a share${fee.fee > 0 ? " with the fee" : ""} now, past the agent's limit of ${(copyOf.maxAvgPrice * 100).toFixed(1)}c: nothing was sent`);
        minOut = Math.max(minOut, Math.ceil((stake / copyOf.maxAvgPrice) * 1e6));
      }
      let tx: string;
      if (fee.fee > 0) {
        // Part of the fee goes to the liquidity fund, which the desk puts back into this market's pool.
        const parts = feeParts(fee.fee, FEE.poolShare);
        tx = await wallet.sendInstructions(await copyWithFeeIxs({ client, signer: publicKey, market: new PublicKey(pda), acct: now, direction: dir,
          tradeRaw: Math.round(fee.trade * 1e6), minOutput: minOut, feeRaw: Math.round(parts.treasury * 1e6), feeWallet: new PublicKey(FEE.wallet),
          ...(parts.pool > 0 && FEE.poolWallet ? { poolRaw: Math.round(parts.pool * 1e6), poolWallet: new PublicKey(FEE.poolWallet) } : {}) }));
      } else {
        tx = await client.send.swap(new PublicKey(pda), dir, Math.round(stake * 1e6), minOut);
      }
      const done = `${copyOf ? `Copied ${copyOf.receiptId}: bought` : "Bought"} ${(q.out / 1e6).toFixed(2)} ${side.toUpperCase()} for ${stake} ${NET.unit}${fee.fee > 0 ? ` (Miokuri fee ${fee.fee.toFixed(3)} included)` : ""}.`;
      setMsg({ text: done, url: solTx(tx), copied: !!copyOf });
      // The trade is on-chain either way; say so if the desk could not add it to its record (it checks the chain first).
      const rec = await fetch("/api/visit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: publicKey.toBase58(), tx, side, usdc: stake, marketPda: pda, copyOf: copyOf?.receiptId }) })
        .then(async (r) => ({ ok: r.ok, error: ((await r.json().catch(() => ({}))) as { error?: string }).error }))
        .catch(() => ({ ok: false, error: "the desk could not be reached" }));
      if (!rec.ok || rec.error) setMsg({ text: `${done} It's on Solana, but not on the desk's record yet: ${rec.error ?? "try refreshing"}.`, url: solTx(tx), copied: !!copyOf });
      await Promise.all([wallet.refresh(), read()]);
      onTrade();
      ok = true;
    } catch (e) { setMsg({ text: `${copyOf ? "Copy" : "Trade"} not sent: ${txErrorText(e).slice(0, 180)}` }); }
    setBusy("");
    return ok;
  };

  /** The faucet first; when it is out (it has a shared daily cap), the desk sends test funds once per wallet. */
  const getFunds = async () => {
    if (!publicKey || !wallet) return;
    if (!NET.testMoney) { setMsg({ text: "On mainnet you trade your own money: send USDC and a little SOL (for fees) to this wallet, then refresh." }); return; }
    setBusy("funds"); setMsg(null);
    try {
      await wallet.fund().catch(() => undefined);
      const b = await getBalances(new Connection(CHAIN.rpc, "confirmed"), publicKey);
      if (b.usdc < DEFAULT_STAKE) {
        const res = await fetch("/api/stake", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: publicKey.toBase58() }) });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(j.error ?? `desk ${res.status}`);
        setMsg({ text: `The faucet was out, so the desk sent you ${j.amount} test ${NET.unit}.`, url: solTx(j.tx) });
      }
      await wallet.refresh();
    } catch (e) { setMsg({ text: `${NET.testMoney ? "No test funds right now" : "Couldn't check"}: ${(e as Error).message.slice(0, 140)}` }); }
    setBusy("");
  };
  const low = (stake: number) => (balances?.usdc ?? 0) < stake || (balances?.sol ?? 0) < 0.003;
  return { accts, busy, msg, buy, getFunds, low };
}
type Trader = ReturnType<typeof useTrader>;

function Msg({ t, goMe }: { t: Trader; goMe?: () => void }) {
  if (!t.msg) return null;
  return (
    <p className="mt-3 text-xs text-mute">
      {t.msg.text} {t.msg.url && <a className="link" href={t.msg.url} target="_blank" rel="noreferrer">View on Solscan</a>}
      {t.msg.copied && goMe && <> · <button onClick={goMe} className="link text-go">See it in My desk →</button></>}
    </p>
  );
}

function ConnectBox({ wallet, then, connect, compact }: { wallet: PageWallet | null; then: "stay" | "me"; connect: Props["connect"]; compact?: boolean }) {
  const loading = !wallet || wallet.status === "loading" || wallet.status === "funding";
  return (
    <div>
      <button disabled={!wallet} onClick={() => connect(then)} className="w-full rounded-xl bg-paper px-4 py-2.5 text-sm font-medium text-ink hover:opacity-90 disabled:opacity-60">
        {!wallet ? "Loading…" : wallet.status === "funding" ? (NET.testMoney ? "Getting test funds…" : "Checking your balance…") : loading ? "Opening the wallet…" : wallet.canConnectOwn ? "Connect a Solana wallet" : NET.testMoney ? "Create a devnet wallet" : "Connect a Solana wallet"}
      </button>
      {!compact && <p className="mt-2 text-[12px] leading-relaxed text-mute">{wallet?.canConnectOwn ? "Phantom, Solflare, Backpack, or email. " : ""}{NET.isMainnet ? "Mainnet: real USDC from your own wallet, you sign every trade. " : "Devnet only: test funds, never "}{NET.isMainnet ? "" : `real ones. You sign every trade.`}</p>}
      {wallet?.canConnectOwn && NET.testMoney && <button onClick={() => wallet.useBrowser()} className="link mt-1.5 text-xs text-dim">or use a throwaway wallet in this browser</button>}
    </div>
  );
}

function CopyCard({ copy, stake, onCopy, busy, cancel, needFunds }: { copy: CopyRequest; stake: number; onCopy?: () => void; busy?: boolean; cancel?: () => void; needFunds?: boolean }) {
  return (
    <div className="mb-3 rounded-xl border border-go/40 bg-go/5 px-3 py-3 text-left">
      <p className="text-[11px] uppercase tracking-[0.14em] text-go">Copy decision {copy.receiptId}</p>
      <p className="mt-1 text-[13px] leading-snug text-paper">{copy.headline}</p>
      <p className="mt-1 text-xs text-mute">Same market and side, {stake} {NET.unit}, no worse than {(copy.maxAvgPrice * 100).toFixed(1)}c a share (the agent&apos;s own limit). If the price moved past it, nothing is sent.</p>
      {onCopy && (
        <div className="mt-2.5 flex gap-2">
          <button disabled={busy || needFunds} onClick={onCopy} className="num rounded-lg bg-go px-3 py-1.5 text-xs font-medium text-ink disabled:opacity-60">{busy ? "Signing…" : needFunds ? `Needs ${stake} ${NET.unit}` : `Copy with ${stake} ${NET.unit}`}</button>
          {cancel && <button onClick={cancel} className="rounded-lg border border-line px-3 py-1.5 text-xs text-mute hover:text-paper">Not now</button>}
        </div>
      )}
    </div>
  );
}

/** Public page: trade the mirrors yourself, or finish copying one decision. Your wallet itself lives in the header. */
function TradeMirrors({ wallet, me, markets, copy, onCopyDone, onTrade, connect, goMe }: Props) {
  const t = useTrader(wallet, markets, onTrade);
  const stake = me?.member.strategy?.stakeUsdc ?? DEFAULT_STAKE;
  if (!ready(wallet)) return (<div>{copy && <CopyCard copy={copy} stake={stake} />}<ConnectBox wallet={wallet} then="stay" connect={connect} /></div>);
  return (
    <div>
      {t.low(stake) && <FundsCallout t={t} stake={stake} />}
      {copy && <CopyCard copy={copy} stake={stake} busy={t.busy === "copy:" + copy.receiptId} needFunds={t.low(stake)}
        onCopy={async () => { track("copy_sign"); if (await t.buy(copy.marketPda, copy.side, stake, copy)) onCopyDone(); }} cancel={onCopyDone} />}
      <div className="space-y-3">
        {markets.map((m) => {
          const a = t.accts[m.pda];
          if (!a || m.pSource == null) return <p key={m.pda} className="text-xs text-dim">Reading “{m.name.slice(0, 40)}…”</p>;
          const st = marketState(a);
          const row = (side: "yes" | "no") => {
            const q = quoteSwap(a, side === "yes" ? "usdcToYes" : "usdcToNo", stake * 1e6);
            const avg = stake / (q.out / 1e6);
            const fair = side === "yes" ? m.pSource! : 1 - m.pSource!;
            return { side, avg, edge: fair - avg };
          };
          const rows = st.expired || st.resolved ? [] : [row("yes"), row("no")];
          const best = rows.slice().sort((x, y) => y.edge - x.edge)[0];
          return (
            <div key={m.pda} className="rounded-xl border border-line px-3 py-3">
              <p className="text-[13.5px] leading-snug">{m.name}</p>
              <p className="mt-1.5 text-xs text-mute">
                {!best ? "Market closed." : best.edge > 0.015
                  ? <>The agent’s read: <span className="text-go">{best.side.toUpperCase()} still clears costs</span> by {(best.edge * 100).toFixed(1)} pts at this size.</>
                  : <>The agent’s read: <span className="text-wash">no side clears its costs right now</span>. Best is {best.side.toUpperCase()} at {(best.edge * 100).toFixed(1)} pts after fee and impact.</>}
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {rows.map((r) => (
                  <button key={r.side} disabled={!!t.busy || t.low(stake)} onClick={() => t.buy(m.pda, r.side, stake)}
                    className="num rounded-lg border border-line px-3 py-1.5 text-xs hover:border-paper/60">
                    {t.busy === m.pda + r.side ? "Signing…" : `Buy ${r.side.toUpperCase()} · ${stake} ${NET.unit} @ ${(r.avg * 100).toFixed(1)}c`}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <Msg t={t} goMe={goMe} />
    </div>
  );
}

function FundsCallout({ t, stake }: { t: Trader; stake: number }) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-hold/50 bg-hold/5 px-3 py-2.5">
      <p className="text-[12.5px] text-paper">You need {stake} {NET.unit} to copy. {NET.testMoney ? "Devnet test funds are free." : "Add USDC to your wallet first."}</p>
      <button disabled={!!t.busy} onClick={t.getFunds} className="ml-auto rounded-lg bg-paper px-3 py-1.5 text-xs font-medium text-ink disabled:opacity-60">{t.busy === "funds" ? (NET.testMoney ? "Getting test funds…" : "…") : NET.testMoney ? "Get free test funds" : "How to add USDC"}</button>
    </div>
  );
}

/** The visitor's own dashboard: who you are, what is ready to copy, what you hold, your rules, who you follow. */
function MyDesk({ wallet, me, reloadMe, markets, sources, onTrade, connect }: Props) {
  const t = useTrader(wallet, markets, () => { onTrade(); reloadMe(); });
  const [favs, setFavs] = useState<Set<string> | null>(null);
  const [strategy, setStrategy] = useState<MemberStrategy | null>(null);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState("");
  const [showMissed, setShowMissed] = useState(false);
  const [allFavs, setAllFavs] = useState(false);
  const [editRules, setEditRules] = useState(false);

  if (!ready(wallet)) {
    return (
      <section className="mx-auto mt-6 max-w-md rounded-2xl border border-go/30 bg-ink-2/80 px-6 py-8 text-center">
        <p className="label text-go">Your desk</p>
        <h2 className="mt-2 font-display text-2xl">Copy Miokuri’s decisions, on your own rules</h2>
        <p className="mb-5 mt-2 text-[13px] text-mute">Connect a wallet to see what is ready to copy, what you hold, and the sources you follow. Nothing moves without your signature, or the Autopilot limits you sign.</p>
        <ConnectBox wallet={wallet} then="me" connect={connect} />
      </section>
    );
  }

  const addr = wallet.publicKey.toBase58();
  const saved = me?.member.strategy ?? null;
  const rules = strategy ?? saved ?? DEFAULT_STRATEGY;
  const savedFavs = new Set(me?.member.favorites ?? []);
  const draftFavs = favs ?? savedFavs;
  const dirty = favs != null || strategy != null;
  const stake = saved?.stakeUsdc ?? DEFAULT_STAKE;
  const mkName = (pda: string) => markets.find((m) => m.pda === pda)?.name ?? "";
  const srcLabel = (id: string) => sources.find((s) => s.id === id)?.label.trim() ?? id;
  const open = me?.matches.filter((x) => x.open) ?? [];
  const missed = me?.matches.filter((x) => !x.open) ?? [];
  const held = me?.positions.filter((p) => p.yes + p.no > 0) ?? [];
  const spent = me?.positions.reduce((a, p) => a + p.spentHere, 0) ?? 0;
  const worth = me?.positions.reduce((a, p) => a + (p.valueAtSource ?? p.valueAtAmm ?? 0), 0) ?? 0;
  const pnl = worth - spent;
  const funded = (wallet.balances?.usdc ?? 0) >= stake;
  const steps = [
    { done: funded, label: NET.testMoney ? "Test funds" : "USDC in your wallet", hint: funded ? "ready" : NET.testMoney ? "free devnet mUSDC" : "add USDC and a little SOL" },
    { done: !!saved, label: "Your rules", hint: saved ? "saved" : "stake and minimum edge" },
    { done: (me?.copies.length ?? 0) > 0, label: "First copy", hint: (me?.copies.length ?? 0) > 0 ? "done" : "pick one below" },
  ];

  const toggle = (id: string) => { const n = new Set(draftFavs); if (n.has(id)) n.delete(id); else n.add(id); setFavs(n); };
  const save = async () => {
    setSaving(true); setNote("");
    try {
      const payload: MemberPayload = { favorites: [...draftFavs].sort(), strategy: rules };
      const ts = nowMs();
      const signature = await wallet.signMessage(memberMessage(addr, ts, payload));
      const r = await fetch("/api/me", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: addr, ts, payload, signature }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `desk ${r.status}`);
      setFavs(null); setStrategy(null); setEditRules(false); setNote("Saved with your wallet’s signature.");
      reloadMe();
    } catch (e) { setNote(`Not saved: ${(e as Error).message.slice(0, 140)}`); }
    setSaving(false);
  };
  const favList = [...sources].sort((a, b) => Number(draftFavs.has(b.id)) - Number(draftFavs.has(a.id)) || (b.signals ?? 0) - (a.signals ?? 0));
  const shownFavs = allFavs ? favList : favList.slice(0, 6);

  return (
    <div className="space-y-5">
      {/* Identity: this page is about you */}
      <section className="rounded-2xl border border-go/30 border-l-4 border-l-go bg-ink-2/80 px-5 py-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="label text-go">Your desk</p>
            <h1 className="mt-1 font-display text-[26px] leading-none">{wallet.label} <span className="num text-mute">{short(addr)}</span></h1>
            <p className="mt-2 text-[12.5px] text-mute">Copying Miokuri’s decisions on your own rules · you sign every trade · <a className="link" href={`https://solscan.io/account/${addr}${NET.explorerSuffix}`} target="_blank" rel="noreferrer">wallet on Solscan</a></p>
          </div>
          <button onClick={wallet.disconnect} className="rounded-lg border border-line px-3 py-1.5 text-xs text-mute hover:text-paper">Disconnect</button>
        </div>
        <div className="num mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-5">
          <div><div className="label">Balance</div><span className="text-lg text-paper">{wallet.balances ? wallet.balances.usdc.toFixed(2) : "…"}</span> <span className="text-dim">{NET.unit}</span></div>
          <div><div className="label">Open positions</div><span className="text-lg text-paper">{me ? held.length : "…"}</span></div>
          <div><div className="label">Spent</div><span className="text-lg text-paper">{spent.toFixed(2)}</span></div>
          <div><div className="label">Worth now</div><span className="text-lg text-paper">{worth.toFixed(2)}</span></div>
          <div><div className="label">P&amp;L</div><span className={`text-lg ${pnl >= 0 ? "text-go" : "text-wash"}`}>{pnl >= 0 ? "+" : ""}{pnl.toFixed(2)}</span></div>
        </div>
      </section>

      {/* First run: three steps, gone once all are done */}
      {steps.some((s) => !s.done) && (
        <section className="grid gap-2 sm:grid-cols-3">
          {steps.map((s, i) => (
            <div key={s.label} className={`rounded-xl border px-4 py-3 ${s.done ? "border-go/40 bg-go/5" : "border-line bg-ink-2/60"}`}>
              <p className="text-[13px] text-paper"><span className={`num mr-2 ${s.done ? "text-go" : "text-dim"}`}>{s.done ? "✓" : `0${i + 1}`}</span>{s.label}</p>
              <p className="mt-0.5 text-[11.5px] text-mute">{s.hint}</p>
              {i === 0 && !s.done && <button disabled={!!t.busy} onClick={t.getFunds} className="mt-2 rounded-lg bg-paper px-3 py-1 text-xs font-medium text-ink disabled:opacity-60">{t.busy === "funds" ? (NET.testMoney ? "Getting test funds…" : "…") : NET.testMoney ? "Get free test funds" : "How to add USDC"}</button>}
              {i === 1 && !s.done && <button onClick={() => setEditRules(true)} className="mt-2 rounded-lg border border-line px-3 py-1 text-xs text-mute hover:text-paper">Set your rules</button>}
            </div>
          ))}
        </section>
      )}

      <div className="grid gap-5 lg:grid-cols-[1.6fr_1fr]">
        <div className="min-w-0 space-y-5">
          <section className="panel px-4 py-4 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-xl">Ready to copy</h2>
              <button onClick={() => setEditRules(true)} className="num rounded-full border border-line px-2.5 py-0.5 text-[11px] text-mute hover:text-paper">
                {stake} {NET.unit} · ≥ {((saved?.minEdgeBps ?? DEFAULT_STRATEGY.minEdgeBps) / 100).toFixed(1)} pts · {saved?.onlyFavorites ? "favorites" : "all sources"} · edit
              </button>
            </div>
            {!saved && <p className="mt-1 text-[12px] text-mute">Showing the agent’s recent decisions with default rules. <button className="link" onClick={() => setEditRules(true)}>Set your rules →</button></p>}
            <div className="mt-3 space-y-2.5">
              {!me && <p className="text-xs text-dim">Reading…</p>}
              {me && open.length === 0 && <p className="text-[12.5px] text-mute">Nothing clears your rules right now. The desk decides every few minutes; new matches land here.</p>}
              {open.slice(0, 5).map((x) => {
                const req: CopyRequest = { receiptId: x.id, marketPda: x.marketPda, side: x.side, maxAvgPrice: x.maxAvgPrice, headline: x.headline };
                return (
                  <div key={x.id} className="rounded-xl border border-line px-3 py-3">
                    <div className="flex items-center gap-2 text-[11px] text-dim">
                      <button onClick={() => toggle(x.sourceId)} className={draftFavs.has(x.sourceId) ? "text-hold" : "hover:text-hold"} title="Favorite source">{draftFavs.has(x.sourceId) ? "★" : "☆"}</button>
                      <span className="truncate">{srcLabel(x.sourceId)}</span>
                      <span className="num ml-auto shrink-0">{x.id}</span>
                    </div>
                    <p className="mt-1 text-[13.5px] leading-snug text-paper">{x.side.toUpperCase()} on {mkName(x.marketPda)}</p>
                    <p className="num mt-0.5 text-[11.5px] text-mute">edge <span className="text-go">{(x.edgeNet * 100).toFixed(1)} pts</span> vs your {((saved?.minEdgeBps ?? DEFAULT_STRATEGY.minEdgeBps) / 100).toFixed(1)} · price now {x.priceNow == null ? "?" : `${(x.priceNow * 100).toFixed(1)}c`} · limit {(x.maxAvgPrice * 100).toFixed(1)}c</p>
                    <button disabled={!!t.busy || t.low(stake)} onClick={() => t.buy(x.marketPda, x.side, stake, req)}
                      className="num mt-2 rounded-lg bg-go px-3 py-1.5 text-xs font-medium text-ink disabled:opacity-50">
                      {t.busy === "copy:" + x.id ? "Signing…" : t.low(stake) ? `Needs ${stake} ${NET.unit}` : `Copy ${x.side.toUpperCase()} · ${stake} ${NET.unit}`}
                    </button>
                  </div>
                );
              })}
              {missed.length > 0 && (
                <button onClick={() => setShowMissed(!showMissed)} className="link text-xs text-dim">{showMissed ? "Hide missed" : `Show ${missed.length} missed (price moved past the limit)`}</button>
              )}
              {showMissed && missed.map((x) => (
                <p key={x.id} className="num text-[11.5px] text-dim">{x.id} · {x.side.toUpperCase()} on {mkName(x.marketPda).slice(0, 40)} · now {x.priceNow == null ? "?" : `${(x.priceNow * 100).toFixed(1)}c`}, limit {(x.maxAvgPrice * 100).toFixed(1)}c</p>
              ))}
            </div>
            <Msg t={t} />
          </section>

          <section className="panel px-4 py-4 sm:px-5">
            <h2 className="font-display text-xl">Positions</h2>
            <div className="mt-3 space-y-2.5">
              {me && me.positions.length === 0 && <p className="text-[12.5px] text-mute">Nothing held yet. Your first copy lands here, with its on-chain transaction.</p>}
              {me?.positions.map((p) => {
                const val = p.valueAtSource ?? p.valueAtAmm ?? 0;
                const from = me.copies.filter((c) => c.marketPda === p.pda);
                return (
                  <div key={p.pda} className="rounded-xl border border-line px-3 py-3 text-xs">
                    <p className="text-[13.5px] text-paper">{p.name}</p>
                    <div className="num mt-2 grid grid-cols-4 gap-2">
                      <div><div className="label">YES</div>{p.yes.toFixed(2)}</div>
                      <div><div className="label">NO</div>{p.no.toFixed(2)}</div>
                      <div><div className="label">Spent</div>{p.spentHere.toFixed(2)}</div>
                      <div><div className="label">Worth</div><span className={val >= p.spentHere ? "text-go" : "text-wash"}>{val.toFixed(2)}</span></div>
                    </div>
                    {from.map((c) => (
                      <p key={c.tx} className="num mt-1.5 text-[11.5px] text-dim">from {c.receiptId} · {c.side.toUpperCase()} {c.usdc.toFixed(2)} {NET.unit}{c.agentAvg != null ? ` · agent paid ${(c.agentAvg * 100).toFixed(1)}c` : ""} · <a className="link" href={solTx(c.tx)} target="_blank" rel="noreferrer">tx ↗</a></p>
                    ))}
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        <div className="min-w-0 space-y-5">
          <section className={`panel px-4 py-4 sm:px-5 ${editRules || !saved ? "ring-1 ring-go/40" : ""}`}>
            <h2 className="font-display text-xl">Your rules</h2>
            <p className="mt-1 text-[12px] text-mute">Only decisions that clear these show up to copy. You still sign each one.</p>
            <div className="mt-3 space-y-3 text-sm">
              <label className="block"><span className="label">Stake per copy ({NET.unit})</span>
                <input type="number" min={1} max={25} step={1} value={rules.stakeUsdc} onChange={(e) => setStrategy({ ...rules, stakeUsdc: Number(e.target.value) })} className="num mt-1 w-full rounded-lg border border-line bg-ink-3 px-3 py-2" />
              </label>
              <label className="block"><span className="label">Minimum net edge (pts)</span>
                <input type="number" min={1} max={15} step={0.1} value={rules.minEdgeBps / 100} onChange={(e) => setStrategy({ ...rules, minEdgeBps: Math.round(Number(e.target.value) * 100) })} className="num mt-1 w-full rounded-lg border border-line bg-ink-3 px-3 py-2" />
              </label>
              <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={rules.onlyFavorites} onChange={(e) => setStrategy({ ...rules, onlyFavorites: e.target.checked })} /> Only my favorite sources</label>
            </div>
            {(dirty || !saved) && (
              <div className="mt-4 rounded-xl border border-go/40 bg-go/5 px-3 py-2.5">
                <p className="text-[11.5px] text-mute">{dirty ? "Unsaved changes." : "Not saved yet: defaults in use."} Saving asks your wallet to sign a message. It cannot move funds.</p>
                <button disabled={saving} onClick={save} className="mt-2 w-full rounded-lg bg-go px-3 py-2 text-sm font-medium text-ink disabled:opacity-60">{saving ? "Waiting for your wallet…" : "Save rules (sign message)"}</button>
              </div>
            )}
            {note && <p className="mt-2 text-xs text-mute">{note}</p>}
          </section>

          <section className="panel px-4 py-4 sm:px-5">
            <h2 className="font-display text-xl">Favorite sources</h2>
            <p className="mt-1 text-[12px] text-mute">Star who you trust. Starred sources rank first{rules.onlyFavorites ? " and are the only ones shown" : ""}.</p>
            <div className="mt-3 space-y-1.5">
              {shownFavs.map((s) => (
                <button key={s.id} onClick={() => toggle(s.id)} className={`flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-[13px] ${draftFavs.has(s.id) ? "border-hold/60 text-paper" : "border-line text-mute hover:text-paper"}`}>
                  <span className={draftFavs.has(s.id) ? "text-hold" : "text-dim"}>{draftFavs.has(s.id) ? "★" : "☆"}</span>
                  <span className="truncate">{s.label.trim()}</span>
                  <span className="ml-auto shrink-0 text-[10px] uppercase tracking-wider text-dim">{s.type.replace("_", " ")}</span>
                </button>
              ))}
              {favList.length > 6 && <button onClick={() => setAllFavs(!allFavs)} className="link text-xs text-dim">{allFavs ? "Show fewer" : `Show all ${favList.length}`}</button>}
            </div>
            {favs != null && <p className="mt-2 text-[11.5px] text-hold">Favorites changed: save them with your rules above.</p>}
          </section>
        </div>
      </div>
    </div>
  );
}
