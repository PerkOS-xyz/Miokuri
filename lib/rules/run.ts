import { diff, isMajor } from "./diff";
import { readQuestions, type RuleSource } from "./sources";
import type { RuleStore } from "./store";
import type { Market, RuleChange } from "./types";

/**
 * One pass of the watch: read every market's terms, compare with the last reading, record what changed. A source that
 * doesn't answer is skipped whole: an unread market is never a change. The first reading of a venue is the baseline.
 */
export async function runRules(o: { sources: RuleSource[]; store: RuleStore; seed?: string[]; questions?: typeof readQuestions; now?: Date }) {
  const at = (o.now ?? new Date()).toISOString(), { store } = o;
  const changes: RuleChange[] = [], unread: string[] = [];
  let read = 0;

  for (const s of o.sources) {
    const next = await s.read().catch(() => null);
    if (!next?.length) { unread.push(s.venue); continue; }
    const prev = await store.states(s.venue);
    // Far fewer markets than last time is a broken answer, not a closing exchange.
    if (next.length < prev.size / 2) { unread.push(s.venue); continue; }
    const found: RuleChange[] = [], gone: Market[] = [];
    for (const m of next) {
      const was = prev.get(m.id);
      if (was) found.push(...diff(was, m, at));
      else if (prev.size) found.push({ at, venue: m.venue, id: m.id, name: m.name, field: "listed", from: false, to: true, major: isMajor("listed", false, true) });
    }
    const here = new Set(next.map((m) => m.id));
    for (const m of prev.values()) if (!here.has(m.id) && (await store.missed(s.venue, m.id)) >= 2) gone.push(m);
    for (const m of gone) found.push({ at, venue: m.venue, id: m.id, name: m.name, field: "listed", from: true, to: false, major: isMajor("listed", true, false) });
    // Changes first: if the next write fails, the same change is found again instead of being lost.
    await store.add(found);
    await store.save(next, []);
    await store.drop(s.venue, gone.map((m) => m.id));
    await store.seen(s.venue, [...here, ...gone.map((m) => m.id)]);
    changes.push(...found);
    read += next.length;
  }

  let ids = await store.watched();
  // The starting list joins the watch once: a longer list in a later version is added to a watch that is already running.
  const mark = o.seed?.length ? `${o.seed.length}:${o.seed[o.seed.length - 1]}` : "";
  if (o.seed?.length && (!ids.length || (await store.seeded()) !== mark)) {
    await store.watch(o.seed);
    await store.seed(mark);
    ids = [...new Set([...ids, ...o.seed])];
  }
  const q = ids.length ? await (o.questions ?? readQuestions)(ids) : { markets: [], ended: [], unread: 0 };
  const prev = await store.states("jupiter-predict", q.markets.map((m) => m.id));
  const texts = q.markets.filter((m) => prev.get(m.id)?.terms.rules !== m.terms.rules), old = await store.texts(texts.filter((m) => prev.has(m.id)).map((m) => m.id));
  const found = q.markets.flatMap((m) => { const was = prev.get(m.id); return was ? diff({ ...was, text: old.get(m.id) ?? (was.terms.rules === m.terms.rules ? m.text : undefined) }, m, at) : []; });
  await store.add(found);
  await store.save(q.markets, texts);
  // Ended questions can't change any more: their record of changes stays, the reading of them stops.
  await store.unwatch(q.ended);
  await store.drop("jupiter-predict", q.ended);
  changes.push(...found);
  if (read || q.markets.length) await store.done({ at, perps: read, questions: q.markets.length });
  return { at, perps: read, questions: q.markets.length, ended: q.ended.length, unread, unreadQuestions: q.unread, changes: changes.length };
}
