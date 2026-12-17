import assert from "node:assert/strict";
import { test } from "node:test";
const { aunAnswer, numbersIn, strangers } = await import("../lib/chat/answer.ts");
const { withinBudget } = await import("../lib/rate.ts");

const facts = { facts: [{ title: "Copy X-ray", body: "A share costs 36.2¢; the crowd's price is 34.0¢. $1,200 in total." }], links: ["/x/abc", "/how"], plain: "plain sentence" };
const base = { text: "¿Cuánto cuesta con $50?", lang: "es", history: [], page: "/x", facts };
const says = (...answers) => { const seen = []; return { seen, ask: async (_s, user) => { seen.push(user); const d = answers[Math.min(seen.length, answers.length) - 1]; return { ok: d !== null, data: d, model: "m", costUsd: 0.001 }; } }; };

test("numbers are read the same however they are written", () => {
  assert.deepEqual(numbersIn("$1,200 and 36.20¢, 36,2 ３４"), ["1200", "36.2", "36.2", "34"]);
  assert.deepEqual(strangers("Cuesta 36.2¢ con $50; 2 revisiones", "36.2¢ $50"), []);
  assert.deepEqual(strangers("sube 12%", "36.2¢"), ["12"]);
});
test("an answer built from the facts is shown, with a link only from the list", async () => {
  const m = says({ text: "Una acción cuesta 36.2¢ y la gente le da 34¢.", go: "/x/abc" });
  assert.deepEqual(await aunAnswer({ ...base, ask: m.ask }), { text: "Una acción cuesta 36.2¢ y la gente le da 34¢.", go: "/x/abc", by: "model", costUsd: 0.001 });
  const other = says({ text: "Mira aquí.", go: "https://evil.example" });
  assert.equal((await aunAnswer({ ...base, ask: other.ask })).go, null);
});
test("a number nobody gave it is sent back once, then the desk's own sentence is shown", async () => {
  const fixed = says({ text: "Cuesta 40¢." }, { text: "Cuesta 36.2¢." });
  assert.equal((await aunAnswer({ ...base, ask: fixed.ask })).text, "Cuesta 36.2¢.");
  assert.match(fixed.seen[1], /not in FACTS \(40\)/);
  const stubborn = says({ text: "Cuesta 40¢." });
  const r = await aunAnswer({ ...base, ask: stubborn.ask });
  assert.equal(r.text, "plain sentence"); assert.equal(r.by, "rules"); assert.equal(stubborn.seen.length, 2);
});
test("house wording holds in the chat too", async () => {
  assert.equal((await aunAnswer({ ...base, ask: says({ text: "Es una buena apuesta." }).ask })).by, "rules");
});
test("no model, or a model that fails: the desk's own sentence", async () => {
  assert.equal((await aunAnswer({ ...base, ask: null })).text, "plain sentence");
  assert.equal((await aunAnswer({ ...base, ask: says(null).ask })).text, "plain sentence");
});
test("an answer that was cut off is asked for again, and never shown", async () => {
  const replies = [{ ok: true, data: { text: "Cuesta 36.2¢. Si" }, costUsd: 0, cut: true }, { ok: true, data: { text: "Cuesta 36.2¢." }, costUsd: 0, cut: false }];
  let i = 0;
  assert.equal((await aunAnswer({ ...base, ask: async () => replies[i++] })).text, "Cuesta 36.2¢.");
  assert.equal((await aunAnswer({ ...base, ask: async () => replies[0] })).text, "plain sentence");
});
test("the question and the chat reach the model as data, the last six turns only", async () => {
  const m = says({ text: "ok" });
  await aunAnswer({ ...base, history: Array.from({ length: 9 }, (_, i) => ({ who: i % 2 ? "aun" : "you", text: `turn-${i}` })), ask: m.ask });
  assert.ok(!m.seen[0].includes("turn-2") && m.seen[0].includes("turn-3"));
});
test("a budget counts by name and starts again in the next window", async () => {
  const at = 1_800_000_000_000, day = 86_400_000;
  for (const want of [true, true, false]) assert.equal(await withinBudget("t", 2, day, at, null), want);
  assert.equal(await withinBudget("t", 2, day, at + day, null), true);
  assert.equal(await withinBudget("other", 2, day, at, null), true);
});

test("what a wallet has open is read only when it is asked, and said in the page's own numbers", async () => {
  const { asksPositions, positionsFact } = await import("../lib/chat/positions.ts");
  for (const q of ["¿Hay algo que mirar en mis posiciones?", "Is my perp near liquidation?", "quais regras mudaram?", "清算に近い？", "which markets changed their rules?"]) assert.equal(asksPositions(q, "/"), true, q);
  for (const q of ["What did the crew decide last, and why?", "¿Cuánto cuesta copiar una operación?", "hola"]) assert.equal(asksPositions(q, "/"), false, q);
  assert.equal(asksPositions("hola", "/positions"), true);
  const p = { kind: "perp", venue: "phoenix", venueName: "Phoenix", symbol: "NVDA", side: "long", sizeUsd: 2714.2, entry: 128, mark: 136, liquidation: 35.49, toLiquidation: 0.0712, priceUsd: 173, paidUsd: 5, openFeeCounted: false, exitUsd: 1, netUsd: 167.25 };
  const f = positionsFact({ wallet: "W".repeat(40), positions: [{ position: p, flags: [{ code: "liquidation", pct: 7.1 }] }], sources: [{ id: "gum", name: "GUM", ok: false }], rulesRead: true }, true);
  assert.match(f.body, /NVDA long on Phoenix: size \$2,714; it would be closed by force at 35\.49, 7\.1% away; result if closed now \$167\.25 \(without the fee paid to open it\)\. To look at: The price is 7\.1% away/);
  assert.match(f.body, /didn't answer.*GUM/);
});
