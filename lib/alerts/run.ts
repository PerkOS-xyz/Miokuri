import { getT } from "../i18n/dict";
import { SOURCES } from "../positions";
import { jupiterPredictions } from "../positions/jupiter-predict";
import type { Checked } from "../positions/check";
import type { PositionSource } from "../positions/types";
import { forget, news } from "./news";
import type { AlertStore, Memory, Sub } from "./store";
import type { Channel } from "./telegram";
import { alertText } from "./words";

/** Jupiter's prediction API takes about one request every two seconds without a key: this many wallets a pass, four passes an hour. */
export const PREDICTIONS_A_PASS = 15;
const APART_MS = 2100;
const PREDICTIONS_EVERY = 50 * 60_000;
/** How many wallets can be followed while keeping the hour promised for predictions. */
export const MAX_SUBS = PREDICTIONS_A_PASS * 4;

const perps = SOURCES.filter((s) => s !== jupiterPredictions);

/**
 * One pass over every chat: read the wallet, tell what is new. The ones read longest ago go first, and no new one starts
 * after `budgetMs`. What was told is written down only once it was delivered.
 */
export async function runAlerts(o: { store: AlertStore; channel: Channel; check: (wallet: string, sources: PositionSource[]) => Promise<Checked>; now?: () => number; budgetMs?: number; apartMs?: number }) {
  const now = o.now ?? Date.now, began = now(), memory = await o.store.memory(), blank: Memory = { sent: {}, at: 0, predictionsAt: 0 };
  const queue = (await o.store.all()).map((sub) => ({ sub, m: memory.get(sub.id) ?? blank })).sort((a, b) => a.m.at - b.m.at);
  const due = new Set([...queue].sort((a, b) => a.m.predictionsAt - b.m.predictionsAt).filter((x) => began - x.m.predictionsAt >= PREDICTIONS_EVERY).slice(0, PREDICTIONS_A_PASS).map((x) => x.sub.id));
  const out = { chats: queue.length, read: 0, sent: 0, ended: 0, failed: 0 };

  let turn = Promise.resolve();
  const apart: PositionSource = { ...jupiterPredictions, read: async (w) => { const mine = turn; turn = mine.then(() => new Promise((r) => setTimeout(r, o.apartMs ?? APART_MS))); await mine; return jupiterPredictions.read(w); } };

  const one = async ({ sub, m }: { sub: Sub; m: Memory }) => {
    const withPredictions = due.has(sub.id), c = await o.check(sub.wallet, withPredictions ? [...perps, apart] : perps);
    out.read++;
    const told = { ...m.sent }, list = news(c.positions, told);
    if (list.length) {
      const how = await o.channel.send(sub.chat, alertText(list, sub.wallet, getT(sub.lang)));
      if (how === "gone") { await o.store.close(sub.chat); out.ended++; return; }
      if (how === "sent") { out.sent++; for (const k of list.flatMap((n) => n.keys)) told[k] = now(); } else out.failed++;
    }
    const read = new Set(c.rulesRead ? c.sources.filter((s) => s.ok).map((s) => s.id) : []);
    const gotPredictions = withPredictions && c.sources.some((s) => s.id === jupiterPredictions.id && s.ok);
    await o.store.remember(sub.id, { sent: forget(c.positions, told, read, now()), at: now(), predictionsAt: gotPredictions ? now() : m.predictionsAt });
  };
  const worker = async () => { for (let x = queue.shift(); x; x = queue.shift()) { if (now() - began > (o.budgetMs ?? 35_000)) return; await one(x).catch(() => { out.failed++; }); } };
  await Promise.all(Array.from({ length: 4 }, worker));
  return out;
}
