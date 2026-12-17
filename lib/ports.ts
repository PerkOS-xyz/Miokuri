/**
 * Ports: the only shapes the core (roles, risk, receipts, desk state) knows about the outside world.
 * Every external service — the venue we trade on, the place signals come from, the model provider,
 * the state store, the chain we anchor receipts on — plugs in as an adapter behind one of these.
 * Adapters are chosen in lib/wiring.ts. Nothing in the core imports a vendor SDK or a vendor URL.
 */
import type { Side } from "./types";

// ── Venue: where the desk trades ────────────────────────────────────────────────────────────────

/** One market on the venue, read at one moment. `raw` is the adapter's own handle; the core never opens it. */
export interface VenueMarket {
  ref: string;
  /** YES price, 0..1. */
  price: number;
  secondsLeft: number;
  resolved: boolean;
  expired: boolean;
  raw: unknown;
}

/** What buying `amountIn` of one side would do, before anything is signed. */
export interface BuyQuote {
  side: Side;
  amountIn: number;
  sharesOut: number;
  /** Venue fee, in the quote currency. */
  fee: number;
  /** Price paid per share of the side bought, fee included. */
  avgPrice: number;
  /** YES price of the market right after this buy. */
  priceAfter: number;
  raw: unknown;
}

export interface Venue {
  readonly id: string;
  readonly name: string;
  /** For prompts: "a prediction-market AMM on Solana". */
  readonly description: string;
  readonly network: string;
  /** Display names of the quote currency and of the fee currency. */
  readonly unit: string;
  readonly nativeUnit: string;
  readonly feeBps: number;
  readonly marketNameMaxBytes: number;

  /** Throws unless the adapter is pointed at the network it is allowed to sign on. */
  assertNetwork(): Promise<void>;
  balances(): Promise<{ address: string; native: number; quote: number }>;
  readMarkets(refs: string[]): Promise<(VenueMarket | null)[]>;
  quoteBuy(market: VenueMarket, side: Side, amount: number): BuyQuote;
  /** USDC that selling `shares` of `side` back into this market would pay now, fees included. Null when it can't sell (closed). */
  quoteSell?(market: VenueMarket, side: Side, shares: number): number | null;
  /**
   * Signs and sends; resolves with the transaction id once the buy is confirmed. The venue is told to accept no
   * fewer shares than the larger of the slippage floor and `minSharesOut` (a hard floor from the caller's price
   * limit). Throws without sending when the quote itself is already under `minSharesOut`.
   */
  buy(market: VenueMarket, quote: BuyQuote, slippageBps: number, minSharesOut?: number): Promise<string>;
  /** The same buy, made from a visitor's agent account by the autopilot's limited role. Optional. */
  buyFrom?(acct: ActingAccount, market: VenueMarket, quote: BuyQuote, slippageBps: number, minSharesOut?: number, fee?: { amount: number; to: string; pool?: { amount: number; to: string } }): Promise<string>;
  /** Native and quote-token balance of any address (agent accounts included). Optional. */
  balancesOf?(address: string): Promise<{ native: number; quote: number }>;
  /** What an agent role needs on this venue: the programs it calls and the token it spends. Optional. */
  agentScope?(): { programs: string[]; quoteMint: string };
  /** Every token an agent account may hold here (quote token and each market's outcome tokens), for a full withdrawal. */
  tokensOf?(marketRefs: string[]): Promise<string[]>;
  createMarket(a: { name: string; durationSecs: number; initialPriceBps: number; deposit: number }): Promise<{ ref: string; marketId: string; tx?: string }>;
  addLiquidity(ref: string, amount: number): Promise<string>;
  /**
   * Optional: ask the network's test faucet to refill the desk's own wallet with test funds. Only venues on a test
   * network implement it. Resolves with the transaction id, or throws with the faucet's reason.
   */
  topUpTestFunds?(): Promise<string>;
  /** Optional: what a wallet holds in each market, per side, in shares. Public chain data. */
  positions?(owner: string, marketRefs: string[]): Promise<{ ref: string; yes: number; no: number }[]>;
  /** Optional: whether `signature` (base64 or base58) is `address` signing exactly `message`. */
  verifySignedMessage?(address: string, message: string, signature: string): boolean;
  /** Optional: test quote currency (e.g. test mUSDC) for a visitor wallet, when the network's faucet is out. */
  fundVisitorQuote?(address: string, amount: number): Promise<string>;
  /** Fee money for a visitor wallet. Throws when the wallet already has some. */
  fundVisitor(address: string, amount: number): Promise<string>;
  /** Canonical form of an address; throws when it is not one. */
  normalizeAddress(address: string): string;
  isTxId(text: string): boolean;
  /**
   * Checks a trade someone else reports: the transaction exists on this venue's network, is confirmed, succeeded,
   * was signed by `wallet` and touched the market `marketRef`. `ok: false` carries the reason. Throws when the
   * network cannot be asked, so the caller never records what it could not check.
   */
  /** A confirmed trade by `wallet` on `marketRef`, read entirely from the chain: what it spent, which side it bought, and Miokuri's fee in it. */
  verifyTrade(a: { tx: string; wallet: string; marketRef: string; feeTo?: string; poolTo?: string }): Promise<{ ok: boolean; reason?: string; /** When the chain says it happened. */ at?: number; quoteSpent?: number; side?: "yes" | "no"; feePaid?: number; poolPaid?: number }>;
  /** Optional: a confirmed payment signed by `payer`, and how much of the quote token each of `to` received in it. */
  verifyPayment?(a: { tx: string; payer: string; to: string[] }): Promise<{ ok: boolean; reason?: string; received: Record<string, number> }>;

