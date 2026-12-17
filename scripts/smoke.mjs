#!/usr/bin/env node
// Smoke test of a running Miokuri: the pages, the share cards, the public APIs, the closed ones, and a receipt checked
// against Solana without trusting the site. Read-only: it never asks for a turn, a trade or a check that gets saved.
//   node scripts/smoke.mjs                        → https://www.miokuri.xyz
//   node scripts/smoke.mjs http://localhost:3000
import { createHash } from "node:crypto";

const BASE = (process.argv.slice(2).find((a) => a.startsWith("http")) ?? "https://www.miokuri.xyz").replace(/\/$/, "");
const RPC = { devnet: "https://api.devnet.solana.com", mainnet: "https://api.mainnet-beta.solana.com" };
const XRAY = "57241d327c3d"; // a saved Copy X-ray

let failed = 0, warned = 0;
const ok = (name, detail = "") => console.log(`  ok    ${name}${detail ? "  · " + detail : ""}`);
const warn = (name, detail = "") => { warned++; console.log(`  warn  ${name}${detail ? "  · " + detail : ""}`); };
const check = (cond, name, detail = "") => { if (cond) return ok(name, detail); failed++; console.log(`  FAIL  ${name}${detail ? "  · " + detail : ""}`); };
// A browser's name, new on each run: the day's free pages (lib/door.ts) are counted per browser.
const UA = `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Check/${Date.now()}`;
const get = async (path, init) => {
  const res = await fetch(BASE + path, { redirect: "manual", signal: AbortSignal.timeout(30_000), ...init, headers: { "user-agent": UA, ...init?.headers } });
  return { status: res.status, type: res.headers.get("content-type") ?? "", body: await res.text(), headers: res.headers };
};
const json = async (path, init) => { const r = await get(path, init); try { return { ...r, data: JSON.parse(r.body) }; } catch { return { ...r, data: null }; } };
async function section(title, fn) {
  console.log(`\n${title}`);
  try { await fn(); } catch (e) { check(false, title, String(e?.message ?? e)); }
}
const visible = (html) => html.replace(/<(script|style)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ");

console.log(`Miokuri smoke test → ${BASE}`);
let state = null;

await section("Health and the agents", async () => {
  const h = await json("/api/health");
  check(h.status === 200 && h.data?.ok === true, "/api/health", `HTTP ${h.status}`);
  for (const [name, c] of Object.entries(h.data?.checks ?? {})) (c.level === "warn" ? warn : (n, d) => check(c.level === "ok", n, d))(`health: ${name}`, c.code);
  const s = await json("/api/state");
  state = s.data;
  check(s.status === 200 && state?.receipts?.length > 0, "/api/state has receipts", `${state?.totals?.receipts} in all, turn ${state?.turn}`);
  check(state?.network === h.data?.network, "the desk and health name the same network", state?.network);
});

await section("Position check and rule changes (mainnet, read-only)", async () => {
  const p = await json("/api/positions?wallet=4uremahnJMbAiKJZV5zmftaYhjc78hX2jcGvtPqh2txv");
  // Past the day's free calls from this connection the right answer is the price: nothing more can be read today.
  const spent = p.status === 402;
  if (spent) warn("/api/positions asks for payment: today's free calls from here are used up", "HTTP 402");
  else check(p.status === 200 && Array.isArray(p.data?.positions), "/api/positions answers", `HTTP ${p.status}`);
  for (const s of p.data?.sources ?? []) (s.ok ? ok : warn)(`market read: ${s.name}`);
  const r = await json("/api/rules");
  if (r.status !== 402) check(r.status === 200 && Array.isArray(r.data?.changes), "/api/rules answers", `${r.data?.count} changes since ${r.data?.watchingSince}`);
  const min = (Date.now() - Date.parse(r.data?.lastRead ?? "")) / 60_000;
  if (r.status !== 402) (min < 130 ? ok : warn)("rules read in the last two hours", Number.isFinite(min) ? `${Math.round(min)} min ago` : "never");
  check((await get("/api/positions?wallet=abc")).status === 400, "a wrong address is refused");
  check((await get("/api/cron/rules")).status === 401, "/api/cron/rules is closed");
  check((await get("/api/cron/alerts")).status === 401, "/api/cron/alerts is closed");
  check((await get("/api/telegram/webhook", { method: "POST", body: "{}" })).status === 403, "the bot's webhook only takes Telegram's messages");
  const al = await json("/api/alerts");
  (al.data?.telegram ? ok : warn)("alerts on Telegram", al.data?.telegram ? "on" : "off (no bot yet)");
});

await section("Pages and share cards", async () => {
  const id = state.receipts[0].id;
  for (const path of ["/", "/x", "/positions", `/x/${XRAY}`, `/r/${id}`]) {
    const r = await get(path);
    check(r.status === 200, path, `HTTP ${r.status}`);
    // House wording: a trade is a trade.
    const word = visible(r.body).match(/\b(bets?|betting|winnings)\b/i);
    check(!word, `${path}: house wording`, word ? `says "${word[0]}"` : "");
  }
  for (const path of ["/opengraph-image", `/r/${id}/opengraph-image`, `/x/${XRAY}/opengraph-image`]) {
    const r = await get(path);
    check(r.status === 200 && r.type.startsWith("image/"), path, `HTTP ${r.status} ${r.type}`);
  }
  const robots = await get("/robots.txt"), map = await get("/sitemap.xml");
  check(robots.status === 200 && /sitemap/i.test(robots.body), "/robots.txt names the sitemap");
  check(map.status === 200 && map.body.includes("<loc>"), "/sitemap.xml", `${(map.body.match(/<loc>/g) ?? []).length} urls`);
  check((await get("/r/nope-0")).status === 404, "an unknown receipt is a 404");
});

await section("A receipt, checked against Solana", async () => {
  const r = state.receipts.find((x) => x.anchor?.tx);
  if (!r) return warn("no anchored receipt in the latest ones");
  const raw = await get(`/api/receipt/${r.id}?raw=1`);
  const root = createHash("sha256").update(raw.body).digest("hex");
  check(root === r.root, `${r.id}: the hash of its bytes is its root`, root.slice(0, 12) + "…");
  const rpc = RPC[r.anchor.network ?? state.network];
  const res = await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: [r.anchor.tx, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "confirmed" }] }) }).catch(() => null);
  const tx = res?.ok ? (await res.json()).result : null;
  // A public node that does not answer, or keeps no history, proves nothing either way.
  if (!tx) return warn(`${r.id}: the public Solana node gave no transaction`, `HTTP ${res?.status ?? "none"}`);
  check(JSON.stringify(tx.transaction.message.instructions).includes(root), `${r.id}: the memo on Solana carries that root`);
});

