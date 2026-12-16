import { feeConfig, feeParts, splitFee } from "./fees";
import { msg } from "./i18n";
import { creditPool } from "./liquidity";
import { rulesFor } from "./social-view";
import type { Followed } from "./autopilot";
import { load, log, save, withLock } from "./store";
import { agentWallets, sourceById, venue } from "./wiring";
import { perpView } from "./two-markets";
import { copiedBy, pickTrade, pruneSpend, spentBy } from "./autopilot";
import type { AutoSpend, AutopilotNote, DeskData } from "./types";

/** Visitors handled per run, a few at a time: each one is a quote, a signature and a confirmation, and a run must fit its time budget. */
const PER_RUN = 12;
/** How many of them at once. */
const PARALLEL = 4;
/** How long a run owns a wallet. Longer than a run can last, so two runs never act for the same wallet at once. */
const CLAIM_MS = 90_000;
/** "Check now" at most this often per wallet. */
export const CHECK_EVERY_MS = 60_000;
const DAY = 86_400_000;
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const spendOf = (d: DeskData, w: string): AutoSpend => (d.autoSpend[w] ??= { total: 0, recent: [] });

/**
 * A send that failed before or at the chain moved nothing and is released. A send that may have landed (the
 * confirmation timed out) stays counted: better to under-spend a limit than to spend it twice.
 */
const mayHaveLanded = (msg: string) => /expired|block height|timed? ?out|was not confirmed/i.test(msg);

/**
 * One autopilot pass over every visitor who turned it on (or just `only`). It trades from the visitor's own agent
 * account through the limited role they granted; the account's program allowlist and daily cap are enforced
 * on-chain, the per-trade and total limits here.
 *
 * Concurrency (many visitors, the cron and "Check now" at the same time):
 *  1. Under the writer lock, the run claims the wallets it will handle; a wallet another run holds is skipped.
 *  2. Under the lock again, just before sending, the buy is RESERVED in the wallet's own record: the decision counts
 *     as copied and the amount as spent, and the limits and the kill switch are checked once more.
 *  3. The transaction is sent outside the lock. Afterwards the reservation gets its transaction, or is released if
 *     the buy never landed. A crash in between leaves it reserved: it can only make the autopilot buy less.
 */