  txUrl(tx: string): string;
  accountUrl(address: string): string;
  marketUrl(m: { ref: string; marketId: string }): string;
}

// ── Market source: where outside prices, wallets and fills are read ─────────────────────────────

/** What the desk keeps about the outside market a mirror follows. */
export interface SourceMarketRef {
  id: string; slug: string; eventSlug: string; question: string;
  conditionId: string; yesTokenId: string; endDate: string; rule: string;
}
export interface SourceQuote extends SourceMarketRef { pYes: number; bestBid: number; bestAsk: number; volume24h: number }
export interface SourceHolder { wallet: string; name: string; amount: number }
export interface SourceTrade { wallet: string; side: "BUY" | "SELL"; outcome: "yes" | "no" | "other"; size: number; price: number; ts: number; tx: string; name: string }
export interface PricePoint { t: number; p: number }

export interface MarketSource {
  readonly id: string;
  readonly name: string;

  market(id: string): Promise<SourceQuote>;
  /** Open binary markets worth mirroring, most traded first. */
  candidates(opts: { maxQuestionBytes: number }): Promise<SourceQuote[]>;
  /** YES price about `hoursAgo` hours ago (`t` in seconds), or null when there is no history. */
  priceAgo(ref: SourceMarketRef, hoursAgo: number): Promise<{ p: number; t: number } | null>;
  /** YES price over about the last week, hourly, oldest first (`t` in milliseconds). */
  history(ref: SourceMarketRef): Promise<PricePoint[]>;
  topHolders(ref: SourceMarketRef, limit: number): Promise<SourceHolder[]>;
  walletTrades(wallet: string, ref: SourceMarketRef, limit: number): Promise<SourceTrade[]>;
  mostActiveBuyer(ref: SourceMarketRef, hours: number): Promise<{ wallet: string; name: string; usdc: number } | null>;

  /** Copy X-ray: the binary markets a pasted link points to (an event can hold several). Optional. */
  fromLink?(link: { event?: string; market?: string }): Promise<SourceQuote[]>;
  /** Copy X-ray: the asks for one side and the taker fee schedule (null when the market charges none). Optional. */
  book?(ref: SourceMarketRef, side: "yes" | "no"): Promise<{ asks: { price: number; size: number }[]; fee: { rate: number; exponent: number } | null }>;

  marketUrl(ref: SourceMarketRef): string;
  walletUrl(wallet: string): string;
  tradeUrl(tx: string): string;
}

// ── Executable reference: what the same question costs to trade elsewhere on Solana today ────────

/** Buy and sell prices per share (0..1) for one outside question, as a venue on Solana would fill them now. */
export interface ExecQuote {
  venue: string;
  buyYes: number;
  sellYes: number;
  buyNo: number;
  sellNo: number;
  at: number;
  url: string;
}

/** Optional port. Evidence only: it goes in the signal and the receipt, it does not move a gate. */
export interface ExecReference {
  readonly id: string;
  readonly name: string;
  /** `sourceMarketId` is the id of the outside question on the market source (e.g. a Polymarket market id). */
  quote(sourceId: string, sourceMarketId: string): Promise<ExecQuote | null>;
}

// ── Judge (typed judgments) ─────────────────────────────────────────────────────────────────────

/**
 * Narrow, typed decisions about untrusted text: pick one option, score on a rubric, or the probability that
 * a statement is true. The answer is a number the code acts on, never prose. Risk never asks a judge.
 */
export type JudgeQuestion =
  | { type: "choice"; instructions: string; criteria: Record<string, string> }
  | { type: "score"; instructions: string; criteria: string[] }
  | { type: "noul"; instructions: string };

export type JudgeAnswer =
  | { type: "choice"; choice: string; confidence: number; probabilities: Record<string, number> }
  | { type: "score"; score: number; confidence: number; probabilities: number[] }
  | { type: "noul"; noul: number };

export interface JudgeResult { ok: boolean; answers: Record<string, JudgeAnswer>; model: string; error?: string }

export interface Judge {
  readonly id: string;
  readonly name: string;
  /** False when no key is configured: callers fall back to the model provider, then to rules. */
  live(): boolean;
  /** One request, many questions about the same state; questions are answered independently. */
  ask(state: string | Record<string, unknown>, questions: Record<string, JudgeQuestion>): Promise<JudgeResult>;
}

