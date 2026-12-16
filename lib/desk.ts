import { BRAND, MODELS, RAILS, SOLANA } from "./config";
import { due as duePerps, grade as gradePerp, perpRecord, priceAt as perpPriceAt } from "./perps/score";
import { pacificaHourly } from "./perps/pacifica";
import { msg } from "./i18n";
import { llmLive } from "./llm";
import { adminOpen, flush, load, log, recordFill, remote, save, withLock, readOnly, writerOk } from "./store";
import { receiptRoot } from "./receipt";
import { trackRecord } from "./record";
import { perpView } from "./two-markets";
import { exitFn } from "./exit";
import { parseQuestion } from "./implied";
import { dailyReset, repeatOf, unchangedNo } from "./caps";
import { feeConfig, feeSensitivity } from "./fees";
import { owedTotal, reassignClosed, recordDeposit, reinvestPlan, REINVEST_MIN_USDC } from "./liquidity";
import { PRACTICE, TEMPLATES, TEMPLATES_SINCE, board } from "./practice";
import { marketplace, rulesFor } from "./social-view";
import { libraryRows } from "./library";
import { addPoint, curveOf, forRecords, shouldRecord } from "./archive";
import { anchor, execRef, judge, source, sourceById, stateStore, venue } from "./wiring";
import { applyLesson, effective, learningOn, proposeLessons } from "./learning";
import { perpsOn, readPerps } from "./perps";
import { GATE as PERP_GATE } from "./perps/gate";
import type { MarketSource, SourceQuote, VenueMarket } from "./ports";
import { callAuthor } from "./sources/social";
import { callSignal, marketProbSignal, promoReasons, walletSignals } from "./agents/scout";
import { writeStrategy, type SourceBrief } from "./agents/strategist";
import { assess, type Book, type MarketView } from "./agents/risk";
import { decideOrder } from "./agents/trader";
import { headlineOf, outcomeOf, withinMandate, writeNote } from "./agents/auditor";
import type { Execution, FleetStatus, LedgerEntry, MirrorMarket, PerpReceipt, Receipt, Role, Signal, Source } from "./types";

const DAY = 86_400_000;
const cache = new Map<string, { at: number; v: unknown }>();
async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.v as T;
  const v = await fn();
  cache.set(key, { at: Date.now(), v });
  return v;
}
const bust = (prefix: string) => { for (const k of cache.keys()) if (k.startsWith(prefix)) cache.delete(k); };

const wallet = () => cached("bal", 20_000, async () => { const b = await venue().balances(); return { address: b.address, sol: b.native, usdc: b.quote }; });
const chain = (pdas: string[]) => cached("mk:" + pdas.join(","), 15_000, () => venue().readMarkets(pdas));
/** The outside quote a mirror follows, read through the adapter the mirror was opened with (not whatever SOURCE says today). */
const pmQuote = (mk: MirrorMarket) => cached(`pm:${mk.sourceId}:${mk.source.id}`, 20_000, () => sourceById(mk.sourceId).market(mk.source.id));
const short = (e: unknown, n = 160) => (e as Error).message.split("\n")[0].slice(0, n);

/** What Risk sees of a venue market: its state, plus what a buy would do. */
const viewOf = (m: VenueMarket): MarketView => {
  const v = venue();
  return { price: m.price, secondsLeft: m.secondsLeft, resolved: m.resolved, expired: m.expired, feeBps: v.feeBps, unit: v.unit, quote: (side, amount) => v.quoteBuy(m, side, amount) };
};
const walletLabel = (w: { wallet: string; name: string }) => (w.name && !w.name.startsWith("0x") ? w.name : `${w.wallet.slice(0, 6)}…${w.wallet.slice(-4)}`);

function addSource(s: Source) {
  const d = load();
  if (!d.sources.find((x) => x.id === s.id)) d.sources.push(s);
}

/** Open a mirror market on the venue for one question of the source, priced where the source was a day ago. */
export async function openMirror(sourceMarketId?: string): Promise<MirrorMarket> {
  return withLock(() => openMirrorHeld(sourceMarketId));
}

/**
 * The outside question to mirror next: among the most traded candidates not mirrored yet, the one whose price moved
 * most over the last 24 hours, so the new mirror opens with real drift to trade.
 */
async function nextCandidate(priceOnly = false): Promise<SourceQuote | null> {
  const d = load();
  const src = source(), v = venue();
  const taken = new Set(d.markets.filter((m) => m.sourceId === src.id).map((m) => m.source.id));
  const all = (await src.candidates({ maxQuestionBytes: v.marketNameMaxBytes })).filter((m) => !taken.has(m.id));
  // Price questions (BTC/ETH/SOL) first: there the perp market gives the desk an independent second opinion.
  const priced = all.filter((m) => parseQuestion(m.question));
  if (priceOnly && !priced.length) return null;
  const pool = (priced.length ? priced : all).slice(0, 20);
  let best: { q: SourceQuote; move: number } | null = null;
  for (const q of pool) {
    try {
      const past = await src.priceAgo(q, 24);
      const move = past ? Math.abs(q.pYes - past.p) : 0;
      if (!best || move > best.move) best = { q, move };
    } catch { /* one candidate without history does not stop the search */ }
  }
  return best ? src.market(best.q.id) : null;
}

/** Same as `openMirror`, for a caller that already holds the writer lease (the turn). */
async function openMirrorHeld(sourceMarketId?: string, priceOnly = false): Promise<MirrorMarket> {
    const d = load();
    const src = source(), v = venue();
    let pm: SourceQuote;
    if (sourceMarketId) pm = await src.market(sourceMarketId);
    else {
      const pick = await nextCandidate(priceOnly);
      if (!pick) throw new Error(`no suitable ${src.name} market found`);
      pm = pick;
    }
    if (d.markets.find((m) => m.sourceId === src.id && m.source.id === pm.id)) throw new Error("this market is already mirrored");
    // The venue's name field is short: a long question goes on-chain shortened; the desk keeps it whole.
    let onchainName = pm.question;
    while (Buffer.byteLength(onchainName) > v.marketNameMaxBytes) onchainName = onchainName.slice(0, -2).trimEnd() + "…";
    const past = await src.priceAgo(pm, 24);
    const p0 = past?.p ?? pm.pYes;
    const bps = Math.min(9900, Math.max(100, Math.round(p0 * 10_000)));
    const duration = Math.min(Math.max(Math.floor((Date.parse(pm.endDate) - Date.now()) / 1000), 3600), 120 * 86_400);
    log("desk", `Opening mirror market for "${pm.question}" at ${(bps / 100).toFixed(1)}%`);
    const made = await v.createMarket({ name: onchainName, durationSecs: duration, initialPriceBps: bps, deposit: RAILS.mirrorDepositUsdc });
    const ref = { id: pm.id, slug: pm.slug, eventSlug: pm.eventSlug, question: pm.question, conditionId: pm.conditionId, yesTokenId: pm.yesTokenId, endDate: pm.endDate, rule: pm.rule };
    const mk: MirrorMarket = {
      pda: made.ref, marketId: made.marketId, name: pm.question, createdAt: Date.now(), endTs: Math.floor(Date.now() / 1000) + duration,
      initialPriceBps: bps, createTx: made.tx,
      openedAt: { p: p0, t: past?.t ?? Math.floor(Date.now() / 1000), note: past ? `${src.name} YES price about 24 hours before the mirror was opened` : `${src.name} YES price when the mirror was opened` },
      sourceId: src.id, source: ref, polymarket: ref,
    };
    d.markets.push(mk);
    addSource({ id: `${src.id}:${pm.id}`, type: "market_prob", label: `${src.name} · ${pm.question.slice(0, 40)}`, url: src.marketUrl(ref), evidence: 4, promo: false, promoReasons: [], addedAt: Date.now() });
    // Follow the largest holder that is actually trading this market.
    try {
      for (const h of await src.topHolders(ref, 6)) {
        const t = await src.walletTrades(h.wallet, ref, 3);
        if (t.some((x) => x.side === "BUY")) {
          addSource({ id: `wallet:${h.wallet}`, type: "wallet", label: walletLabel(h), url: src.walletUrl(h.wallet), evidence: 5, promo: false, promoReasons: [], addedAt: Date.now(), marketPda: mk.pda });
          break;
        }
      }
    } catch (e) { log("scout", `Could not pick a wallet to follow: ${(e as Error).message}`); }
    await followActive(mk);
    d.strategy = null; // new sources: the Strategist writes a new version next turn
    bust("mk:"); bust("bal");
    save();
    return mk;
}

