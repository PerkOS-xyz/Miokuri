"use client";

import { copyCheck, fairFor, type CopyCheck } from "@/lib/copy-check";
import { track } from "./ui/track";
import { NET } from "@/lib/network";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import type { MarketAccount } from "@pm-amm/sdk";
import { copyWithFeeIxs } from "@/lib/copy-fee";
import { txErrorText } from "@/lib/tx-error";
import { feeConfig, feeParts, splitFee } from "@/lib/fees";
import { CHAIN, createBurnerClient, getBalances } from "@/lib/burner/burner";
import { fetchMarkets, MARKET_FEE_BPS, marketState, minOutput, quoteSwap } from "@/lib/solana/pm-amm-helpers";
import type { AutopilotRules, MemberStrategy } from "@/lib/types";
import type { PageWallet } from "./wallet-root";
import { usePoll } from "./ui/use-poll";

interface Mk { pda: string; name: string; pSource: number | null; perp?: { perpYes: number } | null }
export interface Src { id: string; label: string; type: string; url?: string; signals?: number }
/** A decision the visitor wants to copy: same market, same side, no worse a price than the agent allowed itself. */
/** A copy to make: `maxAvgPrice` is the most a share may cost, fee included (set from the copy check when signing); `bar` is the margin the decision had to clear. */
export interface CopyRequest { receiptId: string; marketPda: string; side: "yes" | "no"; maxAvgPrice: number; headline: string; bar?: number | null; copiedBy?: number }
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
const solTx = (sig: string) => `https://solscan.io/tx/${sig}${NET.explorerSuffix}`;
/** Miokuri's fee on copies, the same numbers the server checks. */
export const FEE = feeConfig();
export const ready = (w: PageWallet | null): w is PageWallet & { publicKey: PublicKey } => !!w && !!w.publicKey && !!w.client && (w.status === "ready" || w.status === "error");

export default function VisitorViews(props: Props) {
  return <TradeMirrors {...props} />;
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
      // A copy carries its own price limit, all-in (set by the copy check: the fair price minus the bar): never more per share, fee included.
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

function CopyCard({ copy, stake, onCopy, busy, cancel, needFunds, check }: { copy: CopyRequest; stake: number; onCopy?: () => void; busy?: boolean; cancel?: () => void; needFunds?: boolean; check?: CopyCheck | null }) {
  return (
    // The beam runs around the card only while the copy is still worth it at the live price (light is data).
    <div className={`mb-3 rounded-xl border border-go/40 bg-go/5 px-3 py-3 text-left ${check?.ok ? "beam" : ""}`}>
      <p className="text-[11px] uppercase tracking-[0.14em] text-go">Copy decision {copy.receiptId}</p>
      <p className="mt-1 text-[13px] leading-snug text-paper">{copy.headline}</p>
      <p className="mt-1 text-xs text-mute">Same market and side, {stake} {NET.unit}{check?.limit != null ? <>, no more than {(check.limit * 100).toFixed(1)}¢ a share with the fee: the most that still leaves Miokuri&apos;s bar under the fair price</> : null}. If the price moves past it before you sign, nothing is sent.</p>
      {check && <p className={`mt-1.5 text-xs ${check.ok ? "text-go" : "text-hold"}`}>{check.text}</p>}
      {FEE.bps > 0 && <p className="mt-1 text-[11.5px] text-dim">Includes Miokuri&apos;s {(FEE.bps / 100).toFixed(1)}% copy fee ({(stake * FEE.bps / 10_000).toFixed(2)} {NET.unit}), paid in the same transaction. The market itself also keeps {(MARKET_FEE_BPS / 100).toFixed(0)}% of what goes in (about {(stake * (1 - FEE.bps / 10_000) * MARKET_FEE_BPS / 10_000).toFixed(2)} {NET.unit}); the price above already counts it.</p>}
      {(copy.copiedBy ?? 0) > 0 && <p className="num mt-1 text-[11.5px] text-dim">{copy.copiedBy} {copy.copiedBy === 1 ? "wallet has" : "wallets have"} copied this one so far.</p>}
      {onCopy && (
        <div className="mt-2.5 flex gap-2">
          {check?.verdict === "already"
            // Copied already by this wallet: no button that looks pressable, only where to see it.
            ? <span className="rounded-lg border border-go/40 px-3 py-1.5 text-xs text-go">Copied ✓ · it&apos;s in My desk, in your wallet menu</span>
            : <button disabled={busy || needFunds || (check != null && !check.ok)} onClick={onCopy} className="num rounded-lg bg-go px-3 py-1.5 text-xs font-medium text-ink disabled:cursor-not-allowed disabled:bg-line disabled:text-mute">{busy ? "Signing…" : needFunds ? `Needs ${stake} ${NET.unit}` : `Copy with ${stake} ${NET.unit}`}</button>}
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
  // The one copy rule (lib/copy-check), at the live price: it also sets the most a share may cost when signing.
  const copyMk = copy ? markets.find((x) => x.pda === copy.marketPda) : null;
  const check = copy ? copyCheck({ acct: t.accts[copy.marketPda], side: copy.side, stake, feeBps: FEE.bps, bar: copy.bar ?? null,
    fair: fairFor(copyMk, copy.side), already: !!me?.copies.some((x) => x.receiptId === copy.receiptId) }) : null;
  return (
    <div>
      {t.low(stake) && <FundsCallout t={t} stake={stake} />}
      {copy && check && <CopyCard copy={copy} stake={stake} busy={t.busy === "copy:" + copy.receiptId} needFunds={t.low(stake)} check={check}
        onCopy={async () => { if (!check.ok || check.limit == null) return; track("copy_sign"); if (await t.buy(copy.marketPda, copy.side, stake, { ...copy, maxAvgPrice: check.limit })) onCopyDone(); }} cancel={onCopyDone} />}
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
