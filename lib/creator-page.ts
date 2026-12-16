import { exitFn } from "./exit";
import { hydrate, load } from "./store";
import { feeConfig } from "./fees";
import { EN, type T } from "./i18n";
import { strategyCard } from "./social-view";
import { PublicKey } from "@solana/web3.js";

/**
 * A creator's public page: profile, published strategies with their forward records, and followers. Read as a
 * visitor with no wallet, so a paid strategy's rules and picks stay hidden here too. Null when the address isn't a
 * valid wallet or has no profile.
 */
export async function creatorPage(wallet: string) {
  let key: string;
  try { key = new PublicKey(wallet).toBase58(); } catch { return null; }
  await hydrate();
  const d = load();
  const profile = d.profiles[key];
  if (!profile) return null;
  // Each market marked at the last source price the desk recorded (the page reads no live quotes).
  const marks = new Map<string, number>();
  for (const m of d.markets) {
    const r = [...d.receipts].reverse().find((x) => x.signal.marketPda === m.pda && x.signal.sourceType === "market_prob");
    if (r) marks.set(m.pda, r.signal.pSource);
  }
  const exitNow = await exitFn(d);
  const strategies = Object.values(d.strategies).filter((s) => s.owner === key && s.publishedAt)
    .map((s) => strategyCard(d, s, { marks, feeBps: feeConfig().bps, exitNow }));
  return { wallet: key, profile, strategies, followers: strategies.reduce((a, c) => a + c.followers, 0) };
}

export type CreatorPage = NonNullable<Awaited<ReturnType<typeof creatorPage>>>;

/** One line for link previews: who, what they publish, and how it's doing. */
export function creatorSummary(c: CreatorPage, t: T = EN): string {
  const n = c.strategies.length;
  const best = c.strategies.filter((s) => s.record.priced >= 3 && s.record.returnPct != null).sort((a, b) => b.record.returnPct! - a.record.returnPct!)[0];
  const lead = c.profile.bio || t.n(n, "{n} strategy on Miokuri.", "{n} strategies on Miokuri.");
  const strategies = t.n(n, "{n} strategy", "{n} strategies"), followers = t.n(c.followers, "{n} follower", "{n} followers");
  const facts = best
    ? t("{strategies}, {followers}, best {result}% after costs.", { strategies, followers, result: `${best.record.returnPct! > 0 ? "+" : ""}${best.record.returnPct}` })
    : t("{strategies}, {followers}.", { strategies, followers });
  return `${lead} ${facts} ${t("Every decision on Solana.")}`;
}