export async function runAutopilot(opts: { only?: string } = {}) {
  const agents = agentWallets();
  const none = (reason: string) => ({ ran: false, reason, notes: [] as AutopilotNote[] });
  if (!agents.live()) return none(msg("the autopilot has no key on this deployment"));
  const v = venue();
  if (!v.buyFrom || !v.balancesOf) return none(`${v.name} cannot trade from an agent account`);

  // 1. Claim.
  const wallets = await withLock(async () => {
    const d = load(), now = Date.now();
    if (d.killSwitch) return null;
    const lastRun = (w: string) => [...d.autopilotLog].reverse().find((n) => n.wallet === w)?.ts ?? 0;
    if (opts.only) {
      const s = spendOf(d, opts.only);
      if ((s.checkedAt ?? 0) > now - CHECK_EVERY_MS) throw new Error(msg("it just checked: try again in a minute"));
      if ((s.claimUntil ?? 0) > now) throw new Error(msg("it is checking right now: try again in a minute"));
      s.checkedAt = now;
    }
    const ws = Object.entries(d.members)
      .filter(([w, m]) => m.autopilot?.on && (!opts.only || w === opts.only) && !((d.autoSpend[w]?.claimUntil ?? 0) > now))
      .map(([w]) => w)
      .sort((a, b) => lastRun(a) - lastRun(b))
      .slice(0, PER_RUN);
    for (const w of ws) spendOf(d, w).claimUntil = now + CLAIM_MS;
    save();
    return ws;
  }, 25_000);
  if (wallets === null) return none(msg("the kill switch is on"));
  if (!wallets.length) return { ran: true, notes: [] as AutopilotNote[] };

  const d0 = load();
  const accts = await v.readMarkets(d0.markets.map((m) => m.pda));
  const live = new Set(d0.markets.filter((_, i) => accts[i] && !accts[i]!.resolved && !accts[i]!.expired).map((m) => m.pda));
  // The fair price now per market (YES): the crowd's chance, and the perp's on a price question. A copy pays at most
  // the lower of the two for its side minus the bar (lib/xray-math copyLimit).
  const fairYes = new Map<string, { crowd: number; perp: number | null }>();
  await Promise.all(d0.markets.filter((m) => live.has(m.pda)).map(async (m) => {
    try {
      const crowd = (await sourceById(m.sourceId).market(m.source.id)).pYes;
      const pv = await perpView(m.source.question || m.name, Date.parse(m.source.endDate) || m.endTs * 1000, crowd);
      fairYes.set(m.pda, { crowd, perp: pv?.perpYes ?? null });
    } catch { /* no fair price: nothing is copied on this market this run */ }
  }));
  const fairNow = (r: { signal: { marketPda: string; side: "yes" | "no" } }) => {
    const f = fairYes.get(r.signal.marketPda);
    if (!f) return null;
    const crowd = r.signal.side === "yes" ? f.crowd : 1 - f.crowd;
    const perp = f.perp == null ? null : r.signal.side === "yes" ? f.perp : 1 - f.perp;
    return perp == null ? crowd : Math.min(crowd, perp);
  };
  const notes: AutopilotNote[] = [];
  const trades: DeskData["visitorTrades"] = [];
  const settle: { wallet: string; id: string; tx?: string; release?: boolean }[] = [];
  const fees = feeConfig();

  try {
    // Wallets are handled a few at a time: each is a quote, a signature and a confirmation, all independent; the
    // reservations above keep them from stepping on each other.
    const one = async (wallet: string) => {
      const m = d0.members[wallet];
      const note = (kind: AutopilotNote["kind"], text: string, extra: Partial<AutopilotNote> = {}) => notes.push({ wallet, ts: Date.now(), kind, text, ...extra });
      let reservedId = "";
      try {
        const acct = await agents.actingAs(wallet);
        if (!acct) { note("skipped", msg("Waiting for your permission: grant the autopilot its role from your wallet.")); return; }
        const bal = await v.balancesOf!(acct.address);
        // The fee is only charged where the owner granted the fee role; older grants copy without it.
        const bps = acct.feeRole ? fees.bps : 0;
        // Following a creator's strategy: only while the visitor may see it (free, their own, or an active subscription).
        const followKey = m.autopilot!.follow ?? "desk";
        let follow: Followed | null = null;
        if (followKey !== "desk") {
          const r = rulesFor(d0, followKey, wallet);
          if (!r) { note("skipped", msg("Your access to the strategy you follow ended (subscription expired or it was unpublished). Renew it or pick what to follow again.")); return; }
          const mine = (d0.autoSpend[wallet]?.recent ?? []).filter((e) => e.via === followKey && Date.now() - e.ts < DAY);
          follow = { id: followKey.slice(9), name: r.name, rules: r.rules, today: { taken: new Set(mine.map((e) => `${e.marketPda}:${e.side}`)), count: mine.length } };
        }
        const pick = pickTrade({ receipts: d0.receipts, rules: m.autopilot!, minEdgeBps: follow ? undefined : m.strategy?.minEdgeBps, copied: copiedBy(d0, wallet), live, spent: spentBy(d0, wallet, Date.now()), balance: bal.quote, now: Date.now(), feeBps: bps, follow, fairNow });
        if (!pick.ok) { note("skipped", pick.why); return; }
        const r = pick.receipt;
        const market = accts[d0.markets.findIndex((x) => x.pda === r.signal.marketPda)]!;
        // The amount is all-in: the fee comes out of it, the rest buys shares, and the per-share limit counts both.
        const { fee, trade } = splitFee(pick.amount, bps);
        const quote = v.quoteBuy(market, r.signal.side, trade);
        const maxAvg = pick.maxAvg;
        const allIn = pick.amount / quote.sharesOut;
        if (allIn > maxAvg) {
          note("skipped", `Price moved: ${r.signal.side.toUpperCase()} would cost ${(allIn * 100).toFixed(1)}¢ a share${fee > 0 ? " with the fee" : ""}, above ${pick.limitOf} of ${(maxAvg * 100).toFixed(1)}¢. Nothing sent.`, { receiptId: r.id });
          return;
        }

        // 2. Reserve, with everything checked again against the latest record.
        const refused = await withLock(async () => {
          const d = load(), now = Date.now(), s = spendOf(d, wallet), rules = d.members[wallet]?.autopilot;
          if (d.killSwitch) return msg("The kill switch is on. Nothing sent.");
          if (!rules?.on) return msg("Autopilot was turned off. Nothing sent.");
          if (copiedBy(d, wallet).has(r.id)) return `Already copied ${r.id}. Nothing sent.`;
          const sp = spentBy(d, wallet, now);
          if (sp.day + pick.amount > rules.perDayUsdc + 1e-9 || sp.total + pick.amount > rules.totalUsdc + 1e-9 || pick.amount > rules.perTradeUsdc + 1e-9) return msg("That buy would go past your limits. Nothing sent.");
          pruneSpend(s, now);
          s.recent.push({ id: r.id, ts: now, usdc: pick.amount, marketPda: r.signal.marketPda, side: r.signal.side, via: pick.via });
          s.total = Number((s.total + pick.amount).toFixed(6));
          save();
          return "";
        }, 25_000);
        if (refused) { note("skipped", refused, { receiptId: r.id }); return; }
        reservedId = r.id;

        // 3. Send.
        // The fee's pool part goes to the liquidity fund where this wallet granted the pool role; otherwise all of it
        // goes to the treasury, as before the fund existed.
        const parts = acct.poolRole && fees.poolWallet ? feeParts(fee, fees.poolShare) : { treasury: fee, pool: 0 };
        const tx = await v.buyFrom!(acct, market, quote, 150, pick.amount / maxAvg,
          fee > 0 ? { amount: parts.treasury, to: fees.wallet, ...(parts.pool > 0 ? { pool: { amount: parts.pool, to: fees.poolWallet } } : {}) } : undefined);
        settle.push({ wallet, id: r.id, tx });
        trades.push({ wallet, tx, side: r.signal.side, usdc: pick.amount, marketPda: r.signal.marketPda, ts: Date.now(), copyOf: r.id, auto: true, via: pick.via,
          ...(parts.treasury > 0 ? { fee: parts.treasury } : {}), ...(parts.pool > 0 ? { pool: parts.pool } : {}) });
        note("bought", `Copied ${r.id}: bought ${quote.sharesOut.toFixed(2)} ${r.signal.side.toUpperCase()} for $${pick.amount.toFixed(2)}${fee > 0 ? ` (Miokuri fee $${fee.toFixed(3)} included)` : ""}. ${pick.why}`, { receiptId: r.id, tx });
      } catch (e) {
        const err = (e as Error).message.split("\n")[0];
        // Swig refuses a spend over the role's budget: custom error 3011 (fixed budget) or "insufficient funds" (daily window).
        const capped = /0xbc3|"Custom":3011|swigypWH\S* failed: insufficient funds/.test(err);
        const unsure = !!reservedId && !capped && mayHaveLanded(err);
        if (reservedId) settle.push({ wallet, id: reservedId, release: !unsure });
        note(capped ? "skipped" : "failed", capped ? msg("The on-chain daily cap stopped this buy. Nothing was spent.")
          : unsure ? `Sent, but the confirmation timed out: it may or may not have gone through, so it counts against your limits until checked. ${err.slice(0, 100)}`
          : `Could not trade: ${err.slice(0, 140)}. Nothing was spent.`);
      }
    };
    for (let i = 0; i < wallets.length; i += PARALLEL) await Promise.all(wallets.slice(i, i + PARALLEL).map(one));
  } finally {
    // Record what happened and give the wallets back, even if something above threw.
    await withLock(async () => {
      const d = load();
      for (const w of wallets) if (d.autoSpend[w]) d.autoSpend[w].claimUntil = 0;
      for (const x of settle) {
        const s = spendOf(d, x.wallet);
        const e = s.recent.find((y) => y.id === x.id && !y.tx);
        if (!e) continue;
        if (x.tx) e.tx = x.tx;
        else if (x.release) { s.recent = s.recent.filter((y) => y !== e); s.total = Math.max(0, Number((s.total - e.usdc).toFixed(6))); }
      }
      for (const t of trades) {
        if (d.visitorTrades.some((x) => x.tx === t.tx)) continue;
        d.visitorTrades.push(t);
        // The fee's pool part, now in the liquidity fund, is owed to that market's pool.
        if (t.pool) creditPool(d.liquidityFund, t.marketPda, t.pool);
      }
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
  }
  return { ran: true, notes };
}