/**
 * Rotation. When every live mirror is at its market cap the desk has nothing left to do but say no, so it opens the
 * next mirror itself, inside the rails: at most `maxLiveMirrors` live, and only if the wallet keeps its reserve after
 * the deposit (on a test network it asks the faucet first). Returns true when it opened one.
 */
async function rotateIfFull(accts: (VenueMarket | null)[]): Promise<boolean> {
  const d = load();
  const v = venue();
  const live = d.markets.filter((m, i) => accts[i] && !accts[i]!.resolved && !accts[i]!.expired);
  const roomOf = (pda: string) => RAILS.maxMarketExposureUsdc - d.ledger.filter((e) => e.marketPda === pda).reduce((a, e) => a + e.usdc, 0);
  if (live.some((m) => roomOf(m.pda) >= RAILS.rotateBelowRoomUsdc)) return false;
  if (live.length >= RAILS.maxLiveMirrors) { log("desk", `Every live mirror is at its cap and the desk already runs ${live.length}: no new mirror`); return false; }
  const need = RAILS.mirrorDepositUsdc + RAILS.mirrorReserveUsdc;
  let { quote } = await v.balances();
  if (quote < need && v.topUpTestFunds) {
    try { await v.topUpTestFunds(); bust("bal"); quote = (await v.balances()).quote; log("desk", `Test faucet refilled the wallet: ${quote.toFixed(0)} ${v.unit}`); }
    catch (e) { log("desk", `Test faucet refused: ${short(e, 100)}`); }
  }
  if (quote < need) { log("desk", `Every mirror is at its cap, but the wallet has ${quote.toFixed(0)} ${v.unit} (needs ${need}): no new mirror`); return false; }
  log("desk", `Every live mirror is at its ${RAILS.maxMarketExposureUsdc} ${v.unit} cap: opening the next one`);
  const mk = await openMirrorHeld();
  log("desk", `Rotated into "${mk.name}". It trades from the next turn.`);
  return true;
}

/** How many live price-question mirrors the desk keeps, so the perp's second opinion has markets to work on. */
const PRICE_MIRRORS = 2;

/**
 * Until the desk runs PRICE_MIRRORS live price questions (BTC/ETH/SOL), open one per turn, inside the same rails as
 * rotation: under maxLiveMirrors, and only if the wallet keeps its reserve after the deposit. Returns true when it did.
 */
async function ensurePriceMirrors(accts: (VenueMarket | null)[]): Promise<boolean> {
  const d = load();
  const v = venue();
  const live = d.markets.filter((m, i) => accts[i] && !accts[i]!.resolved && !accts[i]!.expired);
  if (live.filter((m) => parseQuestion(m.source.question || m.name)).length >= PRICE_MIRRORS) return false;
  if (live.length >= RAILS.maxLiveMirrors) return false;
  const need = RAILS.mirrorDepositUsdc + RAILS.mirrorReserveUsdc;
  if ((await v.balances()).quote < need) return false;
  const mk = await openMirrorHeld(undefined, true).catch((e) => { log("desk", `No price question to mirror: ${short(e, 100)}`); return null; });
  if (!mk) return false;
  log("desk", `Opened a price-question mirror, "${mk.name}", so the perp market can second-check the desk. It trades from the next turn.`);
  return true;
}

/** Also follow whoever is buying this market right now, so there are live fills to price. */
async function followActive(mk: MirrorMarket): Promise<string | null> {
  try {
    const from = sourceById(mk.sourceId);
    const w = await from.mostActiveBuyer(mk.source, 6);
    if (!w) return null;
    const label = walletLabel(w);
    addSource({ id: `wallet:${w.wallet}`, type: "wallet", label, url: from.walletUrl(w.wallet), evidence: 5, promo: false, promoReasons: [], addedAt: Date.now(), marketPda: mk.pda });
    return label;
  } catch (e) { log("scout", `Could not find an active wallet: ${(e as Error).message}`); return null; }
}

export async function followActiveWallet(marketPda: string) {
  const d = load();
  const mk = d.markets.find((m) => m.pda === marketPda) ?? d.markets[0];
  if (!mk) throw new Error("no mirror market");
  const before = d.sources.length;
  const label = await followActive(mk);
  if (d.sources.length > before) { d.strategy = null; log("desk", `Now following ${label}, the most active buyer of the last 6 hours`); save(); }
  return { followed: label, added: d.sources.length > before };
}

export function addCall(url: string, text: string, marketPda: string) {
  const d = load();
  const day = new Date().toISOString().slice(0, 10);
  if (d.callsToday.day !== day) d.callsToday = { day, n: 0 };
  if (d.callsToday.n >= 40 || d.pendingCalls.length >= 5) throw new Error(msg("the desk has taken enough calls for now: try later"));
  if (!d.markets.some((m) => m.pda === marketPda)) throw new Error(msg("unknown market"));
  d.callsToday.n += 1;
  const { id, label, handle } = callAuthor(url);
  const reasons = promoReasons(`${text} ${url}`);
  const existing = d.sources.find((s) => s.id === id);
  if (existing) { if (reasons.length) { existing.promo = true; existing.promoReasons = reasons; } }
  else { d.sources.push({ id, type: "x_call", label, url, evidence: 1, promo: reasons.length > 0, promoReasons: reasons, addedAt: Date.now() }); d.strategy = null; }
  d.pendingCalls.push({ id: `${id}:${Date.now()}`, url, text, marketPda, addedAt: Date.now() });
  log("desk", `Call from @${handle} queued for the Scout`);
  save();
}