await section("Languages", async () => {
  const words = { en: "How it works", es: "Cómo funciona", pt: "Como funciona", ja: "しくみ" };
  for (const [l, word] of Object.entries(words)) {
    const path = `${l === "en" ? "" : `/${l}`}/how`, r = await get(path);
    check(r.status === 200 && new RegExp(`<html[^>]* lang="${l}"`).test(r.body) && r.body.includes(word), `${path} is in its language`, `HTTP ${r.status}`);
  }
  for (const path of ["/es", "/pt/x", "/ja/terms", "/contact"]) { const r = await get(path); check(r.status === 200, path, `HTTP ${r.status}`); }
  const go = await fetch(BASE + "/x?s=xm", { redirect: "manual", headers: { "accept-language": "es-MX,es;q=0.9" } });
  check(go.status === 307 && new URL(go.headers.get("location"), BASE).pathname === "/es/x" && go.headers.get("location").includes("s=xm"), "a browser in Spanish is sent to /es, with its link intact", `HTTP ${go.status}`);
});

await section("Closed doors", async () => {
  for (const path of ["/api/cron/turn", "/api/cron/autopilot", "/api/cron/aun", "/api/aun"]) {
    const r = await get(path);
    check(r.status === 401, `${path} needs the scheduler's secret`, `HTTP ${r.status}`);
  }
  const c = await get("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: '{"text":"hi"}' });
  check(c.status === 401, "/api/chat needs a signed-in wallet", `HTTP ${c.status}`);
  // In production, Vercel's firewall lets only a person's browser press Continue.
  const pass = await get("/api/pass?to=/");
  check([403, 429].includes(pass.status) && !pass.headers.get("set-cookie")?.includes("mk_pass"), "a program gets no pass", `HTTP ${pass.status}`);
  if (BASE.startsWith("https:")) check(pass.headers.get("x-vercel-mitigated") === "challenge", "Vercel checks who presses Continue");
  // An empty body changes nothing even if the door were open.
  const m = await get("/api/mirror", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  check(m.status === 403, "/api/mirror is for the owner", `HTTP ${m.status}`);
});

console.log(`\n${failed ? `${failed} failed` : "All good"}${warned ? `, ${warned} to look at` : ""}`);
process.exit(failed ? 1 : 0);