// ── Model provider ──────────────────────────────────────────────────────────────────────────────

export interface LlmResult<T> {
  /** The model ran out of room: the reply was cut, even if its JSON still reads (some providers close it themselves). */
  cut?: boolean;
  ok: boolean; data: T | null; model: string; costUsd: number; error?: string;
}

export interface LlmProvider {
  readonly id: string;
  readonly name: string;
  /** False when no key is configured: roles then run on their rule-based fallbacks. */
  live(): boolean;
  /** One JSON-only completion. */
  askJson<T>(model: string, system: string, user: string, maxTokens?: number): Promise<LlmResult<T>>;
}

// ── State store ─────────────────────────────────────────────────────────────────────────────────

export interface StateStore {
  readonly id: string;
  /** True when every server instance sees the same data (needed on serverless hosts). */
  readonly shared: boolean;
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  /** A lease that expires by itself, so a crashed writer cannot hold the desk forever. `owner` is a random token for this acquisition. */
  lock(key: string, ttlSec: number, owner: string): Promise<boolean>;
  /** Releases the lease only if `owner` still holds it: a writer whose lease expired cannot drop the next writer's. */
  unlock(key: string, owner: string): Promise<void>;
  /** Stores with a durable copy behind a cache say whether that copy has caught up (for health checks). */
  status?(key: string): Promise<{ version: string | null; durable: string | null; error: string | null }>;
  /** Local stores may also answer synchronously. */
  getSync?(key: string): string | null;
  setSync?(key: string, value: string): void;
}

// ── Anchor: where receipt roots are written so anyone can check them ────────────────────────────

export interface Anchor {
  readonly id: string;
  readonly name: string;
  readonly network: string;
  /** Writes `text` somewhere public and append-only. Returns the transaction id. */
  anchor(text: string): Promise<string>;
  url(tx: string): string;
}

// ── Agent wallet: an account the visitor owns, where the autopilot may act inside on-chain limits ─

/** An instruction in plain JSON (base64 data), so it can be prepared on the server and signed in the browser. */
export interface PlainIx {
  programId: string;
  keys: { pubkey: string; isSigner: boolean; isWritable: boolean }[];
  data: string;
}

/** The autopilot acting as a visitor's agent account, through the limited role the visitor granted. */
export interface ActingAccount {
  /** The account that holds the assets and trades. */
  address: string;
  /** Who pays fees and rent for `setup` (the autopilot's own key). */
  payer: string;
  /** Whether the owner granted the fee role: only then can `run` pay Miokuri's fee (and only to the fee account). */
  feeRole: boolean;
  /** Whether the owner also granted the pool role: only then can `run` pay the fee's pool part to the liquidity fund. */
  poolRole?: boolean;
  /**
   * Runs `ixs` as `address` under the agent's role; `setup` runs first, outside the role, paid by the agent. With
   * `fee`, the same transaction also moves that much of the quote token to the fee account, under the fee role,
   * and `fee.pool` to the liquidity fund under the pool role. Returns the tx id.
   */
  run(ixs: PlainIx[], setup: PlainIx[], fee?: { mint: string; amountRaw: number; to: string; pool?: { amountRaw: number; to: string } }): Promise<string>;
}

/**
 * Smart accounts the visitor owns from their own wallet (any wallet: Phantom, Solflare, ...), where the desk's
 * autopilot holds a narrow role: which programs it may call and how much it may spend per day, enforced on-chain.
 * The visitor signs the grant, the revoke and the withdrawal; the desk never holds the visitor's key.
 */
export interface AgentWallets {
  readonly id: string;
  readonly name: string;
  /** The autopilot's public key (public: the visitor's page checks that a grant adds this key and no other). */
  agentAddress?(): string | null;
  /** False when this deployment has no autopilot key. */
  live(): boolean;
  /** The owner's agent account, whether it exists yet, and whether the autopilot's role is active on it. */
  /** `slot`: which of the owner's derivable addresses is theirs (0 unless someone squatted the first); `taken`: how many were created by someone else. */
  status(owner: string): Promise<{ account: string; exists: boolean; active: boolean; feeRole: boolean; poolRole?: boolean; slot?: number; taken?: number }>;
  /** Transactions (each a list of instructions) the OWNER signs, in order: create the account if needed, then grant the role. */
  grant(owner: string, a: { perDay: number; programs: string[]; quoteMint: string; fee?: { to: string; perDay: number }; pool?: { to: string; perDay: number } }): Promise<PlainIx[][]>;
  /** One transaction the owner signs to remove the autopilot's role. */
  revoke(owner: string): Promise<PlainIx[]>;
  /** One transaction the owner signs to move these tokens' balances from the agent account to their own wallet. */
  withdraw(owner: string, mints: string[]): Promise<PlainIx[]>;
  /** The autopilot acting for this owner, or null when there is no active role. */
  actingAs(owner: string): Promise<ActingAccount | null>;
}