/**
 * What is already committed, for the caps. Read from the ledger of confirmed buys, never from the receipt list:
 * receipts are a bounded display window, and a buy must keep counting after its receipt scrolls out of it.
 */
function book(d: ReturnType<typeof load>, s: Signal, bankroll: number, marks: Map<string, number>): Book {
  const today = d.ledger.filter((e) => Date.now() - e.ts < DAY);
  const sum = (es: LedgerEntry[]) => es.reduce((a, e) => a + e.usdc, 0);
  const pnlToday = today.reduce((a, e) => {
    const pYes = marks.get(e.marketPda);
    if (pYes == null) return a;
    return a + e.shares * (e.side === "yes" ? pYes : 1 - pYes) - e.usdc;
  }, 0);
  const recent = d.receipts.slice(-10).filter((r) => r.inferenceUsd > 0);
  return {
    bankrollUsdc: bankroll, killSwitch: d.killSwitch,
    spentMarket: sum(d.ledger.filter((e) => e.marketPda === s.marketPda)),
    spentSource: sum(d.ledger.filter((e) => e.sourceId === s.sourceId)),
    spentToday: sum(today), lossToday: Math.max(-pnlToday, 0),
    inferenceUsdEst: !llmLive() ? 0 : recent.length ? recent.reduce((a, r) => a + r.inferenceUsd, 0) / recent.length : 0.002,
  };
}

/** One signal through Risk → Trader → execution → Auditor. Every path ends in a receipt. */
async function decide(sig: Signal, scoutCost: number, scoutModel: string): Promise<Receipt | null> {
  const d = load();
  const mk = d.markets.find((m) => m.pda === sig.marketPda)!;
  const v = venue();
  bust("mk:");
  const [acct] = await v.readMarkets([mk.pda]);
  if (!acct) throw new Error("mirror market account not found");
  const bal = await wallet();
  const marks = new Map<string, number>();
  for (const m of d.markets) { try { marks.set(m.pda, (await pmQuote(m)).pYes); } catch { /* mark unavailable */ } }
  // The Strategist's version, with whatever the desk learned about this source on top (inside the rails).
  const eff = effective(d.strategy!, d.learned, sig.sourceId);
  // Second opinion: on a price question, the chance the perp market implies goes with the signal (and its receipt).
  if (!sig.perp) {
    const pv = await perpView(mk.source.question || mk.name, Date.parse(mk.source.endDate) || mk.endTs * 1000, sig.pSource);
    if (pv) sig.perp = { perpYes: Number(pv.perpYes.toFixed(4)), asset: pv.asset, venue: pv.venue, spot: pv.spot, vol: Number(pv.vol.toFixed(4)) };
  }
  const risk = assess(sig, viewOf(acct), eff.strategy, book(d, sig, bal.usdc, marks));
  log("risk", `${risk.verdict} · ${risk.reason}`);

  // Nothing changed since the last no on this market (caps still full, or the same prices and the same gate): count
  // it, don't write and anchor the same receipt again.
  const capped = repeatOf(d.receipts, d.ledger, sig, risk);
  const same = capped ?? unchangedNo(d.receipts, d.ledger, sig, risk);
  if (same) {
    const c = d.capRepeats[same.id] ?? { skipped: 0, lastAt: 0 };
    d.capRepeats[same.id] = { skipped: c.skipped + 1, lastAt: Date.now() };
    for (const [id, x] of Object.entries(d.capRepeats)) if (Date.now() - x.lastAt > 48 * 3_600_000) delete d.capRepeats[id];
    if (!d.signalsSeen.includes(sig.id)) d.signalsSeen.push(sig.id);
    log("risk", `${capped ? "Caps still full on this market" : "Nothing moved on this market"}: same decision as receipt ${same.id}, counted (${c.skipped + 1}) instead of written again`);
    save();
    return null;
  }

  let order: Receipt["order"] = null;
  let ex: Execution | null = null;
  let inference = scoutCost;
  const models: Partial<Record<Role, string>> = { scout: scoutModel, strategist: d.strategy!.author, risk: "deterministic rails (no model)" };

  if (risk.verdict === "GO" && risk.mandate) {
    const pWin = sig.side === "yes" ? sig.pSource : 1 - sig.pSource;
    const ladder = [1, 0.6, 0.3].map((f) => {
      const usdc = Math.max(Math.floor(risk.mandate!.maxAmountUsdc * f * 100) / 100, 1);
      const avg = usdc / v.quoteBuy(acct, sig.side, usdc).sharesOut;
      return { usdc, avgPrice: Number(avg.toFixed(4)), edgeNet: Number((pWin - avg).toFixed(4)) };
    });
    const t = await decideOrder(sig, eff.strategy, risk, risk.mandate, ladder, { venue: v.description, unit: v.unit });
    order = t.order; inference += t.costUsd; models.trader = t.order.model;
    log("trader", `${order.action === "execute" ? `Order: ${order.amountUsdc} ${v.unit} on ${sig.side.toUpperCase()}, ${order.slippageBps} bps slippage` : "Passed"} — ${order.rationale}`);
    if (order.action === "execute") {
      // Re-read and re-quote right before signing: the mandate is checked against the real price.
      const [fresh] = await v.readMarkets([mk.pda]);
      const m2 = fresh ?? acct;
      const pBefore = m2.price;
      const q = v.quoteBuy(m2, sig.side, order.amountUsdc);
      const shares = q.sharesOut;
      const avg = order.amountUsdc / shares;
      ex = { mode: risk.mandate.paperOnly ? "paper" : "onchain", amountInUsdc: order.amountUsdc, sharesOut: shares, avgPrice: avg, feeUsdc: q.fee, pBefore, pAfter: pBefore };
      // The mandate's price limit, as shares: fewer than this for the amount paid would mean a price above the limit.
      const mandateMinShares = order.amountUsdc / risk.mandate.maxAvgPrice;
      if (Math.floor(Date.now() / 1000) > risk.mandate.expiresAt) ex.error = "mandate expired before execution";
      else if (avg > risk.mandate.maxAvgPrice || shares < mandateMinShares) ex.error = `price moved: ${(avg * 100).toFixed(1)}c is above the mandate limit ${(risk.mandate.maxAvgPrice * 100).toFixed(1)}c — order not sent`;
      else if (ex.mode === "onchain") {
        if (!writerOk()) ex.error = "the desk cannot be sure its state is being saved: order not sent";
        else {
          // The venue enforces the larger of the two floors on-chain, so the real fill cannot cost more than the mandate allows.
          ex.minSharesOut = Math.ceil(Math.max(mandateMinShares, shares * (1 - order.slippageBps / 10_000)) * 1e6 - 1e-6) / 1e6;
          let tx: string | null = null;
          try { tx = await v.buy(m2, q, order.slippageBps, mandateMinShares); }
          catch (e) { ex.error = short(e, 180); log("trader", `Execution failed: ${ex.error}`); }
          if (tx) {
            // Confirmed. From here on nothing may turn this into a failure: whatever goes wrong next is a warning on a real fill.
            ex.tx = tx;
            ex.pAfter = q.priceAfter;
            bust("mk:"); bust("bal");
            log("trader", `Executed on ${v.name} ${v.network}: ${tx.slice(0, 12)}…`);
            const warn = (text: string) => { ex!.warning = ex!.warning ? `${ex!.warning}; ${text}` : text; log("trader", `Warning after the fill: ${text}`); };
            // Ledger first, and into the shared store now: the Auditor and the anchor are slow, and the caps must already know.
            try { await recordFill({ ts: Date.now(), marketPda: mk.pda, sourceId: sig.sourceId, side: sig.side, usdc: order.amountUsdc, shares, tx, signalId: sig.id }); }
            catch (e) { warn(`the fill is in the ledger but could not be saved to the store yet (${short(e, 60)})`); }
            try {
              const [after] = await v.readMarkets([mk.pda]);
              if (after) ex.pAfter = after.price; else warn("the market could not be read back after the buy: pAfter is the quoted price");
            } catch { warn("the market could not be read back after the buy: pAfter is the quoted price"); }
          }
        }
      }
    }
  }

  const check = withinMandate(risk, order, ex);
  const audit = await writeNote(sig, risk, order, ex, check);
  inference += audit.costUsd; models.auditor = audit.model;
  const outcome = outcomeOf(risk, order, ex);
  const body: Omit<Receipt, "root" | "anchor"> = {
    id: `r${d.turn}-${++d.receiptSeq}`, turn: d.turn, ts: Date.now(), outcome, headline: headlineOf(outcome, sig, risk, order, ex, v.unit),
    signal: sig, strategyVersion: d.strategy!.version, risk, order, execution: ex, inferenceUsd: Number(inference.toFixed(6)), models, note: audit.note,
    ...(eff.lessonId ? { lessons: [eff.lessonId] } : {}),
  };
  const receipt: Receipt = { ...body, root: receiptRoot(body as unknown as Record<string, unknown>), anchor: null };
  try {
    receipt.anchor = { tx: await anchor().anchor(`perkos-agent:v1:${outcome}:${receipt.root}`), network: anchor().network };
    bust("bal");
  } catch (e) { receipt.anchor = { error: (e as Error).message.split("\n")[0].slice(0, 140) }; }
  d.inferenceUsdTotal += inference;
  d.receipts.push(receipt);
  if (!d.signalsSeen.includes(sig.id)) d.signalsSeen.push(sig.id);
  const filled = ex?.tx ? d.ledger.find((e) => e.tx === ex!.tx) : undefined;
  if (filled) filled.receiptId = receipt.id;
  log("auditor", `Receipt ${receipt.id} · ${outcome} · root ${receipt.root.slice(0, 10)}…${receipt.anchor?.tx ? ` anchored on ${anchor().network}` : " (not anchored)"}`);
  save();
  // Each finished decision reaches the store on its own, not only when the whole turn ends.
  try { await flush(); } catch (e) { log("desk", `Could not save after receipt ${receipt.id}: ${short(e, 80)}. No further orders this turn.`); }
  return receipt;
}

