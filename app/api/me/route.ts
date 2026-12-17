import { allow, allowShared, tooMany } from "@/lib/rate";
import { exitFn } from "@/lib/exit";
import { forRecords } from "@/lib/archive";
import { msg } from "@/lib/i18n";
import { NET } from "@/lib/network";
import { geoOf } from "@/lib/geo";
import { PRO, feeConfig } from "@/lib/fees";
import { runPractice } from "@/lib/practice";
import { rulesFor, strategyCard } from "@/lib/social-view";
import { activeFollow } from "@/lib/social";
import { load, log, save } from "@/lib/store";
import { agentWallets, venue } from "@/lib/wiring";
import { spentBy } from "@/lib/autopilot";
import { handle } from "@/lib/http";
import { sessionWallet, sessionsOn } from "@/lib/session";
import { MEMBER_LIMITS, cleanPayload, memberMessage, type MemberPayload } from "@/lib/member";

export const maxDuration = 60;

/**
 * "My desk" for one wallet: what it holds in each mirror (read on-chain), the trades it made here (verified when
 * they were recorded), its favorites and strategy, and the agent's recent decisions that fit that strategy.
 *
 * Two views. Anyone may read the PUBLIC one: on-chain positions, trades already recorded, the autopilot account and
 * whether a role is granted (all on-chain anyway), the wallet's public profile and published strategies. The PRIVATE
 * part (saved settings and limits, the autopilot's log, the practice, unpublished strategies, follows and the paid
 * picks they unlock) is returned only to a browser signed in as this wallet (lib/session.ts). Writing still needs a
 * fresh signature for each change.
 */
