import { sessionWallet, sessionsOn } from "@/lib/session";
import { allowShared, tooMany } from "@/lib/rate";
import { NET } from "@/lib/network";
import { load, log, save, withLock } from "@/lib/store";
import { venue } from "@/lib/wiring";
import { handle } from "@/lib/http";
import { msg } from "@/lib/i18n";
import { feeConfig } from "@/lib/fees";
import { SOCIAL, checkFollowRoom, cleanProfile, cleanStrategy, roomForPaid, socialMessage, splitPayment, type Follow } from "@/lib/social";

export const maxDuration = 60;

/**
 * The strategy marketplace's writes. Every action but "subscribe" is a message the wallet signs (it cannot move
 * funds); "subscribe" is a payment the follower already signed and sent, which is read back from the chain before
 * anything is recorded, for the browser signed in as the wallet that paid.
 *
 *  profile      {name, bio, links}                       save the creator's public profile
 *  create       {name, description, rules, base, price}  a new strategy, private, recording from now on
 *  update       {id, name, description, price}           change words or price (rules are fixed once created)
 *  publish      {id} / unpublish {id}                    list it in the marketplace or take it down
 *  follow       {id} / unfollow {id}                     free strategies (unfollow works for any)
 *  subscribe    {id, tx}                                 a paid follow for 30 days
 */
export async function POST(req: Request) {
  if (!(await allowShared(req, "social", 30))) return tooMany();
  const b = (await req.json().catch(() => ({}))) as { wallet?: string; ts?: number; action?: string; payload?: Record<string, unknown>; signature?: string; tx?: string };
  // A paid follow is checked on the chain first, outside the writer lock (the chain may be slow), then recorded under it.
  if (b.action === "subscribe") return handle(() => {
    const wallet = venue().normalizeAddress(String(b.wallet));
    // Payments are public on the chain and don't name the strategy: only the payer says which one theirs is for.
    if (sessionsOn() && sessionWallet(req) !== wallet) throw new Error(msg("sign in with this wallet first"));
    return subscribe(wallet, String((b.payload ?? {}).id), String(b.tx));
  }, { write: true });
  return handle(async () => {
    const v = venue();
    const wallet = v.normalizeAddress(String(b.wallet));
    const action = String(b.action);
    const p = (b.payload ?? {}) as Record<string, unknown>;

    if (!v.verifySignedMessage) throw new Error(msg("this venue cannot check wallet signatures"));
    const ts = Number(b.ts);
    if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > SOCIAL.maxAgeMs) throw new Error(msg("that signature is too old: sign again"));
    if (typeof b.signature !== "string" || !v.verifySignedMessage(wallet, socialMessage(wallet, ts, action, p), b.signature)) throw new Error(msg("the signature does not match this wallet"));
    // And from a browser signed in as that wallet: a captured signature replayed from somewhere else does nothing.
    if (sessionsOn() && sessionWallet(req) !== wallet) throw new Error(msg("sign in with this wallet first"));

    const d = load();
    const mine = (id: unknown) => {
      const s = d.strategies[String(id)];
      if (!s || s.owner !== wallet) throw new Error(msg("that strategy isn't yours"));
      return s;
    };
    const short = `${wallet.slice(0, 4)}…${wallet.slice(-4)}`;

    if (action === "profile") {
      if (d.profiles[wallet]?.updatedAt >= ts) throw new Error(msg("a newer save is already stored"));
      if (!d.profiles[wallet] && Object.keys(d.profiles).length >= SOCIAL.maxProfiles) throw new Error(msg("the marketplace is full of creators for now"));
      d.profiles[wallet] = { ...cleanProfile(p), updatedAt: ts };
      log("desk", `Creator ${short} saved a profile`);
    } else if (action === "create") {
      if (!d.profiles[wallet]) throw new Error(msg("create your profile first"));
      const own = Object.values(d.strategies).filter((s) => s.owner === wallet);
      if (own.length >= SOCIAL.maxStrategiesPerCreator) throw new Error(`at most ${SOCIAL.maxStrategiesPerCreator} strategies per creator`);
      if (Object.keys(d.strategies).length >= SOCIAL.maxStrategies) throw new Error(msg("the marketplace is full of strategies for now"));
      const c = cleanStrategy(p);
      const id = `s${++d.strategySeq}`;
      // The record starts now: a strategy is only ever judged on decisions made after it existed.
      d.strategies[id] = { id, owner: wallet, ...c, createdAt: Date.now(), publishedAt: null, updatedAt: ts };
      log("desk", `Creator ${short} created strategy "${c.name}" (${id})`);
      save();
      return { ok: true, id };
    } else if (action === "update") {
      const s = mine(p.id);
      const c = cleanStrategy({ ...s, ...p, rules: s.rules, base: s.base });
      Object.assign(s, { name: c.name, description: c.description, priceUsdc: c.priceUsdc, updatedAt: ts });
    } else if (action === "publish" || action === "unpublish") {
      const s = mine(p.id);
      if (action === "publish" && !d.profiles[wallet]) throw new Error(msg("create your profile first"));
      s.publishedAt = action === "publish" ? s.publishedAt ?? Date.now() : null;
      log("desk", `Creator ${short} ${action}ed "${s.name}"`);
    } else if (action === "follow") {
      const s = d.strategies[String(p.id)];
      if (!s?.publishedAt) throw new Error(msg("that strategy isn't published"));
      if (s.priceUsdc > 0) throw new Error(msg("this strategy is paid: subscribe instead"));
      if (s.owner === wallet) throw new Error(msg("that's your own strategy"));
      if (!d.follows.some((f) => f.follower === wallet && f.strategyId === s.id)) {
        checkFollowRoom(d.follows, wallet);
        d.follows.push({ follower: wallet, strategyId: s.id, ts: Date.now() });
      }
    } else if (action === "unfollow") {
      d.follows = d.follows.filter((f) => !(f.follower === wallet && f.strategyId === String(p.id)));
    } else {
      throw new Error(msg("unknown action"));
    }
    save();
    return { ok: true };
  }, { write: true, lock: true });
}