export async function runTurn(): Promise<{ turn: number; receipts: number }> {
  return withLock(async () => {
    const d = load();
    if (!d.markets.length) throw new Error("no mirror market yet: open one first");
    if (Date.now() - d.lastTurnAt < 20_000) throw new Error("the desk just ran a turn: wait a few seconds");
    d.lastTurnAt = Date.now();
    d.turn += 1;
    const before = d.receipts.length;
    log("desk", `Turn ${d.turn} started`);
    bust("mk:"); bust("pm:");
    const v = venue();
    const accts = await v.readMarkets(d.markets.map((m) => m.pda));
    // A full desk only says no. Opening a market takes most of a turn's time budget, so a turn that rotates stops here.
    let rotated = false;
    try { rotated = await rotateIfFull(accts); } catch (e) { log("desk", `Could not open the next mirror: ${short(e, 120)}`); }
    if (!rotated) { try { rotated = await ensurePriceMirrors(accts); } catch (e) { log("desk", `Could not open a price mirror: ${short(e, 120)}`); } }
    if (rotated) { log("desk", `Turn ${d.turn} finished: opened a mirror, no decisions`); save(); return { turn: d.turn, receipts: 0 }; }
    const seen = new Set(d.signalsSeen);
    const pNow = new Map<string, number>();
    const queue: { sig: Signal; cost: number; model: string }[] = [];

    // Markets are read in parallel so a desk with many mirrors still fits the turn's time budget.
    // A followed wallet is only read on the mirror it was picked for (older ones: the mirrors that existed when it was added).
    // Executable reference on Solana (evidence for the receipt): a few lookups a turn, the stalest first.
    const ref = execRef();
    let refBudget = 4;
    const refFor = async (mk: MirrorMarket, moved: boolean) => {
      const old = d.execQuotes[mk.pda];
      if (refBudget <= 0 || (!moved && old && Date.now() - old.at < 15 * 60_000)) return old && Date.now() - old.at < 15 * 60_000 ? old : undefined;
      refBudget -= 1;
      try { const q = await ref.quote(mk.sourceId, mk.source.id); if (q) d.execQuotes[mk.pda] = q; return q ?? undefined; } catch { return undefined; }
    };
    const readsWallet = (src: Source, mk: MirrorMarket) => (src.marketPda ? src.marketPda === mk.pda : mk.createdAt <= src.addedAt + 3_600_000);
    await Promise.all(d.markets.map(async (mk, i) => {
      const acct = accts[i];
      if (!acct) return;
      const pAmm = acct.price;
      // Each mirror is read through the adapter it was opened with; a mirror whose source has no adapter here is skipped, loudly.
      let src0: MarketSource;
      let pm: SourceQuote;
      try { src0 = sourceById(mk.sourceId); pm = await src0.market(mk.source.id); }
      catch (e) { log("scout", `Source read failed for "${mk.name.slice(0, 32)}…": ${short(e)}`); return; }
      pNow.set(mk.pda, pm.pYes);
      for (const src of d.sources) {
        try {
          if (src.type === "market_prob" && src.id === `${mk.sourceId}:${mk.source.id}`) {
            const last = d.lastCheck[src.id + mk.pda];
            const moved = !last || Math.abs(last.pSource - pm.pYes) > 0.004 || Math.abs(last.pAmm - pAmm) > 0.004;
            const sq = await refFor(mk, moved);
            if (moved) { const sig = marketProbSignal(src0, mk, src, pm, pAmm); if (sq) sig.solanaQuote = sq; queue.push({ sig, cost: 0, model: "deterministic reader" }); }
            else log("scout", `No change on "${mk.name.slice(0, 32)}…" (${src0.name} ${(pm.pYes * 100).toFixed(1)}%, ${v.name} ${(pAmm * 100).toFixed(1)}%)`);
            d.lastCheck[src.id + mk.pda] = { pSource: pm.pYes, pAmm, verdict: "", at: Date.now() };
          } else if (src.type === "wallet" && readsWallet(src, mk)) {
            for (const sig of await walletSignals(src0, mk, src, seen)) queue.push({ sig, cost: 0, model: "deterministic reader" });
          }
        } catch (e) { log("scout", `Source ${src.label} failed: ${(e as Error).message}`); }
      }
      for (const call of d.pendingCalls.filter((c) => c.marketPda === mk.pda)) {
        const src = d.sources.find((s) => call.id.startsWith(s.id + ":"));
        if (!src) continue;
        const r = await callSignal(src0, call, mk, src, pm);
        d.inferenceUsdTotal += r.signal ? 0 : r.costUsd;
        if (r.signal) queue.push({ sig: r.signal, cost: r.costUsd, model: r.model });
        else log("scout", `Call from ${src.label} has no clear side: nothing to copy${r.judged ? ` (judge: ${r.judged.side} p ${r.judged.pSide.toFixed(2)}, on topic p ${r.judged.pOnTopic.toFixed(2)})` : ""}`);
      }
      d.pendingCalls = d.pendingCalls.filter((c) => c.marketPda !== mk.pda);
    }));
    log("scout", `${queue.length} signal${queue.length === 1 ? "" : "s"} structured`);

    if (!d.strategy || d.turn % 12 === 0) {
      const { strategy, costUsd } = await writeStrategy(d.strategy, d.sources, briefs(), { venue: v.description });
      d.strategy = strategy; d.inferenceUsdTotal += costUsd;
      log("strategist", `Strategy v${strategy.version}: net edge ≥ ${(strategy.minEdgeBps / 100).toFixed(1)} pts, ${strategy.kellyFraction.toFixed(2)}× Kelly`);
    }
    for (const q of queue) {
      try { await decide(q.sig, q.cost, q.model); } catch (e) { log("desk", `Decision failed: ${(e as Error).message.slice(0, 160)}`); }
    }
    try { await reinvestFees(accts); } catch (e) { log("desk", `Copy fees not put back into the pools this turn: ${short(e, 120)}`); }
    if (learningOn()) await learn(pNow);
    // The paper perps rule is retired (10 Dec): graded 24 h after each call, its "would copy" calls lost about 100 bps
    // after costs. No new calls are made; the ones still pending are graded so the report card is complete. The perp
    // market still serves as a second opinion on price questions (lib/two-markets.ts).
    if (PERP_CALLS_ON) { if (perpsOn()) { try { await perpsTurn(); } catch (e) { log("risk", `Perps (paper) skipped: ${short(e, 100)}`); } } }
    else { try { const d1 = load(); await gradePerpCalls(d1, []); save(); } catch (e) { log("risk", `Perps grading skipped: ${short(e, 100)}`); } }
    log("desk", `Turn ${d.turn} finished: ${d.receipts.length - before} receipt(s)`);
    save();
    return { turn: d.turn, receipts: d.receipts.length - before };
  });
}

