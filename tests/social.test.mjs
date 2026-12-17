import assert from "node:assert/strict";
const { cleanLinks, cleanProfile, cleanRules, cleanStrategy, splitPayment, activeFollow, checkFollowRoom, describeRules, roomForPaid, socialMessage, SOCIAL } = await import("../lib/social.ts");
const { canSee, followersOf, rulesFor, strategyCard, marketplace } = await import("../lib/social-view.ts");

let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok", name); };
const now = 1_800_000_000_000, H = 3_600_000;

t("social links become handles or https URLs; anything else is dropped", () => {
  assert.deepEqual(cleanLinks({ x: "https://x.com/julio_mcruz?s=1", telegram: "@miokuri", farcaster: "https://warpcast.com/perkos", website: "perkos.xyz" }),
    { x: "julio_mcruz", telegram: "miokuri", farcaster: "perkos", website: "https://perkos.xyz/" });
  assert.deepEqual(cleanLinks({ x: "<script>", website: "javascript:alert(1)" }), {});
  assert.deepEqual(cleanLinks({ website: "http://insecure.example" }), {});
});
t("profiles need a name; text is trimmed and capped", () => {
  assert.throws(() => cleanProfile({ name: " a " }));
  const p = cleanProfile({ name: "  Julio  ", bio: "x".repeat(400) });
  assert.equal(p.name, "Julio"); assert.equal(p.bio.length, SOCIAL.bioMax);
});
t("rules are clamped to sane bounds; all sources means any", () => {
  const r = cleanRules({ sources: ["market_prob", "wallet", "x_call"], minEdge: 5, minPrice: -1, maxPrice: 3, perDay: 99 });
  assert.deepEqual(r, { sources: "any", minEdge: 0.1, minPrice: 0, maxPrice: 1, perDay: 10 });
  assert.deepEqual(cleanRules({ sources: ["wallet"], minEdge: 0.02, minPrice: 0.2, maxPrice: 0.8, perDay: 3 }).sources, ["wallet"]);
});
t("strategies need a name and an offered price", () => {
  assert.throws(() => cleanStrategy({ name: "ab", priceUsdc: 0 }));
  assert.throws(() => cleanStrategy({ name: "Good one", priceUsdc: 3 }));
  assert.equal(cleanStrategy({ name: "Good one", priceUsdc: 5, base: "nope" }).base, "careful");
});
t("a paid follow pays the creator 80% and Miokuri the rest, to the unit", () => {
  assert.deepEqual(splitPayment(5), { creator: 4, miokuri: 1 });
  assert.deepEqual(splitPayment(1), { creator: 0.8, miokuri: 0.2 });
});
t("follows: free ones never expire, paid ones until paidUntil", () => {
  assert.equal(activeFollow({ follower: "a", strategyId: "s1", ts: 0 }, 0, now), true);
  assert.equal(activeFollow({ follower: "a", strategyId: "s1", ts: 0 }, 5, now), false, "followed while free, then priced");
  assert.equal(activeFollow({ follower: "a", strategyId: "s1", ts: 0, paidUntil: now - 1 }, 5, now), false);
});
t("a wallet has a ceiling of follows; a paid one takes the place of its oldest one that isn't a running subscription", () => {
  const many = Array.from({ length: SOCIAL.maxFollowsPerWallet }, (_, i) => ({ follower: "a", strategyId: `s${i}`, ts: i + 1, ...(i === 0 ? { paidUntil: now + 1 } : {}) }));
  assert.throws(() => checkFollowRoom(many, "a")); assert.doesNotThrow(() => checkFollowRoom(many, "b"));
  const left = roomForPaid(many, "a", now);
  assert.equal(left.length, SOCIAL.maxFollowsPerWallet - 1);
  assert.ok(left.some((f) => f.strategyId === "s0") && !left.some((f) => f.strategyId === "s1"));
  assert.equal(roomForPaid(many, "b", now), many);
});
t("the signed message says it cannot move funds", () => {
  assert.match(socialMessage("W", 1, "publish", { id: "s1" }), /cannot move funds/);
  assert.match(describeRules({ sources: ["wallet"], minEdge: 0.02, minPrice: 0.2, maxPrice: 0.8, perDay: 3 }), /Tracked wallets with at least 2.0 points.*20¢ and 80¢.*3 a day/);
});

const rules = { sources: "any", minEdge: 0.005, minPrice: 0, maxPrice: 1, perDay: 10 };
const desk = () => ({
  receipts: [{ id: "r1", ts: now - 2 * H, outcome: "NOT_COPIED", signal: { side: "yes", marketPda: "M1", sourceType: "market_prob" }, risk: { pAmm: 0.4, costs: { totalCost: 0.01, edgeNet: 0.05 } } }],
  profiles: { C: { name: "Creator", bio: "", links: { x: "c" }, updatedAt: 1 } },
  strategies: {
    s1: { id: "s1", owner: "C", name: "Free one", description: "", rules, base: "bold", priceUsdc: 0, createdAt: now - 3 * H, publishedAt: now - 3 * H, updatedAt: 1 },
    s2: { id: "s2", owner: "C", name: "Paid one", description: "", rules, base: "bold", priceUsdc: 5, createdAt: now - 3 * H, publishedAt: now - 3 * H, updatedAt: 1 },
    s3: { id: "s3", owner: "C", name: "Draft", description: "", rules, base: "bold", priceUsdc: 0, createdAt: now, publishedAt: null, updatedAt: 1 },
  },
  follows: [{ follower: "F", strategyId: "s2", ts: now - H, paidUntil: now + H }, { follower: "G", strategyId: "s2", ts: now - 40 * 24 * H, paidUntil: now - H }],
});
const marks = new Map([["M1", 0.5]]);

t("paid rules and picks are shown only to the owner and active subscribers", () => {
  const d = desk();
  assert.equal(canSee(d, d.strategies.s2, "F", now), true);
  assert.equal(canSee(d, d.strategies.s2, "G", now), false, "expired");
  assert.equal(canSee(d, d.strategies.s2, "C", now), true, "owner");
  assert.equal(canSee(d, d.strategies.s2, undefined, now), false);
  const pub = strategyCard(d, d.strategies.s2, { marks, feeBps: 50, now });
  assert.equal(pub.rules, null); assert.equal(pub.describe, null); assert.deepEqual(pub.record.recent, []);
  assert.equal(pub.record.trades, 1, "the record itself is public");
  assert.equal(followersOf(d, d.strategies.s2, now), 1);
  assert.equal(rulesFor(d, "strategy:s2", "G", now), null); assert.ok(rulesFor(d, "strategy:s2", "F", now));
  assert.ok(rulesFor(d, "careful", "anyone"));
  d.follows.push({ follower: "H", strategyId: "s1", ts: now - H });
  assert.equal(canSee({ ...d }, { ...d.strategies.s1, priceUsdc: 5 }, "H", now), false, "followed it while it was free");
});
t("the marketplace lists published strategies only", () => {
  const ids = marketplace(desk(), { marks, feeBps: 50 }).map((c) => c.id).sort();
  assert.deepEqual(ids, ["s1", "s2"]);
});

console.log(`${n} social tests passed`);
