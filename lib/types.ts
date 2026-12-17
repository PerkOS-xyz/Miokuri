import type { SourceMarketRef } from "./ports";

export type SourceType = "market_prob" | "wallet" | "x_call";
export type Side = "yes" | "no";
export type Role = "scout" | "strategist" | "risk" | "trader" | "auditor";

export interface MirrorMarket {
  pda: string;
  marketId: string;
  name: string;
  createdAt: number;
  endTs: number;
  initialPriceBps: number;
  createTx?: string;
  /** Price the mirror was opened at, and when the source showed it. */
  openedAt: { p: number; t: number; note: string };
  /** Which market-source adapter this mirror follows, and the outside market it mirrors. */
  sourceId: string;
  source: SourceMarketRef;
  /** Same value as `source`: the name older clients and older saved state use. */
  polymarket?: SourceMarketRef;
}

/** Evidence ladder: 1 claim · 2 backtest · 3 paper · 4 real money per platform · 5 real money read on-chain. */
export type EvidenceLevel = 1 | 2 | 3 | 4 | 5;

export interface Source {
  id: string;
  type: SourceType;
  label: string;
  url: string;
  evidence: EvidenceLevel;
  promo: boolean;
  promoReasons: string[];
  addedAt: number;
  /** For a followed wallet: the mirror it was picked for. Its fills are only read there. */
  marketPda?: string;
}

export interface Signal {
  id: string;
  sourceId: string;
  sourceType: SourceType;
  marketPda: string;
  side: Side;
  /** YES probability the source implies (for wallet / x_call: the price the source got). */
  pSource: number;
  originalPrice: number;
  originalTs: number;
  capturedAt: number;
  latencySec: number;
  claim: string;
  evidenceUrl: string;
  evidence: EvidenceLevel;
  promo: boolean;
  promoReasons: string[];
  parsedBy: string;
  /** Typed judgment of a pasted call (only when a judge is configured): probabilities, not prose. */
  /** What the same question costs to trade elsewhere on Solana at capture time (evidence, not a gate). */
  solanaQuote?: import("./ports").ExecQuote;
  /**
   * For a price question: the YES chance the perp market implies (its price and 30-day volatility), the second
   * opinion. Risk prices the trade against the lower of the crowd's and the perp's chance for the side it buys.
   */
  perp?: { perpYes: number; asset: string; venue: string; spot: number; vol: number };
  judged?: { by: string; side: "yes" | "no" | "unclear"; pSide: number; pOnTopic: number; pPromo: number;
    /** Which outcome a percentage in the post is the chance of, when the judge is sure of it. */
    statedFor?: "yes" | "no"; pStatedFor?: number };
  hash: string;
}

export interface Strategy {
  version: number;
  createdAt: number;
  author: string;
  minEdgeBps: number;
  kellyFraction: number;
  /** weight scales the Kelly fraction for that source; minEdgeBps, when set, replaces the desk-wide bar for it. */
  sources: Record<string, { mode: "execute" | "paper" | "ignore"; weight: number; why: string; minEdgeBps?: number }>;
  thesis: string;
}

export interface Gate {
  id: "freshness" | "edge" | "sizing" | "exposure" | "mandate";
  label: string;
  pass: boolean;
  detail: string;
}

export interface CostBreakdown {
  /** All in probability points per share (0..1). */
  gapGross: number;
  fee: number;
  priceImpact: number;
  slippageBuffer: number;
  latencyPenalty: number;
  inference: number;
  totalCost: number;
  edgeNet: number;
}

export interface Mandate {
  side: Side;
  maxAmountUsdc: number;
  maxAvgPrice: number;
  expiresAt: number;
  paperOnly: boolean;
}

export interface RiskVerdict {
  verdict: "GO" | "BLOCK";
  gates: Gate[];
  costs: CostBreakdown;
  pAmm: number;
  sizeUsdc: number;
  mandate: Mandate | null;
  reason: string;
}

export interface TraderOrder {
  action: "execute" | "pass";
  amountUsdc: number;
  slippageBps: number;
  rationale: string;
  model: string;
  clamped: string[];
}

export interface Execution {
  mode: "onchain" | "paper";
  tx?: string;
  amountInUsdc: number;
  sharesOut: number;
  avgPrice: number;
  feeUsdc: number;
  pBefore: number;
  pAfter: number;
  error?: string;
  /** Receipts written after the durable ledger existed only: the least shares the venue was told to accept
   *  (the larger of the slippage floor and amount / the mandate's maximum average price). */
  minSharesOut?: number;
  /** The buy confirmed but something after it (reading the market back, saving state) did not: the fill stands. */
  warning?: string;
}