/**
 * The liquidity fund at work: the part of the copy fees owed to each live mirror market goes back into that market's
 * pool as liquidity, once it reaches REINVEST_MIN_USDC. What is owed to a closed market moves to the newest live one.
 * Never more than the desk's wallet holds; never while the kill switch is on. Each deposit is logged with its tx.
 */
async function reinvestFees(accts: (VenueMarket | null)[]) {
  const d = load();
  if (d.killSwitch) return;
  const f = d.liquidityFund;
  const live = d.markets.filter((_, i) => accts[i] && !accts[i]!.resolved && !accts[i]!.expired).map((m) => m.pda);
  reassignClosed(f, live);
  if (owedTotal(f) < REINVEST_MIN_USDC) return;
  const v = venue();
  const { quote } = await v.balances();
  for (const p of reinvestPlan(f, new Set(live), quote)) {
    const name = d.markets.find((m) => m.pda === p.marketPda)?.name ?? p.marketPda.slice(0, 6);
    const tx = await v.addLiquidity(p.marketPda, p.usdc);
    recordDeposit(f, p.marketPda, p.usdc, tx);
    bust("bal");
    log("desk", `Put ${p.usdc.toFixed(2)} ${v.unit} of copy fees back into the pool of "${name.slice(0, 48)}" (liquidity fund, tx ${tx.slice(0, 8)}…)`);
  }
}

/**
 * Paper perps. Read the watched markets, run the Funding Gate, and write a receipt when a market's verdict changes
 * or an hour has passed since its last one (at most 4 a turn, stalest first). Nothing is ever traded.
 */
/** Paper perps calls: retired on 10 Dec 2026 after the public grading (see PerpsRecord). Set PERP_CALLS=on to make them again. */
const PERP_CALLS_ON = (process.env.PERP_CALLS || "off").toLowerCase() === "on";

async function perpsTurn() {
  const d = load();
  const { rows, failed } = await readPerps();
  d.perps = { at: Date.now(), rows, failed };
  const lastFor = (k: string) => [...d.perpReceipts].reverse().find((r) => `${r.quote.venue}:${r.quote.symbol}` === k);
  const due = rows.map((r) => ({ r, last: lastFor(`${r.quote.venue}:${r.quote.symbol}`) }))
    .filter(({ r, last }) => !last || last.verdict.verdict !== r.verdict.verdict || Date.now() - last.ts > 3600_000)
    .sort((a, b) => (a.last?.ts ?? 0) - (b.last?.ts ?? 0)).slice(0, 4);
  const made: PerpReceipt[] = [];
  for (const { r } of due) {
    const body = { id: `p${d.turn}-${++d.perpSeq}`, kind: "perp" as const, turn: d.turn, ts: Date.now(), quote: r.quote, verdict: r.verdict,
      assumptions: { kappa: PERP_GATE.kappa, holdHours: PERP_GATE.holdHours, slippageBps: PERP_GATE.slippageBps, bufferBps: PERP_GATE.bufferBps, maxAgainstApr: PERP_GATE.maxAgainstApr } };
    made.push({ ...body, root: receiptRoot(body as unknown as Record<string, unknown>), anchor: null });
  }
  await Promise.all(made.map(async (p) => {
    try { p.anchor = { tx: await anchor().anchor(`perkos-agent:v1:PERP:${p.root}`), network: anchor().network }; } catch (e) { p.anchor = { error: short(e, 120) }; }
  }));
  d.perpReceipts.push(...made);
  if (d.perpReceipts.length > 200) d.perpReceipts = d.perpReceipts.slice(-200);
  await gradePerpCalls(d, made);
  if (made.length) { bust("bal"); log("risk", `Perps (paper): ${made.map((p) => `${p.quote.venue} ${p.quote.symbol} ${p.verdict.verdict === "paper_copy" ? "would copy" : "let go"}`).join(", ")}${failed.length ? ` · unreachable: ${failed.join(", ")}` : ""}`); }
  save();
}