export async function GET(req: Request) {
  if (!allow(req, "me", 60)) return tooMany();
  const wallet = new URL(req.url).searchParams.get("wallet") ?? "";
  const res = await handle(async () => {
    const v = venue();
    const key = v.normalizeAddress(wallet);
    const d = load();
    const signedIn = sessionWallet(req) === key;
    const stored = d.members[key] ?? { favorites: [], strategy: null, updatedAt: 0 };
    const member = signedIn ? stored : { favorites: [], strategy: null, autopilot: null, practice: null, updatedAt: 0 };
    const accts = await v.readMarkets(d.markets.map((m) => m.pda)).catch(() => d.markets.map(() => null));
    // The visitor owns two accounts here: their wallet, and the agent account the autopilot trades from.
    const ag = agentWallets();
    const agent = ag.live() ? await ag.status(key).catch(() => null) : null;
    const refs = d.markets.map((m) => m.pda);
    const own = v.positions ? await v.positions(key, refs).catch(() => []) : [];
    const auto = v.positions && agent?.exists ? await v.positions(agent.account, refs).catch(() => []) : [];
    const held = refs.map((ref) => {
      const a = own.find((x) => x.ref === ref), b = auto.find((x) => x.ref === ref);
      return { ref, yes: (a?.yes ?? 0) + (b?.yes ?? 0), no: (a?.no ?? 0) + (b?.no ?? 0), autoYes: b?.yes ?? 0, autoNo: b?.no ?? 0 };
    });
    const trades = d.visitorTrades.filter((t) => t.wallet === key);
    const lastSource = (pda: string) => [...d.receipts].reverse().find((r) => r.signal.marketPda === pda && r.signal.sourceType === "market_prob")?.signal.pSource ?? null;

    const positions = d.markets.map((m, i) => {
      const h = held.find((x) => x.ref === m.pda) ?? { yes: 0, no: 0 };
      const pAmm = accts[i]?.price ?? null, pSource = lastSource(m.pda);
      const spent = trades.filter((t) => t.marketPda === m.pda).reduce((a, t) => a + t.usdc, 0);
      const value = (p: number | null) => (p == null ? null : Number((h.yes * p + h.no * (1 - p)).toFixed(4)));
      return { pda: m.pda, name: m.name, yes: h.yes, no: h.no, pAmm, pSource, spentHere: Number(spent.toFixed(2)), valueAtAmm: value(pAmm), valueAtSource: value(pSource) };
    }).filter((p) => p.yes > 0 || p.no > 0 || p.spentHere > 0);

    const copies = trades.filter((t) => t.copyOf).map((t) => {
      const r = d.receipts.find((x) => x.id === t.copyOf);
      return { tx: t.tx, ts: t.ts, side: t.side, usdc: t.usdc, receiptId: t.copyOf!, headline: r?.headline ?? "", agentAvg: r?.execution?.avgPrice ?? null, maxAvg: r?.risk.mandate?.maxAvgPrice ?? null, marketPda: t.marketPda };
    }).reverse();

    // Decisions from the last two days that clear this visitor's own rails and that it has not copied yet.
    const s = member.strategy;
    const copied = new Set(trades.map((t) => t.copyOf).filter(Boolean));
    const live = new Set(d.markets.filter((_, i) => accts[i] && !accts[i]!.resolved && !accts[i]!.expired).map((m) => m.pda));
    const fits = (sourceId: string, edgeNet: number) => !s || (edgeNet * 10_000 >= s.minEdgeBps && (!s.onlyFavorites || member.favorites.includes(sourceId)));
    const matches = d.receipts.filter((r) => Date.now() - r.ts < 48 * 3600_000 && (r.outcome === "COPIED" || r.outcome === "PAPER") && r.risk.mandate
      && live.has(r.signal.marketPda) && !copied.has(r.id) && fits(r.signal.sourceId, r.risk.costs.edgeNet))
      .slice(-12).reverse()
      .map((r) => {
        // The side's price now, before fee and impact: if it is already past the agent's limit, the copy cannot go through.
        const p = accts[d.markets.findIndex((m) => m.pda === r.signal.marketPda)]?.price;
        const priceNow = p == null ? null : r.signal.side === "yes" ? p : 1 - p;
        const open = priceNow != null && priceNow < r.risk.mandate!.maxAvgPrice;
        return { id: r.id, ts: r.ts, headline: r.headline, sourceId: r.signal.sourceId, marketPda: r.signal.marketPda, side: r.signal.side, maxAvgPrice: r.risk.mandate!.maxAvgPrice, edgeNet: r.risk.costs.edgeNet, favorite: member.favorites.includes(r.signal.sourceId), priceNow, open };
      })
      .sort((a, b) => Number(b.open) - Number(a.open) || Number(b.favorite) - Number(a.favorite));

    // The autopilot: is it available here, the visitor's agent account and whether its role is granted, limits, log.
    const spent = spentBy(d, key, Date.now());
    const agentBal = agent?.exists && v.balancesOf ? await v.balancesOf(agent.account).catch(() => null) : null;
    const autopilot = {
      available: ag.live(), provider: ag.name, account: agent?.account ?? null, slot: agent?.slot ?? 0, taken: agent?.taken ?? 0, agentKey: ag.agentAddress?.() ?? null, exists: agent?.exists ?? false, granted: agent?.active ?? false,
      balance: agentBal?.quote ?? 0,
      rules: signedIn ? member.autopilot ?? null : null, spent: signedIn ? { day: Number(spent.day.toFixed(2)), total: Number(spent.total.toFixed(2)) } : { day: 0, total: 0 },
      log: signedIn ? d.autopilotLog.filter((n) => n.wallet === key).slice(-12).reverse() : [],
    };

    const geo = geoOf(req.headers);
    // This wallet's practice, marked at the last source price the desk recorded for each market.
    const pr = signedIn && member.practice ? rulesFor(d, member.practice.template, key) : null;
    const marks = new Map(d.markets.flatMap((m) => { const p = lastSource(m.pda); return p == null ? [] : [[m.pda, p] as [string, number]]; }));
    const feeBps = feeConfig().bps;
    // Valued like the desk's own record: what selling back into the pool would pay now.
    const exitNow = await exitFn(d);
    const practice = pr && member.practice ? { template: member.practice.template, name: pr.name, rule: pr.describe, since: member.practice.since, stakeUsdc: member.practice.stakeUsdc,
      result: runPractice(pr.rules, { receipts: forRecords(d), since: member.practice.since, stakeUsdc: member.practice.stakeUsdc, pSourceNow: marks, feeBps, exitNow }) } : null;
    // The marketplace from this wallet's side: its profile, its strategies (published or not), and what it follows.
    const social = {
      profile: d.profiles[key] ?? null,
      // Signed in: all of its own strategies, as their owner. Otherwise: only the published ones, as anyone sees them.
      strategies: Object.values(d.strategies).filter((s) => s.owner === key && (signedIn || s.publishedAt)).map((s) => strategyCard(d, s, { marks, feeBps, exitNow, viewer: signedIn ? key : undefined })),
      following: !signedIn ? [] : d.follows.filter((f) => f.follower === key).flatMap((f) => {
        const s = d.strategies[f.strategyId];
        return s ? [{ ...strategyCard(d, s, { marks, feeBps, exitNow, viewer: key }), paidUntil: f.paidUntil ?? null, active: activeFollow(f, s.priceUsdc) }] : [];
      }),
    };
    const pro = { usdPerMonth: PRO.usdPerMonth, joined: signedIn && d.waitlist.some((w) => w.wallet === key), count: d.waitlist.length };
    return { wallet: key, session: signedIn, member, positions, copies, matches, autopilot, limits: MEMBER_LIMITS, geo, pro, practice, social };
  });
  // Per-wallet answers must never sit in a shared cache.
  res.headers.set("cache-control", "private, no-store");
  return res;
}

