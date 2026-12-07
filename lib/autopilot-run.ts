import { feeConfig, splitFee } from "./fees";
import { rulesFor } from "./social-view";
import type { Followed } from "./autopilot";
import { load, log, save, withLock } from "./store";
import { agentWallets, venue } from "./wiring";
import { pickTrade, spentBy } from "./autopilot";
import type { AutopilotNote } from "./types";

/** Visitors handled per run: each one is a quote, a signature and a confirmation, and a run must fit its time budget. */
const PER_RUN = 4;
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

/**
 * One autopilot pass over every visitor who turned it on (or just `only`). It trades from the visitor's own agent
 * account through the limited role they granted; the account's program allowlist and daily cap are enforced
 * on-chain, the per-trade and total limits here. Chain work happens outside the writer lock; what happened is
 * recorded under it. Safe to call often: limits are recomputed from recorded trades each time.
 */
export async function runAutopilot(opts: { only?: string } = {}) {
  const agents = agentWallets();
  const none = (reason: string) => ({ ran: false, reason, notes: [] as AutopilotNote[] });
  if (!agents.live()) return none("the autopilot has no key on this deployment");
  const d0 = load();
  if (d0.killSwitch) return none("the kill switch is on");
  const v = venue();
  if (!v.buyFrom || !v.balancesOf) return none(`${v.name} cannot trade from an agent account`);

  const lastRun = (w: string) => [...d0.autopilotLog].reverse().find((n) => n.wallet === w)?.ts ?? 0;
  const wallets = Object.entries(d0.members)
    .filter(([w, m]) => m.autopilot?.on && (!opts.only || w === opts.only))
    .map(([w]) => w)
    .sort((a, b) => lastRun(a) - lastRun(b))
    .slice(0, PER_RUN);
  if (!wallets.length) return { ran: true, notes: [] as AutopilotNote[] };

  const accts = await v.readMarkets(d0.markets.map((m) => m.pda));
  const live = new Set(d0.markets.filter((_, i) => accts[i] && !accts[i]!.resolved && !accts[i]!.expired).map((m) => m.pda));
  const notes: AutopilotNote[] = [];
  const trades: { wallet: string; tx: string; side: string; usdc: number; marketPda: string; ts: number; copyOf: string; auto: true; fee?: number; via?: string }[] = [];
  const fees = feeConfig();

  for (const wallet of wallets) {
    const m = d0.members[wallet];
    const note = (kind: AutopilotNote["kind"], text: string, extra: Partial<AutopilotNote> = {}) => notes.push({ wallet, ts: Date.now(), kind, text, ...extra });
    try {
      const acct = await agents.actingAs(wallet);
      if (!acct) { note("skipped", "Waiting for your permission: grant the autopilot its role from your wallet."); continue; }
      const bal = await v.balancesOf(acct.address);
      const copied = new Set(d0.visitorTrades.filter((t) => t.wallet === wallet && t.copyOf).map((t) => t.copyOf!));
      // The fee is only charged where the owner granted the fee role; older grants copy without it.
      const bps = acct.feeRole ? fees.bps : 0;
      // Following a creator's strategy: only while the visitor may see it (free, their own, or an active subscription).
      const followKey = m.autopilot!.follow ?? "desk";
      let follow: Followed | null = null;
      if (followKey !== "desk") {
        const r = rulesFor(d0, followKey, wallet);
        if (!r) { note("skipped", "Your access to the strategy you follow ended (subscription expired or it was unpublished). Renew it or pick what to follow again."); continue; }
        const mine = d0.visitorTrades.filter((t) => t.wallet === wallet && t.auto && t.via === followKey && Date.now() - t.ts < 86_400_000);
        follow = { id: followKey.slice(9), name: r.name, rules: r.rules, today: { taken: new Set(mine.map((t) => `${t.marketPda}:${t.side}`)), count: mine.length } };
      }
      const pick = pickTrade({ receipts: d0.receipts, rules: m.autopilot!, minEdgeBps: follow ? undefined : m.strategy?.minEdgeBps, copied, live, spent: spentBy(d0, wallet, Date.now()), balance: bal.quote, now: Date.now(), feeBps: bps, follow });
      if (!pick.ok) { note("skipped", pick.why); continue; }
      const r = pick.receipt;
      const market = accts[d0.markets.findIndex((x) => x.pda === r.signal.marketPda)]!;
      // The amount is all-in: the fee comes out of it, the rest buys shares, and the per-share limit counts both.
      const { fee, trade } = splitFee(pick.amount, bps);
      const quote = v.quoteBuy(market, r.signal.side, trade);
      const maxAvg = pick.maxAvg;
      const allIn = pick.amount / quote.sharesOut;
      if (allIn > maxAvg) {
        note("skipped", `Price moved: ${r.signal.side.toUpperCase()} would cost ${(allIn * 100).toFixed(1)}¢ a share${fee > 0 ? " with the fee" : ""}, above ${pick.limitOf} of ${(maxAvg * 100).toFixed(1)}¢. Nothing sent.`, { receiptId: r.id });
        continue;
      }
      const tx = await v.buyFrom(acct, market, quote, 150, pick.amount / maxAvg, fee > 0 ? { amount: fee, to: fees.wallet } : undefined);
      trades.push({ wallet, tx, side: r.signal.side, usdc: pick.amount, marketPda: r.signal.marketPda, ts: Date.now(), copyOf: r.id, auto: true, via: pick.via, ...(fee > 0 ? { fee } : {}) });
      note("bought", `Copied ${r.id}: bought ${quote.sharesOut.toFixed(2)} ${r.signal.side.toUpperCase()} for $${pick.amount.toFixed(2)}${fee > 0 ? ` (Miokuri fee $${fee.toFixed(3)} included)` : ""}. ${pick.why}`, { receiptId: r.id, tx });
    } catch (e) {
      const msg = (e as Error).message.split("\n")[0];
      // Swig refuses a spend over the role's budget: custom error 3011 (fixed budget) or "insufficient funds" (daily window).
      const capped = /0xbc3|"Custom":3011|swigypWH\S* failed: insufficient funds/.test(msg);
      note(capped ? "skipped" : "failed", capped ? "The on-chain daily cap stopped this buy. Nothing was spent." : `Could not trade: ${msg.slice(0, 140)}. Nothing was spent.`);
    }
  }

  await withLock(async () => {
    const d = load();
    for (const t of trades) if (!d.visitorTrades.some((x) => x.tx === t.tx)) d.visitorTrades.push(t);
    if (d.visitorTrades.length > 1000) d.visitorTrades = d.visitorTrades.slice(-1000);
    for (const n of notes) {
      // A repeated "no" for the same reason is noise: keep the first one, refresh its time.
      const prev = [...d.autopilotLog].reverse().find((x) => x.wallet === n.wallet);
      if (n.kind === "skipped" && prev?.kind === "skipped" && prev.text === n.text) { prev.ts = n.ts; continue; }
      d.autopilotLog.push(n);
      if (n.kind !== "skipped") log("trader", `Autopilot for ${short(n.wallet)}: ${n.text}`);
    }
    if (d.autopilotLog.length > 500) d.autopilotLog = d.autopilotLog.slice(-500);
    save();
  }, 25_000);
  return { ran: true, notes };
}