/** A paid follow: the follower's own transaction paid the creator their share and Miokuri the rest. */
async function subscribe(wallet: string, id: string, tx: string) {
  const v = venue();
  if (!v.verifyPayment) throw new Error(`${v.name} cannot check payments`);
  if (!v.isTxId(tx)) throw new Error(msg("that is not a transaction signature"));
  const d0 = load();
  const s = d0.strategies[id];
  if (!s?.publishedAt) throw new Error(msg("that strategy isn't published"));
  if (s.priceUsdc === 0) throw new Error(msg("this strategy is free: follow it instead"));
  if (s.owner === wallet) throw new Error(msg("that's your own strategy"));
  if (!SOCIAL.paid) throw new Error(msg("paid strategies aren't open yet"));
  // A payment buys one subscription, once: never again after an unfollow, a renewal, or for another strategy.
  if (d0.usedPayments.includes(tx) || d0.follows.some((f) => f.tx === tx)) throw new Error(msg("that payment is already recorded"));
  const want = splitPayment(s.priceUsdc), treasury = feeConfig().wallet;
  const paid = await v.verifyPayment({ tx, payer: wallet, to: [s.owner, treasury] });
  if (!paid.ok) throw new Error(`payment not recorded: ${paid.reason}`);
  if ((paid.received[s.owner] ?? 0) + 1e-6 < want.creator || (paid.received[treasury] ?? 0) + 1e-6 < want.miokuri) {
    throw new Error(`that payment doesn't match: the creator should get ${want.creator} and Miokuri ${want.miokuri}`);
  }
  return withLock(async () => {
    const d = load();
    if (d.usedPayments.includes(tx) || d.follows.some((f) => f.tx === tx)) throw new Error(msg("that payment is already recorded"));
    const prev = d.follows.find((f) => f.follower === wallet && f.strategyId === id);
    d.usedPayments.push(tx);
    // Paying again extends from whichever is later: now or the end of the current period.
    const from = Math.max(Date.now(), prev?.paidUntil ?? 0);
    const next: Follow = { follower: wallet, strategyId: id, ts: prev?.ts ?? Date.now(), paidUntil: from + SOCIAL.periodMs, tx, paid: s.priceUsdc };
    d.follows = [...roomForPaid(d.follows.filter((f) => f !== prev), wallet), next];
    log("desk", `${wallet.slice(0, 4)}…${wallet.slice(-4)} subscribed to "${s.name}" (${s.priceUsdc} ${NET.unit}, ${want.creator} to the creator)`);
    save();
    return { ok: true, paidUntil: next.paidUntil };
  }, 25_000);
}