/** Save favorites and strategy. Only the wallet itself can: the body carries its signature over the exact payload. */
export async function POST(req: Request) {
  if (!(await allowShared(req, "me-save", 20))) return tooMany();
  const b = (await req.json().catch(() => ({}))) as { wallet?: string; ts?: number; payload?: MemberPayload; signature?: string };
  return handle(async () => {
    const v = venue();
    if (!v.verifySignedMessage) throw new Error("this venue cannot check wallet signatures");
    const key = v.normalizeAddress(String(b.wallet));
    const ts = Number(b.ts);
    if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > MEMBER_LIMITS.maxAgeMs) throw new Error(msg("that signature is too old: sign again"));
    if (!b.payload || typeof b.signature !== "string") throw new Error(msg("missing payload or signature"));
    if (!v.verifySignedMessage(key, memberMessage(key, ts, b.payload), b.signature)) throw new Error(msg("the signature does not match this wallet"));
    // A save replaces the stored settings: it must come from a page that loaded them, i.e. one signed in as this wallet.
    if (sessionsOn() && sessionWallet(req) !== key) throw new Error(msg("sign in with this wallet first, so your saved settings load before you change them"));
    const d = load();
    const clean = cleanPayload(b.payload, new Set(d.sources.map((s) => s.id)));
    const prev = d.members[key];
    if (prev && prev.updatedAt >= ts) throw new Error(msg("a newer save is already stored"));
    if (!prev && Object.keys(d.members).length >= 5000) throw new Error(msg("the desk is full of members for now"));
    // A save that doesn't mention the autopilot (an older page) keeps whatever was signed before.
    // A practice may only run a template or a strategy this wallet can see (free, its own, or subscribed).
    if (clean.practice && !rulesFor(d, clean.practice.template, key)) throw new Error(msg("subscribe to that strategy first"));
    if (clean.autopilot?.follow && !rulesFor(d, clean.autopilot.follow, key)) throw new Error(msg("follow or subscribe to that strategy before the autopilot can follow it"));
    // Same for the practice; a new strategy or amount starts counting now, an unchanged one keeps its start.
    const was = prev?.practice ?? null;
    const practice = b.payload.practice === undefined ? was
      : clean.practice ? { ...clean.practice, since: was && was.template === clean.practice.template && was.stakeUsdc === clean.practice.stakeUsdc ? was.since : ts } : null;
    d.members[key] = { favorites: clean.favorites, strategy: clean.strategy, autopilot: b.payload.autopilot === undefined ? prev?.autopilot ?? null : clean.autopilot, practice, updatedAt: ts };
    log("desk", `Visitor ${key.slice(0, 4)}…${key.slice(-4)} saved its desk (${clean.favorites.length} favorite${clean.favorites.length === 1 ? "" : "s"}${clean.strategy ? `, edge ≥ ${(clean.strategy.minEdgeBps / 100).toFixed(1)} pts, ${clean.strategy.stakeUsdc} ${NET.unit} a copy` : ""})`);
    save();
    return { ok: true, member: d.members[key] };
  }, { write: true, lock: true });
}