/** One confirmed on-chain buy. Written and persisted the moment the buy confirms; every spending cap is computed from here. */
export interface LedgerEntry {
  ts: number;
  marketPda: string;
  sourceId: string;
  side: Side;
  usdc: number;
  /** Shares bought (as quoted), to mark the position for the daily-loss cap. */
  shares: number;
  tx: string;
  signalId: string;
  receiptId?: string;
}

export interface Receipt {
  id: string;
  turn: number;
  ts: number;
  outcome: "COPIED" | "PAPER" | "NOT_COPIED" | "FAILED";
  headline: string;
  signal: Signal;
  strategyVersion: number;
  risk: RiskVerdict;
  order: TraderOrder | null;
  execution: Execution | null;
  inferenceUsd: number;
  models: Partial<Record<Role, string>>;
  note: string;
  /** Lessons that changed the numbers this decision used (only when any did). */
  lessons?: string[];
  /** sha256 over the canonical JSON of everything above. */
  root: string;
  anchor: { tx?: string; error?: string; /** The network it was written on; records without it are from devnet. */ network?: string } | null;
}

/** What the desk changed about one source after reading its own receipts. Hashed and anchored like a receipt. */
export interface Lesson {
  id: string;
  turn: number;
  ts: number;
  sourceId: string;
  kind: "tighten" | "relax" | "promote" | "demote";
  changes: { field: "minEdgeBps" | "weight" | "mode"; from: number | string; to: number | string }[];
  /** Per-share results, in probability points, marked at the source's current price. */
  sample: { copies: number; copyPerShare: number | null; letGo: number; letGoPerShare: number | null; markedAt: number };
  evidence: string[];
  why: string;
  /** sha256 over the canonical JSON of everything above. */
  root: string;
  anchor: { tx?: string; error?: string; /** The network it was written on; records without it are from devnet. */ network?: string } | null;
}

/** Per-source settings the desk learned. Applied over the Strategist's version, always inside the rails. */
export interface Learned { minEdgeBps?: number; weight?: number; mode?: "execute" | "paper"; lessonId: string; turn: number }

export interface FleetStatus {
  role: Role;
  model: string;
  live: boolean;
  lastAction: string;
  lastAt: number;
  spendsFunds: boolean;
}

export interface LiquidityFund {
  /** USDC received for each mirror market and not yet deposited into its pool. */
  owed: Record<string, number>;
  /** Deposits into the pools, newest last (the last 200). */
  deposits: { ts: number; marketPda: string; usdc: number; tx: string }[];
  /** Totals since the fund began. */
  received: number;
  deposited: number;
}

export interface DeskEvent { ts: number; role: Role | "desk"; text: string }

export interface DeskData {
  turn: number;
  killSwitch: boolean;
  markets: MirrorMarket[];
  sources: Source[];
  signalsSeen: string[];
  pendingCalls: { id: string; url: string; text: string; marketPda: string; addedAt: number }[];
  strategy: Strategy | null;
  receipts: Receipt[];
  /** Last number used in a receipt id. Never reused, so ids stay unique after old receipts are trimmed. */
  receiptSeq: number;
  /** Durable record of confirmed buys; not tied to the bounded receipt window. */
  ledger: LedgerEntry[];
  events: DeskEvent[];
  fleet: Record<Role, { lastAction: string; lastAt: number }>;
  inferenceUsdTotal: number;
  lastCheck: Record<string, { pSource: number; pAmm: number; verdict: string; at: number }>;
  lastTurnAt: number;
  callsToday: { day: string; n: number };
  gasSent: string[];
  gasToday: { day: string; n: number };
  /** Fee money sent to each visitor wallet so far, in the network's native unit. Older records only list the wallet (0.01). */
  gasGiven?: Record<string, number>;
  /** Visitor wallets that got test quote currency from the desk (the faucet was out), and today's count. */
  stakeSent: string[];
  /** Visitors who saved a "My desk": favorites and their own strategy, keyed by wallet. Written only with a wallet signature. */
  members: Record<string, Member>;
  /** Latest executable reference price per mirror (for the UI). */
  execQuotes: Record<string, import("./ports").ExecQuote>;
  /** Paper perps: the latest read of every watched market, and a receipt each time a verdict changes (or hourly). */
  perps: { at: number; rows: { quote: import("./perps/gate").PerpQuote; verdict: import("./perps/gate").PerpVerdict }[]; failed: string[] } | null;
  perpReceipts: PerpReceipt[];
  /** Every paper perps call in compact form, graded once its hold period is over (lib/perps/score.ts). */
  perpCalls?: import("./perps/score").PerpCall[];
  perpSeq: number;
  stakeToday: { day: string; n: number };
  visitorTrades: { wallet: string; tx: string; side: string; usdc: number; marketPda: string; ts: number; /** Receipt id, when the visitor copied a decision. */ copyOf?: string; /** Placed by the autopilot with the visitor's delegated permission. */ auto?: boolean; /** Miokuri's fee paid in the same transaction, read from the chain (treasury part). */ fee?: number; /** The fee's liquidity-fund part, read from the chain. */ pool?: number; /** What the autopilot was following: "desk" or "strategy:<id>". */ via?: string }[];
  /** What the autopilot did or declined for each visitor, newest last. Public facts only. */
  autopilotLog: AutopilotNote[];
  /** What each wallet's autopilot spent and copied, never trimmed by other wallets' activity. A buy is written here
   *  (reserved) BEFORE it is sent, so a second run cannot buy the same decision or go past the limits. */
  autoSpend: Record<string, AutoSpend>;
  /** Subscription payments already used once. Never trimmed: a payment buys one subscription, once. */
  usedPayments: string[];
  /** Visitor trades already recorded, by signature, with when (lib/reported-trades.ts). Outlives visitorTrades. */
  usedTrades: Record<string, number>;
  /** The fee's pool part: owed to each mirror market until the desk deposits it there, and every deposit made. */
  liquidityFund: LiquidityFund;
  /** Receipts that left the 150-receipt window, in compact form, so practice records keep every trade (lib/archive.ts). */
  archive: import("./archive").Archived[];
  /** Each public strategy's forward result, recorded once an hour: the library's curves. Never back-filled. */
  history: import("./archive").HistoryPoint[];
  /** Capped noes that repeated a receipt (same market and side, caps full, no buy since): counted here instead of re-written. */
  capRepeats: Record<string, { skipped: number; lastAt: number }>;
  /** Wallets waiting for the Pro plan (address and time only). */
  waitlist: { wallet: string; ts: number; plan: "pro" }[];
  /** The strategy marketplace: creators' public profiles, their strategies, and who follows what. */
  profiles: Record<string, import("./social").Profile>;
  strategies: Record<string, import("./social").Strategy>;
  follows: import("./social").Follow[];
  strategySeq: number;
  /** Everything the desk learned from its own receipts, oldest first. */
  lessons: Lesson[];
  lessonSeq: number;
  learned: Record<string, Learned>;
}

