import { createHash } from "node:crypto";
import { feeConfig, splitFee } from "./fees";
import { msg } from "./i18n";
import { canonical } from "./receipt";
import { findReceipt, hydrate, load } from "./store";
import { redisFromEnv, type RedisClient } from "./stores/redis";
import { execRef, source, sourceById, venue } from "./wiring";
import type { ExecQuote } from "./ports";
import type { TwoMarkets } from "./implied";
import { perpView } from "./two-markets";
import { copyLimit, fillBook, judgeCopyNow, judgeLink, parsePolymarketLink, type CopyNowVerdict, type LinkVerdict } from "./xray-math";

/**
 * Copy X-ray: "is this still worth copying, right now?"
 *  - copyNow: one of Miokuri's receipts, re-priced on its own market at this moment, against the same copy rule a
 *    copy must respect.
 *  - checkLink: any Polymarket market a visitor pastes, priced for a copier (asks walked, taker fee added) against the
 *    crowd's own price, saved with a SHA-256 so the card can be shared at /x/<id>. Opinion only: Miokuri does not
 *    trade markets it does not mirror.
 * No model is asked: it is arithmetic on public prices.
 */

/** The test amount a receipt is re-priced at (the same default stake a visitor copies with). */
export const XRAY_STAKE = 5;
const KEEP_SECS = 90 * 86_400;

const g = globalThis as unknown as { __xray?: Map<string, { at: number; v: unknown }>; __xrayChecks?: Map<string, string> };
const memo = () => (g.__xray ??= new Map());
async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = memo().get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.v as T;
  const v = await fn();
  memo().set(key, { at: Date.now(), v });
  if (memo().size > 500) for (const [k, x] of memo()) if (Date.now() - x.at > 120_000) memo().delete(k);
  return v;
}

/**
 * Where the same question trades on Solana today (Jupiter Predict fills Polymarket's markets), read-only. Evidence
 * for the person deciding, never part of the verdict, and never allowed to slow the X-ray down.
 */
async function onSolana(sourceId: string, sourceMarketId: string): Promise<ExecQuote | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((r) => { timer = setTimeout(() => r(null), 4_000); });
  try { return await Promise.race([execRef().quote(sourceId, sourceMarketId).catch(() => null), late]); }
  finally { clearTimeout(timer); }
}

export interface CopyNow { solana: ExecQuote | null; perp: TwoMarkets | null; verdict: CopyNowVerdict; allIn: number; cost: number; edge: number | null; stake: number; side: "yes" | "no"; spot: number; crowd: number | null; limit: number | null; bar: number | null; copyFee: number; at: number; /** The most a copier may pay a share (fair − bar), fee included. */ copyLimit: number | null }

/** One receipt, priced now. Null when it cannot be (unknown id, failed trade, market gone or unreadable). */
export async function copyNow(id: string): Promise<CopyNow | null> {
  if (!/^r\d{1,7}-\d{1,9}$/.test(id)) return null;
  await hydrate();
  const d = load();
  const r = await findReceipt(id);
  const mk = r && d.markets.find((m) => m.pda === r.signal.marketPda);
  if (!r || !mk) return null;
  const kind = (r.outcome === "COPIED" || r.outcome === "PAPER") && !r.execution?.error ? "buy" : r.outcome === "NOT_COPIED" ? "no" : null;
  if (!kind) return null;
  const v = venue();
  const [acct] = await cached(`mk:${mk.pda}`, 15_000, () => v.readMarkets([mk.pda])).catch(() => [null]);
  if (!acct) return null;
  const side = r.signal.side;
  const spot = side === "yes" ? acct.price : 1 - acct.price;
  let crowd: number | null = null;
  try {
    const q = await cached(`pm:${mk.sourceId}:${mk.source.id}`, 20_000, () => sourceById(mk.sourceId).market(mk.source.id));
    crowd = side === "yes" ? q.pYes : 1 - q.pYes;
  } catch { /* the crowd's price is a nice-to-have here */ }
  // A copy pays Miokuri's fee out of the amount, exactly as the browser builds it; a "no" is priced as the desk would buy.
  const fee = kind === "buy" ? splitFee(XRAY_STAKE, feeConfig().bps) : { fee: 0, trade: XRAY_STAKE };
  const q = v.quoteBuy(acct, side, fee.trade);
  const barPts = Number(r.risk.gates.find((x) => x.id === "edge")?.detail.match(/needs ([\d.]+) pts/)?.[1] ?? NaN);
  const bar = Number.isFinite(barPts) ? barPts / 100 : null;
  const limit = r.risk.mandate?.maxAvgPrice ?? null;
  // Two markets, one question: for a price question, what the perp market implies for the same thing. Judged like
  // Risk judges: against the lower of the crowd's and the perp's chance for this side.
  const [perp, solana] = await Promise.all([
    perpView(mk.source.question || mk.name, Date.parse(mk.source.endDate) || mk.endTs * 1000, crowd == null ? null : side === "yes" ? crowd : 1 - crowd),
    onSolana(mk.sourceId, mk.source.id),
  ]);
  const perpSide = perp ? (side === "yes" ? perp.perpYes : 1 - perp.perpYes) : null;
  const fair = crowd == null ? null : perpSide == null ? crowd : Math.min(crowd, perpSide);
  const j = judgeCopyNow({ kind, stake: XRAY_STAKE, sharesOut: q.sharesOut, spot, crowd: fair, limit, bar, closed: acct.resolved || acct.expired });
  return { ...j, perp, solana, stake: XRAY_STAKE, side, spot, crowd, limit, bar, copyFee: fee.fee, at: Date.now(), copyLimit: fair == null ? null : copyLimit(fair, bar) };
}