/**
 * Keep every paper call in compact form (the full receipts only last about a day) and grade the ones whose hold is
 * over with the price at that moment, from the venue's public hourly candles. A grade failing to load waits for the
 * next turn.
 */
async function gradePerpCalls(d: ReturnType<typeof load>, made: PerpReceipt[]) {
  const calls = (d.perpCalls ??= []);
  const have = new Set(calls.map((c) => c.id));
  for (const p of [...d.perpReceipts.filter((x) => !have.has(x.id)), ...made.filter((x) => !have.has(x.id))]) {
    if (have.has(p.id)) continue;
    have.add(p.id);
    calls.push({ id: p.id, ts: p.ts, venue: p.quote.venue, symbol: p.quote.symbol, side: p.verdict.side, verdict: p.verdict.verdict, mark: p.quote.mark,
      feesBps: p.verdict.feesBps, fundingBps: p.verdict.fundingBps, holdHours: p.assumptions?.holdHours ?? PERP_GATE.holdHours });
  }
  calls.sort((a, b) => a.ts - b.ts);
  const pending = duePerps(calls);
  const bySymbol = new Map<string, typeof pending>();
  for (const c of pending) bySymbol.set(c.symbol, [...(bySymbol.get(c.symbol) ?? []), c]);
  let n = 0;
  for (const [symbol, cs] of bySymbol) {
    try {
      const candles = await pacificaHourly(symbol, Math.min(...cs.map((c) => c.ts)) + 3_600_000);
      for (const c of cs) {
        const exit = perpPriceAt(candles, c.ts + c.holdHours * 3_600_000);
        if (exit == null) continue;
        calls[calls.indexOf(c)] = gradePerp(c, exit); n++;
      }
    } catch (e) { log("risk", `Perps grading: ${symbol} prices unavailable (${short(e, 80)})`); }
  }
  if (calls.length > 3000) d.perpCalls = calls.slice(-3000);
  if (n) log("risk", `Perps (paper): graded ${n} call${n === 1 ? "" : "s"} after their ${PERP_GATE.holdHours} h hold`);
}

/** Autolearning step: read the desk's own receipts, move at most one bounded setting per source, anchor each lesson. */
async function learn(pNow: Map<string, number>) {
  const d = load();
  let drafts: ReturnType<typeof proposeLessons> = [];
  try { drafts = proposeLessons(d, pNow); } catch (e) { log("strategist", `Learning skipped: ${short(e, 100)}`); return; }
  for (const draft of drafts) {
    const lesson = applyLesson(d, draft);
    const label = d.sources.find((x) => x.id === lesson.sourceId)?.label ?? lesson.sourceId;
    try { lesson.anchor = { tx: await anchor().anchor(`perkos-agent:v1:LESSON:${lesson.root}`), network: anchor().network }; bust("bal"); }
    catch (e) { lesson.anchor = { error: short(e, 140) }; }
    const what = lesson.changes.map((c) => `${c.field} ${c.from} → ${c.to}`).join(", ");
    log("strategist", `Lesson ${lesson.id} · ${lesson.kind} ${label}: ${what} · root ${lesson.root.slice(0, 10)}…${lesson.anchor?.tx ? ` anchored on ${anchor().network}` : " (not anchored)"}`);
    save();
  }
}

/** Per-source record: what the source's price would have made vs what copying it actually made. */
function briefs(marks?: Map<string, number>): SourceBrief[] {
  const d = load();
  return d.sources.map((s) => {
    const rs = d.receipts.filter((r) => r.signal.sourceId === s.id);
    let copyPnl = 0, sourcePnl = 0;
    for (const r of rs) {
      const ex = r.execution;
      if (!ex || ex.error) continue;
      const pYes = marks?.get(r.signal.marketPda);
      if (pYes == null) continue;
      const mark = r.signal.side === "yes" ? pYes : 1 - pYes;
      const srcPrice = r.signal.side === "yes" ? r.signal.pSource : 1 - r.signal.pSource;
      const entry = r.signal.sourceType === "market_prob" ? ex.pBefore && (r.signal.side === "yes" ? ex.pBefore : 1 - ex.pBefore) : srcPrice;
      copyPnl += ex.sharesOut * mark - ex.amountInUsdc;
      sourcePnl += entry > 0 ? (ex.amountInUsdc / entry) * mark - ex.amountInUsdc : 0;
    }
    return { id: s.id, type: s.type, label: s.label, evidence: s.evidence, promo: s.promo, signals: rs.length,
      // Real buys from the ledger (all time, so a source's history doesn't vanish with the 150-receipt window); paper
      // copies and noes from the receipts still in the window. Counted apart: a paper copy is not a buy.
      copied: d.ledger.filter((e) => e.sourceId === s.id).length, paper: rs.filter((r) => r.outcome === "PAPER").length, refused: rs.filter((r) => r.outcome === "NOT_COPIED").length,
      copyPnl: Number(copyPnl.toFixed(2)), sourcePnl: Number(sourcePnl.toFixed(2)) };
  });
}

/**
 * Once an hour (driven by the turn cron), write down each public strategy's forward result as it stands: the
 * templates and every published strategy. These points are the library's curves. Nothing is back-filled: an hour
 * that was not recorded has no point. Visitors' own practices are not recorded here.
 */
export async function recordHistory(): Promise<{ recorded: boolean; strategies?: number }> {
  if (!shouldRecord(load().history, Date.now())) return { recorded: false };
  const d0 = load();
  const marks = new Map<string, number>();
  for (const m of d0.markets) { try { marks.set(m.pda, (await pmQuote(m)).pYes); } catch { /* mark unavailable: that market's trades stay unpriced */ } }
  return withLock(async () => {
    const d = load(), now = Date.now();
    if (!shouldRecord(d.history, now)) return { recorded: false };
    const rows = [
      ...TEMPLATES.map((t) => ({ who: `template:${t.id}`, kind: "template" as const, template: t.id, name: t.name, since: TEMPLATES_SINCE, stakeUsdc: 5 })),
      ...Object.values(d.strategies).filter((s) => s.publishedAt).map((s) => ({ who: `strategy:${s.id}`, kind: "strategy" as const, template: `strategy:${s.id}`, name: s.name, since: s.createdAt, stakeUsdc: 5, rules: s.rules })),
    ];
    const b = board(rows, { receipts: forRecords(d), pSourceNow: marks, feeBps: feeConfig().bps, now, exitNow: await exitFn(d) });
    const v: Record<string, [number, number, number]> = {};
    for (const r of [...b.ranked, ...b.early]) if (r.result.priced > 0) v[r.who] = [r.result.pnl, r.result.invested, r.result.priced];
    addPoint(d, { at: now, v });
    save();
    return { recorded: true, strategies: Object.keys(v).length };
  }, 25_000);
}

