import { narrate, points, sideWord } from "../explain";
import { faq } from "../faq";
import { feeConfig } from "../fees";
import { EN, type Lang } from "../i18n";
import { getT } from "../i18n/dict";
import { NET } from "../network";
import { findReceipt, hydrate, load } from "../store";
import { checkWallet } from "../positions/check";
import { isWallet } from "../positions";
import { recorded } from "../rules";
import { changeWord, dayWord, VENUES } from "../rules/words";
import { asksPositions, onlyRules, positionsFact } from "./positions";
import type { Receipt } from "../types";
import { checkLink, getCheck, type LinkCheck } from "../xray";
import { parsePolymarketLink } from "../xray-math";
import { amountOf, paidOf, pickMarket, sideOf } from "../aun/parse";
import type { Fact, Facts } from "./answer";

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Everything Aun is allowed to know for one question: the receipt or the link it names, the page it was asked from, the
 * desk right now, the signed-in wallet's own desk, and how Miokuri works. All of it comes from reads the pages already
 * show; a question can only choose what to read, and the one thing it can create is a saved Copy X-ray.
 */
const WHAT_IS_LIQUIDATION = /(what is|what's|qu[eé] es|o que é|que significa).{0,12}(liquida)|清算とは/i;
const RECEIPT = /\br\d{1,7}-\d{1,9}\b/i;
const c1 = (x: number) => `${(x * 100).toFixed(1)}¢`;
const pc = (x: number) => `${(x * 100).toFixed(1)}%`;
const usd = (x: number) => `$${x.toFixed(2)}`;
const when = (ts: number) => { const m = Math.max(0, Math.round((Date.now() - ts) / 60_000)); return m < 90 ? `${m} minutes ago` : m < 2880 ? `${Math.round(m / 60)} hours ago` : `${Math.round(m / 1440)} days ago`; };

function receiptFact(r: Receipt, question: string): Fact {
  const c = r.risk.costs;
  return {
    title: `Decision ${r.id} (${when(r.ts)})`,
    body: [
      `Market: ${question}`, narrate(r as any).line,
      `Gap ${points(c.gapGross)}, total cost ${points(c.totalCost)}, left after costs ${c.edgeNet < 0 ? "minus " : ""}${points(c.edgeNet)}.`,
      `Checks: ${r.risk.gates.map((g) => `${g.id} ${g.pass ? "passed" : "failed"} (${g.detail})`).join("; ")}.`,
      r.execution && !r.execution.error ? `Bought with ${usd(r.execution.amountInUsdc)} of ${NET.unit}, average price ${c1(r.execution.avgPrice)}.` : "No money moved.",
      r.anchor?.tx ? "Its hash is written on Solana; anyone can check it on the receipt's page." : "Its hash is not on Solana yet.",
    ].join("\n"),
  };
}

const VERDICT: Record<LinkCheck["verdict"], string> = {
  "low-cost": "low cost to copy right now", "let-go": "Miokuri would let it go: copying costs too much right now",
  "too-late": "too late: the price already ran above what the person being copied paid", "no-book": "nobody is selling that side right now",
};
function xrayFact(id: string, k: LinkCheck): Fact {
  const perp = k.perp ? (k.side === "yes" ? k.perp.perpYes : 1 - k.perp.perpYes) : null;
  return {
    title: `Copy X-ray ${id} (${when(k.at)})`,
    body: [
      `Market: ${k.question}`, `Side: ${k.side.toUpperCase()}, amount ${usd(k.usdc)}${k.theirPrice != null ? `, the person being copied paid ${c1(k.theirPrice)}` : ""}.`,
      `Verdict: ${VERDICT[k.verdict]}.`,
      k.avg != null ? `All in, a share costs ${c1(k.avg)}; the crowd's price is ${c1(k.mid)}${k.cost != null ? `; the difference is ${c1(k.cost)} a share` : ""}${k.share != null ? `, so ${pc(k.share)} of the money is gone on entry` : ""}.` : "",
      k.feeUsdc > 0 ? `Of that, Polymarket's fee is ${usd(k.feeUsdc)}.` : "",
      perp != null && k.perp ? `The ${k.perp.asset} perp market implies about ${pc(perp)} for that side.` : "",
      k.mirror ? "Miokuri watches this market on its own desk." : "Miokuri doesn't trade this market; this is only a cost check.",
    ].filter(Boolean).join("\n"),
  };
}

export async function gatherFacts(a: { text: string; history: string; page: string; lang: Lang; desk: any; me: any; wallet: string }): Promise<Facts> {
  const t = getT(a.lang);
  const facts: Fact[] = [], links: string[] = [];
  let plain = "";
  await hydrate();
  const d = load();
  const nameOf = (pda: string) => d.markets.find((m) => m.pda === pda)?.name ?? "a market Miokuri watched";

  // 1. What the question names: a receipt id, or a Polymarket link. A follow-up may lean on the last one in the chat.
  const url = a.text.match(/https?:\/\/\S+/g)?.find((u) => parsePolymarketLink(u)) ?? a.text.match(/(?:www\.)?polymarket\.com\/\S+/)?.[0];
  const rid = (a.text.match(RECEIPT) ?? a.page.match(/\/r\/(r\d{1,7}-\d{1,9})/)?.slice(1) ?? a.history.match(RECEIPT))?.[0]?.toLowerCase();
  if (url) {
    const m = { text: a.text, urls: [url] } as Parameters<typeof sideOf>[0] & { urls: string[] };
    try {
      const input = { url, side: sideOf(m), usdc: amountOf(m), theirPrice: paidOf(m) };
      let out = await checkLink(input);
      if ("choose" in out) { const slug = pickMarket(out.choose, m); if (slug) out = await checkLink({ ...input, market: slug }); }
      if ("choose" in out) {
        facts.push({ title: "That link holds several markets", body: `It has ${out.total}. The person should paste the link of one market. The most traded: ${out.choose.slice(0, 6).map((c) => `"${c.question}" (YES ${pc(c.pYes)})`).join("; ")}.` });
        links.push("/x");
        plain = t("That link holds several markets. Paste the link of the one you want and I'll price it.");
      } else {
        facts.push(xrayFact(out.id, out.check)); links.push(`/x/${out.id}`);
        const k = out.check, side = sideWord(k.side, t);
        plain = k.avg == null ? t("Nobody is selling {side} on that market right now.", { side })
          : t("{side} costs {price} a share all in for ${usd}; the crowd's price is {crowd}.", { side, price: c1(k.avg), usd: String(k.usdc), crowd: c1(k.mid) });
      }
    } catch (e) {
      facts.push({ title: "The pasted link could not be read", body: (e as Error).message.slice(0, 160) });
      plain = t("I couldn't read that market right now. Try again in a minute, or open Copy X-ray and paste the link there.");
      links.push("/x");
    }
  }
  if (rid) {
    const r = await findReceipt(rid);
    if (r) {
      facts.push(receiptFact(r, nameOf(r.signal.marketPda))); links.push(`/r/${r.id}`);
      plain ||= narrate(r as any, "Polymarket", t).line;
    } else facts.push({ title: `Decision ${rid}`, body: "No decision has that id." });
  }
  const xid = a.page.match(/\/x\/([a-f0-9]{12})/)?.[1];
  if (xid && !url) { const k = await getCheck(xid); if (k) { facts.push(xrayFact(k.id, k.check)); links.push(`/x/${k.id}`); } }

  // 2. The desk now, from the same snapshot the page shows.
  const s = a.desk;
  if (s && !s.error) {
    facts.push({
      title: "The desk right now",
      body: [
        `Network: Solana ${NET.label}${NET.testMoney ? ", test money with no value" : ", real USDC"}. Turn ${s.turn}${s.lastTurnAt ? `, last one ${when(s.lastTurnAt)}` : ""}; it runs about every 5 minutes.${s.killSwitch ? " It is paused by its operator." : ""}`,
        `All time: ${s.totals.receipts} receipts; ${s.totals.cases.all} distinct trades looked at, ${s.totals.cases.letGo} let go; ${s.totals.copied} buys for ${usd(s.totals.spentUsdc)} in total.`,
        s.caps ? `Today it has spent ${usd(s.caps.spentToday)} of its daily limit of ${usd(s.caps.dailyCap)}.` : "",
        `Its bar: what is left after costs must be at least ${s.strategy ? points(s.strategy.minEdgeBps / 10_000) : "the minimum the Strategist sets"}.`,
      ].filter(Boolean).join("\n"),
    });
    facts.push({
      title: "Markets it watches",
      body: (s.markets ?? []).slice(0, 12).map((m: any) => `"${m.name}": crowd's chance of YES ${m.pSource == null ? "unknown" : pc(m.pSource)}, price on its Solana market ${m.pAmm == null ? "unknown" : c1(m.pAmm)}${m.perp ? `, the perp implies ${pc(m.perp.perpYes)}` : ""}`).join("\n") || "None open.",
    });
    const recent: Receipt[] = (s.receipts ?? []).slice(0, 8);
    facts.push({ title: "Its latest decisions, newest first", body: recent.map((r) => `${r.id} (${when(r.ts)}), "${nameOf(r.signal.marketPda)}": ${narrate(r as any).line}`).join("\n") || "None yet." });
    for (const r of recent) links.push(`/r/${r.id}`);
    if (!plain && recent[0]) plain = `${t("I can't put that in words right now. The desk's latest decision:")} ${narrate(recent[0] as any, "Polymarket", t).line}`;
  }

  // 3. The signed-in wallet's own desk (the private view the person sees on "My desk").
  if (a.me && !a.me.error) {
    const ap = a.me.autopilot, rules = ap?.rules;
    facts.push({
      title: "The person's own desk",
      body: [
        a.me.positions?.length ? `Holds: ${a.me.positions.filter((p: any) => p.yes > 0 || p.no > 0).map((p: any) => `"${p.name}" ${p.yes > 0 ? `${p.yes.toFixed(2)} YES` : ""}${p.no > 0 ? ` ${p.no.toFixed(2)} NO` : ""}${p.valueAtAmm != null ? `, worth about ${usd(p.valueAtAmm)} at the market's price` : ""}`).join("; ") || "nothing open"}.` : "Holds nothing here yet.",
        `Copies made: ${a.me.copies?.length ?? 0}. Decisions it could still copy now: ${a.me.matches?.filter((m: any) => m.open).length ?? 0}.`,
        rules?.on ? `Autopilot is on: up to ${usd(rules.perTradeUsdc)} a trade, ${usd(rules.perDayUsdc)} a day, ${usd(rules.totalUsdc)} in total; spent today ${usd(ap.spent.day)}, in total ${usd(ap.spent.total)}.` : "Autopilot is off.",
      ].join("\n"),
    });
    links.push("/?view=me");
  }

  // 4. What a wallet really has open on Solana mainnet: the one pasted in the question, or the person's own.
  if (asksPositions(a.text, a.page)) {
    const pasted = a.text.match(/[1-9A-HJ-NP-Za-km-z]{32,44}/g)?.find(isWallet), who = pasted ?? a.wallet;
    const [c, r] = await Promise.all([isWallet(who) ? checkWallet(who).catch(() => null) : null, recorded().catch(() => null)]);
    if (c && c.sources.some((x) => x.ok)) {
      facts.unshift(positionsFact(c, who === a.wallet)); links.unshift(`/positions?wallet=${who}`);
      const look = c.positions.filter((p) => p.flags.length).length;
      if (!url && !rid) plain = c.positions.length ? `${t.n(c.positions.length, "{n} position", "{n} positions")} · ${look ? t.n(look, "{n} with something to look at", "{n} with something to look at") : t("nothing to point out")}.` : t("No open positions in the markets that answered.");
    } else facts.unshift({ title: "The wallet's open positions", body: "The markets didn't answer right now. Try again in a minute." });
    const list = r?.changes.filter((x) => x.major).slice(0, 8) ?? [];
    if (!url && !rid && !pasted && WHAT_IS_LIQUIDATION.test(a.text)) plain = t("A liquidation is when a perps market closes a position by force: the price reached the level where the margin no longer covers the loss, and that margin is lost, all or most of it.");
    else if (!url && !rid && onlyRules(a.text)) plain = !r?.since ? "" : list.length ? list.slice(0, 3).map((x) => `${x.name} · ${VENUES[x.venue] ?? x.venue}, ${dayWord(x.at, t)}: ${changeWord(x, t)}`).join("\n") : t("No changes of terms since {date}.", { date: dayWord(r.since, t) });
    facts.push({ title: "Changes in the rules of the markets (perps and predictions on Solana), newest first", body: !r?.since ? "The record can't be read right now." : `Recording since ${dayWord(r.since, EN)}. ${list.length ? list.map((x) => `${x.name} on ${VENUES[x.venue] ?? x.venue} (${dayWord(x.at, EN)}): ${changeWord(x, EN)}`).join("; ") : "No changes of terms since then"}.` });
  }

  // 5. How it works, in the words of the page's own questions and answers.
  const fee = feeConfig();
  facts.push({ title: "How Miokuri works", body: `${faq(EN).map((f) => `${f.q} ${f.a}`).join("\n")}\nMiokuri's fee on a copy: ${fee.bps / 100}%.\nCopy X-ray (the page /x): paste a Polymarket link and see what copying it costs now. Free, no wallet needed.\nPosition check (the page /positions): paste a Solana wallet and see its open perps and predictions, how far each is from being closed by force, what closing costs now and whether its market changed the rules. It can send alerts by Telegram when that is on.\nContact: the page /contact.` });
  links.push("/how", "/x", "/positions", "/contact", "/");
  return { facts, links: [...new Set(links)], plain: plain || t("I can't answer that right now. Try again in a minute.") };
}
