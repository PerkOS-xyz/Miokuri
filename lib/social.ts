import { NET } from "./network";
import { EN, msg, type T } from "./i18n";
import { PRACTICE, TEMPLATES, type Rules } from "./practice";

/**
 * The strategy marketplace: creators publish strategies (rules run on Miokuri's real decisions, forward only), with a
 * public profile and social links, and others follow them, free or paid.
 *
 *  - Every change is signed by the wallet that makes it (signedMessage), like the desk settings. It cannot move funds.
 *  - A paid follow is a payment the follower signs in their own wallet: CREATOR_SHARE to the creator, the rest to
 *    Miokuri's fee account, in one transaction. The desk records it only after reading it back from the chain.
 *  - A paid strategy's exact rules and picks are shown to its subscribers; everyone sees its record.
 *  - Test money on devnet. Real-money payments for strategies need a legal review first (see the monetization report).
 */
/**
 * Paid strategies take real payments only once switched on for real money (legal review, and the payment and access
 * checks hardened for it): NEXT_PUBLIC_PAID_STRATEGIES=on. On devnet they are always on, with test money.
 */
const PAID = !NET.isMainnet || process.env.NEXT_PUBLIC_PAID_STRATEGIES === "on";
export const SOCIAL = {
  prices: (PAID ? [0, 1, 5, 10] : [0]) as readonly number[],
  paid: PAID,
  periodMs: 30 * 86_400_000,
  /** Creator's share of a paid follow; the rest is Miokuri's. */
  creatorShare: 0.8,
  maxStrategiesPerCreator: 5,
  /** Global ceilings, so a flood of free keypairs cannot fill the desk's single document. */
  maxProfiles: 2000, maxStrategies: 1000, maxFollows: 20000, maxFollowsPerWallet: 50,
  maxAgeMs: 10 * 60_000,
  nameMax: 40, bioMax: 280, descMax: 400,
};

export interface Profile { name: string; bio: string; links: { x?: string; telegram?: string; farcaster?: string; website?: string }; updatedAt: number }
export interface Strategy {
  id: string; owner: string; name: string; description: string; rules: Rules; base: string;
  priceUsdc: number; createdAt: number; publishedAt: number | null; updatedAt: number;
}
export interface Follow { follower: string; strategyId: string; ts: number; paidUntil?: number; tx?: string; paid?: number }

