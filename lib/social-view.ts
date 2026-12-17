import { forRecords } from "./archive";
import { runPractice, templateById, type Rules } from "./practice";
import { activeFollow, describeRules, type Strategy } from "./social";
import type { DeskData } from "./types";

/**
 * Read-side of the marketplace, shared by the public snapshot and "My desk": each strategy's forward record (since it
 * was created, $5 a trade, costs and fee included), its followers, its creator's profile, and what a given viewer may
 * see. A paid strategy's rules and picks are shown to its owner and active subscribers only.
 */
export const RECORD_STAKE = 5;

export function canSee(d: Pick<DeskData, "follows">, s: Strategy, viewer?: string, now = Date.now()) {
  if (s.priceUsdc === 0 || s.owner === viewer) return true;
  return !!viewer && d.follows.some((f) => f.follower === viewer && f.strategyId === s.id && activeFollow(f, s.priceUsdc, now));
}

export function followersOf(d: Pick<DeskData, "follows">, s: Pick<Strategy, "id" | "priceUsdc">, now = Date.now()) {
  return d.follows.filter((f) => f.strategyId === s.id && activeFollow(f, s.priceUsdc, now)).length;
}

/** The rules a practice choice runs: a template, or a strategy the viewer may see. */
export function rulesFor(d: DeskData, choice: string, viewer: string, now = Date.now()): { rules: Rules; name: string; describe: string } | null {
  const t = templateById(choice);
  if (t) return { rules: t, name: t.name, describe: t.rule };
  const s = choice.startsWith("strategy:") ? d.strategies[choice.slice(9)] : undefined;
  if (!s || !canSee(d, s, viewer, now)) return null;
  return { rules: s.rules, name: s.name, describe: describeRules(s.rules) };
}

export function strategyCard(d: DeskData, s: Strategy, a: { marks: Map<string, number>; feeBps: number; viewer?: string; now?: number; exitNow?: (marketPda: string, side: "yes" | "no", shares: number) => number | null }) {
  const now = a.now ?? Date.now();
  const visible = canSee(d, s, a.viewer, now);
  const record = runPractice(s.rules, { receipts: forRecords(d), since: s.createdAt, stakeUsdc: RECORD_STAKE, pSourceNow: a.marks, feeBps: a.feeBps, now, exitNow: a.exitNow });
  const p = d.profiles[s.owner];
  return {
    id: s.id, owner: s.owner, name: s.name, description: s.description, priceUsdc: s.priceUsdc, base: templateById(s.base)?.name ?? s.base,
    createdAt: s.createdAt, publishedAt: s.publishedAt, followers: followersOf(d, s, now),
    creator: p ? { name: p.name, bio: p.bio, links: p.links } : null,
    visible, rules: visible ? s.rules : null, describe: visible ? describeRules(s.rules) : null,
    record: { ...record, recent: visible ? record.recent : [] },
  };
}

/** Published strategies, best forward record first (strategies with fewer than 3 priced trades after the rest). */
export function marketplace(d: DeskData, a: { marks: Map<string, number>; feeBps: number; viewer?: string; exitNow?: (marketPda: string, side: "yes" | "no", shares: number) => number | null }) {
  const cards = Object.values(d.strategies).filter((s) => s.publishedAt).map((s) => strategyCard(d, s, a));
  const ready = (c: ReturnType<typeof strategyCard>) => c.record.priced >= 3 && c.record.returnPct != null;
  return [...cards.filter(ready).sort((x, y) => y.record.returnPct! - x.record.returnPct!), ...cards.filter((c) => !ready(c)).sort((x, y) => y.followers - x.followers || y.createdAt - x.createdAt)];
}
