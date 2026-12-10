/**
 * Aun · Risk, the PerkOS bot on X (@PerkOS_Aun): it answers only when tagged, with one deadpan line and a link.
 * "x-ray" + a Polymarket link → Miokuri's Copy X-ray; "check NVDA $500" → Tadashi's check. Read-only prices, no
 * wallets, no model. These are its own ports, so X and each product stay adapters (lib/aun/x.ts, checkers.ts).
 */

/** One post that tags the bot, with the post it replies to or quotes (where the trade usually is). */
export interface Mention {
  id: string;
  text: string;
  authorId: string;
  authorHandle: string;
  /** Links in the mention, expanded (t.co resolved). */
  urls: string[];
  /** The post it replies to or quotes, when X returned it; null when it was deleted or hidden. */
  parent: { id: string; text: string; urls: string[] } | null;
  /** The author protects their posts: never answered. */
  protectedAuthor?: boolean;
}

export interface MentionSource {
  readonly id: string;
  /** Mentions newer than `sinceId`, oldest first, at most `max`. */
  fetchSince(sinceId: string | null, max: number): Promise<{ mentions: Mention[]; newestId: string | null }>;
}

export interface ReplyPoster {
  readonly id: string;
  reply(toPostId: string, text: string): Promise<{ id: string }>;
}

/** What a checker answers: the line (best first, then shorter variants), the link and the fixed ending. */
export interface CheckReply {
  product: "miokuri" | "tadashi";
  lines: string[];
  url: string;
  disclaimer: string;
}

/** `null`: not for this checker. `{ retry: true }`: try again next run (e.g. the product is still working on it). */
export interface Checker {
  readonly id: string;
  wants(m: Mention): boolean;
  run(m: Mention): Promise<CheckReply | { retry: true } | { silent: string }>;
}

/** Small key-value surface Aun needs (Redis in production, a Map in tests). */
export interface AunStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec?: number): Promise<void>;
  /** Set only if absent; true when it was set. */
  setNx(key: string, value: string, ttlSec: number): Promise<boolean>;
  incr(key: string, ttlSec: number): Promise<number>;
  del(key: string): Promise<void>;
  /** Delete only while it still holds `value` (releasing a lock this run owns). */
  delIf(key: string, value: string): Promise<void>;
  /** Push to the front of a list and keep the newest `max`. */
  pushLog(key: string, value: string, max: number): Promise<void>;
  readLog(key: string, n: number): Promise<string[]>;
}