export async function snapshot() {
  const d = load();
  const warnings: string[] = [];
  let bal = { address: "", sol: 0, usdc: 0 };
  try { bal = await wallet(); } catch (e) { warnings.push(`wallet: ${(e as Error).message.slice(0, 100)}`); }
  const v = venue(), src = source(), anc = anchor();
  const withLinks = (r: Receipt) => ({ ...r, copiedBy: d.visitorTrades.filter((t) => t.copyOf === r.id).length, txUrl: r.execution?.tx ? v.txUrl(r.execution.tx) : null, anchorUrl: r.anchor?.tx ? anc.url(r.anchor.tx) : null });
  let accts: (VenueMarket | null)[] = [];
  try { accts = await chain(d.markets.map((m) => m.pda)); } catch (e) { warnings.push(`${v.network} RPC: ${(e as Error).message.slice(0, 100)}`); }
  const marks = new Map<string, number>();
  const markets = await Promise.all(d.markets.map(async (mk, i) => {
    let from: MarketSource | null = null;
    try { from = sourceById(mk.sourceId); } catch (e) { warnings.push(short(e)); }
    let pm: SourceQuote | null = null;
    if (from) { try { pm = await pmQuote(mk); marks.set(mk.pda, pm.pYes); } catch { warnings.push(`${from.name} quote unavailable`); } }
    const st = accts[i];
    const sourceUrl = from ? from.marketUrl(mk.source) : "", venueUrl = v.marketUrl({ ref: mk.pda, marketId: mk.marketId });
    // Two markets, one question: for a price question, the chance the perp market implies (null for anything else).
    const perp = await perpView(mk.source.question || mk.name, Date.parse(mk.source.endDate) || mk.endTs * 1000, pm?.pYes ?? null);
    return { ...mk, polymarket: mk.polymarket ?? mk.source, pAmm: st?.price ?? null, secondsLeft: st?.secondsLeft ?? null, pSource: pm?.pYes ?? null, volume24h: pm?.volume24h ?? null,
      sourceUrl, sourceName: from?.name ?? mk.sourceId, venueUrl, venueName: v.name,
      polymarketUrl: sourceUrl, ammUrl: venueUrl, explorer: v.accountUrl(mk.pda), solana: d.execQuotes[mk.pda] ?? null, perp };
  }));
  const live = llmLive();
  const fleet: FleetStatus[] = ([
    ["scout", MODELS.scout, false], ["strategist", MODELS.strategist, false], ["risk", "deterministic rails (no model)", false], ["trader", MODELS.trader, true], ["auditor", MODELS.auditor, false],
  ] as [Role, string, boolean][]).map(([role, model, spends]) => ({ role, model, live: role === "risk" ? true : live, lastAction: d.fleet[role].lastAction, lastAt: d.fleet[role].lastAt, spendsFunds: spends }));
  const b = briefs(marks);
  const j = judge();
  const venueMarks = new Map<string, number>();
  d.markets.forEach((mk, i) => { const p = accts[i]?.price; if (p != null) venueMarks.set(mk.pda, p); });
  // The record values buys at what selling them back into the pool would pay now (fees included), not at the crowd's price.
  const exitUsdc = (pda: string, side: "yes" | "no", shares: number) => {
    const i = d.markets.findIndex((m) => m.pda === pda), a = i >= 0 ? accts[i] : null;
    return a && v.quoteSell ? v.quoteSell(a, side, shares) : null;
  };
  const rec = trackRecord(d.receipts, d.ledger, marks, exitUsdc);
  const all = forRecords(d);
  const letGoCases = new Set(all.filter((r) => r.outcome === "NOT_COPIED").map((r) => `${r.signal.marketPda}|${r.signal.side}|${r.risk.pAmm == null ? "-" : r.risk.pAmm.toFixed(3)}`)).size;
  const day = dailyReset(d.ledger, RAILS.maxDailySpendUsdc);
  const repeats = Object.entries(d.capRepeats).filter(([, x]) => Date.now() - x.lastAt < 24 * 3_600_000);
  const fee = feeConfig();
  const paid = d.visitorTrades.filter((t) => (t.fee ?? 0) > 0);
  const decided = d.receipts.length;
  // Practice ranking: the public templates (since their fixed start) and every member's practice (since they began).
  const practiceRows = [
    ...TEMPLATES.map((t) => ({ who: `template:${t.id}`, kind: "template" as const, template: t.id, name: t.name, since: TEMPLATES_SINCE, stakeUsdc: 5 })),
    ...Object.entries(d.members).flatMap(([w, m]) => {
      const r = m.practice ? rulesFor(d, m.practice.template, w) : null;
      return m.practice && r ? [{ who: w, kind: "member" as const, template: m.practice.template, name: r.name, since: m.practice.since, stakeUsdc: m.practice.stakeUsdc, rules: r.rules }] : [];
    }),
    // Published strategies, on their own record since they were created.
    ...Object.values(d.strategies).filter((s) => s.publishedAt).map((s) => ({ who: `strategy:${s.id}`, kind: "strategy" as const, template: `strategy:${s.id}`,
      name: `${s.name} by ${d.profiles[s.owner]?.name ?? s.owner.slice(0, 4)}`, since: s.createdAt, stakeUsdc: 5, rules: s.rules })),
  ];
  // Practice and strategies are valued like the desk's record: at what selling back into the pool would pay now.
  const ranking = board(practiceRows, { receipts: forRecords(d), pSourceNow: marks, feeBps: fee.bps, exitNow: exitUsdc });
  const market = marketplace(d, { marks, feeBps: fee.bps, exitNow: exitUsdc });
  // The strategy library: the same rows, with public rules only (a paid strategy's rules and recent picks stay hidden).
  const library = libraryRows([...ranking.ranked, ...ranking.early], market).slice(0, 60)
    .map((r) => ({ ...r, result: { ...r.result, recent: r.kind === "template" ? r.result.recent.slice(0, 3) : [] }, curve: r.kind === "member" ? [] : curveOf(d.history, r.id) }));
  const slim = (rows: typeof ranking.ranked) => rows.slice(0, 20).map(({ rules: _rules, ...r }) => ({ ...r, result: { ...r.result, recent: r.kind === "template" ? r.result.recent.slice(0, 3) : [] } }));
  return {
    brand: BRAND, network: v.network, venue: { id: v.id, name: v.name, network: v.network, unit: v.unit }, source: { id: src.id, name: src.name }, anchor: { id: anc.id, name: anc.name, network: anc.network },
    adminOpen: adminOpen(), adminConfigured: Boolean(process.env.ADMIN_TOKEN), store: { id: stateStore().id, shared: remote() }, readOnly: readOnly(), llmLive: live, turn: d.turn, lastTurnAt: d.lastTurnAt ?? null, turnEveryMs: 5 * 60_000, servedAt: Date.now(), killSwitch: d.killSwitch, wallet: { ...bal, explorer: bal.address ? v.accountUrl(bal.address) : "" },
    rails: RAILS, markets, fleet, strategy: d.strategy,
    sources: d.sources.map((s) => {
      const set = d.strategy ? effective(d.strategy, d.learned, s.id).strategy.sources[s.id] : undefined;
      return { ...s, score: b.find((x) => x.id === s.id)!, mode: set?.mode ?? "pending", why: d.strategy?.sources[s.id]?.why ?? "",
        minEdgeBps: set ? (set.minEdgeBps ?? d.strategy!.minEdgeBps) : null, weight: set?.weight ?? null, learned: d.learned[s.id] ?? null };
    }),
    judge: { id: j.id, name: j.name, live: j.live() },
    perps: d.perps ? { at: d.perps.at, failed: d.perps.failed, rows: d.perps.rows, record: perpRecord(d.perpCalls ?? []), retired: !PERP_CALLS_ON,
      receipts: d.perpReceipts.slice(-30).reverse().map((p) => ({ ...p, anchorUrl: p.anchor?.tx ? anc.url(p.anchor.tx) : null })) } : null,
    learning: { on: learningOn(), total: d.lessons.length,
      lessons: d.lessons.slice(-20).reverse().map((l) => ({ ...l, sourceLabel: d.sources.find((x) => x.id === l.sourceId)?.label ?? l.sourceId, anchorUrl: l.anchor?.tx ? anc.url(l.anchor.tx) : null })) },
    receipts: d.receipts.slice(-60).reverse().map(withLinks),
    // The decisions that reached the Trader (bought, paper or failed), from everything still stored: the decision graph
    // shows them even when they are older than the latest 60. `stored` says how far back that goes.
    trades: d.receipts.filter((r) => r.outcome !== "NOT_COPIED").slice(-20).reverse().map(withLinks),
    stored: { receipts: d.receipts.length, since: d.receipts[0]?.ts ?? null },
    // All time (window plus archive), so the numbers never go down as old receipts leave the window. `cases` counts a
    // no once per market, side and pool price: the desk re-checks a frozen pool every turn and writes the same no again.
    totals: { receipts: all.length, copied: d.ledger.length, paper: all.filter((r) => r.outcome === "PAPER").length,
      refused: all.filter((r) => r.outcome === "NOT_COPIED").length, failed: all.filter((r) => r.outcome === "FAILED").length,
      cases: { letGo: letGoCases, all: letGoCases + d.ledger.length + all.filter((r) => r.outcome === "PAPER" || r.outcome === "FAILED").length }, visitorTrades: d.visitorTrades.length, visitors: new Set(d.visitorTrades.map((v) => v.wallet)).size, spentUsdc: Number(d.ledger.reduce((a, e) => a + e.usdc, 0).toFixed(2)), ledgerEntries: d.ledger.length, inferenceUsd: Number(d.inferenceUsdTotal.toFixed(5)) },
    // Confirmed buys, newest first: the record the spending caps are computed from.
    // How Miokuri earns and what a decision costs it, in the open: test money on devnet.
    economics: {
      feeBps: fee.bps, feeWallet: fee.wallet, feeAccountUrl: v.accountUrl(fee.wallet),
      feesCollected: Number(paid.reduce((a, t) => a + (t.fee ?? 0), 0).toFixed(6)), feeCopies: paid.length,
      copies: d.visitorTrades.filter((t) => t.copyOf).length,
      // The fee's pool part: what came in, what is still owed to the pools, and the latest deposits (with their tx).
      liquidityFund: {
        poolShare: fee.poolShare, wallet: fee.poolWallet || null, received: d.liquidityFund.received, deposited: d.liquidityFund.deposited,
        owed: owedTotal(d.liquidityFund),
        deposits: d.liquidityFund.deposits.slice(-5).reverse().map((x) => ({ ...x, market: d.markets.find((m) => m.pda === x.marketPda)?.name ?? null, url: v.txUrl(x.tx) })),
      },
      aiPerDecision: decided ? Number((d.receipts.reduce((a, r) => a + r.inferenceUsd, 0) / decided).toFixed(5)) : 0,
      sensitivity: feeSensitivity(d.receipts),
    },
    library,
    // Everything a judge or a visitor can check on Solana right now, with the explorer links.
    proof: (() => {
      const volume = Number(d.ledger.reduce((a, e) => a + e.usdc, 0).toFixed(2));
      const copies = d.visitorTrades.filter((t) => t.copyOf);
      const fee = feeConfig();
      return {
        deskTrades: d.ledger.length, deskVolume: volume,
        // pm-AMM's own swap fee on that volume; half of it goes to the market's creator, which is the desk.
        venueFees: Number((volume * v.feeBps / 10_000).toFixed(4)), venueFeeBps: v.feeBps,
        anchored: d.receipts.filter((r) => r.anchor?.tx).length,
        copies: copies.length, copyWallets: new Set(copies.map((t) => t.wallet)).size, copyVolume: Number(copies.reduce((a, t) => a + t.usdc, 0).toFixed(2)),
        links: {
          desk: bal.address ? v.accountUrl(bal.address) : null,
          markets: d.markets.slice(-3).reverse().map((m) => ({ name: m.name, url: v.accountUrl(m.pda) })),
          fee: fee.wallet ? v.accountUrl(fee.wallet) : null,
          fund: fee.poolWallet ? v.accountUrl(fee.poolWallet) : null,
          program: v.accountUrl(SOLANA.programId),
        },
      };
    })(),
    market: { strategies: market, creators: Object.keys(d.profiles).length, follows: d.follows.length },
    practice: { templates: TEMPLATES, since: TEMPLATES_SINCE, minTrades: PRACTICE.minTrades, stakes: PRACTICE.stakes, ranked: slim(ranking.ranked), early: slim(ranking.early), members: practiceRows.filter((r) => r.kind === "member").length },
    caps: { dailyCap: RAILS.maxDailySpendUsdc, spentToday: day.spent, full: day.full, resetsAt: day.resetsAt,
      repeats: repeats.reduce((a, [, x]) => a + x.skipped, 0), repeatsOf: Object.fromEntries(repeats.map(([id, x]) => [id, x.skipped])) },
    record: { ...rec, rows: rec.rows.map((x) => ({ ...x, anchorUrl: x.anchorTx ? anc.url(x.anchorTx) : null })) },
    ledger: d.ledger.slice(-40).reverse().map((e) => ({ ...e, txUrl: v.txUrl(e.tx) })),
    events: d.events.slice(-40).reverse(), pendingCalls: d.pendingCalls.length, warnings: [...new Set(warnings)],
  };
}

export function setKillSwitch(on: boolean) { const d = load(); d.killSwitch = on; log("desk", `Kill switch ${on ? "ON: no new funds can move" : "off"}`); save(); }