export interface LinkCheck {
  v: 1; at: number; url: string; question: string; side: "yes" | "no"; usdc: number; theirPrice: number | null;
  mid: number; best: number | null; avg: number | null; shares: number; filledUsdc: number; feeUsdc: number; feeRate: number;
  verdict: LinkVerdict; cost: number | null; late: number | null;
  /** Share of the money put in that is gone on entry, against the crowd's price (older checks don't have it). */
  share?: number | null;
  /** Set when Miokuri mirrors this market: its latest decision there. */
  mirror: { pda: string; receiptId: string | null; outcome: string | null; side: "yes" | "no" | null } | null;
  /** For a price question: the chance the perp market implies, saved with the check (older checks don't have it). */
  perp?: TwoMarkets | null;
  /** The same market's prices on Solana at the time of the check (older checks don't have it). */
  solana?: ExecQuote | null;
}

let redis: RedisClient | null | undefined;
const store = () => (redis === undefined ? (redis = redisFromEnv()) : redis);
const local = () => (g.__xrayChecks ??= new Map());

async function save(id: string, body: string) {
  const r = store();
  if (r) { await r.cmd(["SET", `xray:${id}`, body, "EX", KEEP_SECS]); return; }
  const m = local();
  m.set(id, body);
  if (m.size > 500) m.delete(m.keys().next().value!);
}

export async function getCheck(id: string): Promise<{ id: string; root: string; check: LinkCheck } | null> {
  if (!/^[a-f0-9]{12}$/.test(id)) return null;
  const r = store();
  const body = r ? await r.cmd<string>(["GET", `xray:${id}`]).catch(() => null) : local().get(id) ?? null;
  if (!body) return null;
  try { return { id, ...(JSON.parse(body) as { root: string; check: LinkCheck }) }; } catch { return null; }
}

export type LinkResult = { choose: { slug: string; question: string; pYes: number }[]; total: number } | { id: string; root: string; check: LinkCheck };

/** Price a pasted Polymarket link for a copier, save it, and return its id. Asks the visitor to pick when an event holds several markets. */
export async function checkLink(input: { url: string; side: "yes" | "no"; usdc: number; theirPrice?: number | null; market?: string }): Promise<LinkResult> {
  const link = parsePolymarketLink(input.url);
  if (!link) throw new Error(msg("paste a Polymarket market link (polymarket.com/event/…)"));
  const src = source();
  if (!src.fromLink || !src.book) throw new Error(`${src.name} links can't be checked yet`);
  let markets = await cached(`link:${link.event}:${link.market}`, 30_000, () => src.fromLink!(link));
  if (input.market) markets = markets.filter((m) => m.slug === input.market);
  if (!markets.length) throw new Error(msg("no open YES/NO market at that link"));
  // An event can hold dozens of markets: offer the most traded; any other is one paste of its own link away.
  if (markets.length > 1) return { choose: [...markets].sort((x, y) => y.volume24h - x.volume24h).slice(0, 12).map((m) => ({ slug: m.slug, question: m.question, pYes: m.pYes })), total: markets.length };
  const m = markets[0];
  const book = await cached(`book:${m.id}:${input.side}`, 15_000, () => src.book!(m, input.side));
  const fill = fillBook(book.asks, input.usdc, book.fee);
  const mid = input.side === "yes" ? m.pYes : 1 - m.pYes;
  const j = judgeLink({ mid, avg: fill.avg, theirPrice: input.theirPrice ?? null });

  await hydrate();
  const d = load();
  const mk = d.markets.find((x) => x.source.id === m.id || (!!m.conditionId && x.source.conditionId === m.conditionId));
  // The market's latest decision (receipts are oldest first).
  const last = mk ? [...d.receipts].reverse().find((r) => r.signal.marketPda === mk.pda) : undefined;

  const check: LinkCheck = {
    v: 1, at: Date.now(), url: src.marketUrl(m), question: m.question, side: input.side, usdc: input.usdc, theirPrice: input.theirPrice ?? null,
    mid, best: fill.best, avg: fill.avg, shares: fill.shares, filledUsdc: fill.filledUsdc, feeUsdc: fill.feeUsdc, feeRate: book.fee?.rate ?? 0,
    verdict: j.verdict, cost: j.cost, share: j.share, late: j.late,
    perp: await perpView(m.question, Date.parse(m.endDate), m.pYes),
    solana: await onSolana(src.id, m.id),
    mirror: mk ? { pda: mk.pda, receiptId: last?.id ?? null, outcome: last?.outcome ?? null, side: last?.signal.side ?? null } : null,
  };
  const root = createHash("sha256").update(canonical(check)).digest("hex");
  const id = root.slice(0, 12);
  await save(id, JSON.stringify({ root, check }));
  return { id, root, check };
}