/** A visitor's own rails: what a decision must clear before "My desk" offers it to copy. */
export interface MemberStrategy {
  stakeUsdc: number;
  minEdgeBps: number;
  onlyFavorites: boolean;
}

export interface Member {
  /** Source ids the visitor starred. */
  favorites: string[];
  strategy: MemberStrategy | null;
  /** Permission for the desk to copy Miokuri's buys from this wallet, inside these limits. Signed like the rest. */
  autopilot?: AutopilotRules | null;
  /** A practice strategy run on the desk's decisions with pretend money, counted from `since` (set by the desk). */
  practice?: { template: string; stakeUsdc: number; since: number } | null;
  updatedAt: number;
}

/** A paper decision on a perp: never traded, hashed and anchored like any receipt. */
export interface PerpReceipt {
  id: string;
  kind: "perp";
  turn: number;
  ts: number;
  quote: import("./perps/gate").PerpQuote;
  verdict: import("./perps/gate").PerpVerdict;
  /** Assumptions behind the verdict, so the receipt says what it guessed. */
  assumptions: { kappa: number; holdHours: number; slippageBps: number; bufferBps: number; maxAgainstApr: number };
  root: string;
  anchor: { tx?: string; error?: string; /** The network it was written on; records without it are from devnet. */ network?: string } | null;
}

/** The limits a visitor sets for the autopilot. Every one is checked before each trade; any one can stop it. */
export interface AutopilotRules {
  on: boolean;
  /** Most mUSDC on one trade. */
  perTradeUsdc: number;
  /** Most mUSDC in any rolling 24 hours. */
  perDayUsdc: number;
  /** Most mUSDC the autopilot may ever spend until the visitor raises it. */
  totalUsdc: number;
  /** What it copies: "desk" (Miokuri's own buys, the default) or "strategy:<id>" (a creator's strategy the visitor may see). */
  follow?: string;
}

export interface AutopilotNote {
  wallet: string;
  ts: number;
  kind: "bought" | "skipped" | "failed";
  text: string;
  receiptId?: string;
  tx?: string;
}

/** One autopilot buy for one wallet: reserved before sending, then confirmed with its transaction (or released if it never landed). */
export interface AutoSpendEntry { id: string; ts: number; usdc: number; marketPda: string; side: string; via?: string; tx?: string }
export interface AutoSpend {
  /** Everything ever spent (or reserved and not released). Only ever grows, except a release of a buy that never landed. */
  total: number;
  /** The last two days of buys: enough for the daily limit, "already copied" (decisions older than 6 h are never copied) and a strategy's daily count. */
  recent: AutoSpendEntry[];
  /** One run at a time per wallet: whoever holds this until then does the wallet's next buy. */
  claimUntil?: number;
  /** The last "Check now" for this wallet (at most once a minute). */
  checkedAt?: number;
}