const clip = (s: unknown, n: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/** Social links, normalised to a handle or an https URL; anything else is dropped. */
export function cleanLinks(o: Record<string, unknown> = {}): Profile["links"] {
  const handle = (v: unknown, host: RegExp) => {
    const s = clip(v, 120).replace(/^@/, "");
    if (!s) return undefined;
    const m = s.match(host);
    const h = (m ? m[1] : s).replace(/^@/, "");
    return /^[A-Za-z0-9_.-]{1,40}$/.test(h) ? h : undefined;
  };
  const site = (() => {
    const s = clip(o.website, 200);
    if (!s) return undefined;
    try { const u = new URL(s.startsWith("http") ? s : `https://${s}`); return u.protocol === "https:" && u.hostname.includes(".") ? u.toString() : undefined; } catch { return undefined; }
  })();
  const out: Profile["links"] = {
    x: handle(o.x, /(?:x|twitter)\.com\/([^/?#]+)/i),
    telegram: handle(o.telegram, /t\.me\/([^/?#]+)/i),
    farcaster: handle(o.farcaster, /(?:warpcast|farcaster)\.\w+\/([^/?#]+)/i),
    website: site,
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v)) as Profile["links"];
}

export const linkUrl = (k: keyof Profile["links"], v: string) =>
  k === "x" ? `https://x.com/${v}` : k === "telegram" ? `https://t.me/${v}` : k === "farcaster" ? `https://warpcast.com/${v}` : v;

export function cleanProfile(p: unknown): Omit<Profile, "updatedAt"> {
  const o = (p ?? {}) as Record<string, unknown>;
  const name = clip(o.name, SOCIAL.nameMax);
  if (name.length < 2) throw new Error(msg("pick a name of at least 2 characters"));
  return { name, bio: clip(o.bio, SOCIAL.bioMax), links: cleanLinks((o.links ?? {}) as Record<string, unknown>) };
}

/** Strategy rules, clamped to sensible bounds. */
export function cleanRules(p: unknown): Rules {
  const o = (p ?? {}) as Record<string, unknown>;
  const n = (v: unknown, lo: number, hi: number, d: number) => { const x = Number(v); return Number.isFinite(x) ? Math.min(Math.max(x, lo), hi) : d; };
  const kinds = ["market_prob", "wallet", "x_call"] as const;
  const src = Array.isArray(o.sources) ? kinds.filter((k) => (o.sources as unknown[]).includes(k)) : [];
  const minPrice = n(o.minPrice, 0, 0.5, 0), maxPrice = n(o.maxPrice, 0.5, 1, 1);
  return {
    sources: src.length && src.length < kinds.length ? [...src] : "any",
    minEdge: Number(n(o.minEdge, 0, 0.1, 0.01).toFixed(4)),
    minPrice: Number(minPrice.toFixed(2)), maxPrice: Number(maxPrice.toFixed(2)),
    perDay: Math.round(n(o.perDay, 1, 10, 3)),
    ...(o.onlyDeskYes === true ? { onlyDeskYes: true } : {}),
  };
}

export function cleanStrategy(p: unknown): Pick<Strategy, "name" | "description" | "rules" | "base" | "priceUsdc"> {
  const o = (p ?? {}) as Record<string, unknown>;
  const name = clip(o.name, SOCIAL.nameMax);
  if (name.length < 3) throw new Error(msg("give the strategy a name of at least 3 characters"));
  const base = TEMPLATES.some((t) => t.id === o.base) ? String(o.base) : "careful";
  const price = Number(o.priceUsdc);
  if (!SOCIAL.prices.includes(price)) throw new Error(SOCIAL.paid ? `price must be one of ${SOCIAL.prices.join(", ")}` : msg("paid strategies aren't open yet: publish it free"));
  return { name, description: clip(o.description, SOCIAL.descMax), rules: cleanRules(o.rules), base, priceUsdc: price };
}

/** What the wallet signs for any marketplace action: readable, and it says it cannot move funds. */
export function socialMessage(wallet: string, ts: number, action: string, payload: unknown): string {
  return `Miokuri: ${action}\nsite: miokuri.xyz\nwallet: ${wallet}\ntime: ${ts}\nThis signature cannot move funds.\n${JSON.stringify(payload)}`;
}

/** A paid follow's split, in the quote token's units (6 decimals): creator first, the remainder to Miokuri. */
export function splitPayment(priceUsdc: number): { creator: number; miokuri: number } {
  const raw = Math.round(priceUsdc * 1e6);
  const creator = Math.floor(raw * SOCIAL.creatorShare);
  return { creator: creator / 1e6, miokuri: (raw - creator) / 1e6 };
}

/**
 * Is this follow active now? On a free strategy always; on a paid one only until paidUntil. Without a payment, a
 * follow made while the strategy was free stops counting the day its creator puts a price on it.
 */
export const activeFollow = (f: Follow, priceUsdc: number, now = Date.now()) => (f.paidUntil == null ? priceUsdc === 0 : f.paidUntil > now);

/** One more follow for this wallet? Throws when it, or the whole marketplace, has reached its ceiling. */
export function checkFollowRoom(follows: Follow[], wallet: string): void {
  if (follows.filter((f) => f.follower === wallet).length >= SOCIAL.maxFollowsPerWallet) throw new Error(`at most ${SOCIAL.maxFollowsPerWallet} follows per wallet`);
  if (follows.length >= SOCIAL.maxFollows) throw new Error(msg("the marketplace has too many follows for now"));
}

/**
 * The follows a new paid one is added to. It is already paid for, so it is never refused for lack of room: a wallet at
 * its ceiling gives up its oldest follow that isn't a running subscription instead.
 */
export function roomForPaid(follows: Follow[], wallet: string, now = Date.now()): Follow[] {
  const own = follows.filter((f) => f.follower === wallet);
  if (own.length < SOCIAL.maxFollowsPerWallet) return follows;
  const spare = own.filter((f) => !(f.paidUntil && f.paidUntil > now)).sort((a, b) => a.ts - b.ts)[0];
  return spare ? follows.filter((f) => f !== spare) : follows;
}

/** What a strategy listens to, by its sources in this order: prices, wallets, X. */
const SIGNALS: Record<string, string> = {
  any: msg("Any signal||what a strategy listens to"), market_prob: msg("Polymarket price moves||what a strategy listens to"),
  wallet: msg("Tracked wallets||what a strategy listens to"), x_call: msg("X calls||what a strategy listens to"),
  "market_prob+wallet": msg("Polymarket price moves and tracked wallets||what a strategy listens to"),
  "market_prob+x_call": msg("Polymarket price moves and X calls||what a strategy listens to"),
  "wallet+x_call": msg("Tracked wallets and X calls||what a strategy listens to"),
};
/** A plain description of rules, for strategies whose rules are public. */
export function describeRules(r: Rules, t: T = EN): string {
  if (r.onlyDeskYes) return t("Buys only when Miokuri buys.");
  const { sources } = r;
  const key = sources === "any" ? "any" : (["market_prob", "wallet", "x_call"] as const).filter((k) => sources.includes(k)).join("+");
  const heard = SIGNALS[key] ?? SIGNALS.any, signals = t(heard), edge = (r.minEdge * 100).toFixed(1), n = r.perDay;
  return r.minPrice > 0 || r.maxPrice < 1
    ? t("{signals} with at least {edge} points of edge after costs, prices between {min}¢ and {max}¢, up to {n} a day.", { signals, edge, min: Math.round(r.minPrice * 100), max: Math.round(r.maxPrice * 100), n })
    : t("{signals} with at least {edge} points of edge after costs, up to {n} a day.", { signals, edge, n });
}

export { PRACTICE };
