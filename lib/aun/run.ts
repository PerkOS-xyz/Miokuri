import { composeReply } from "./format";
import type { AunStore, CheckReply, Checker, MentionSource, ReplyPoster } from "./types";

/**
 * One pass of Aun: read the new mentions, answer each one at most once, inside the caps, and write down what it did.
 *  - It answers only when tagged with something it understands (x-ray / check); never on its own, never twice.
 *  - Caps: `perUser` a day per person, `perDay` in total. A mention over a cap is marked done without a reply.
 *  - Dry run (the starting state): everything happens except the post; the reply it would have sent goes to the log.
 *  - One run at a time (a lock), at most `perRun` mentions, the rest wait for the next run.
 */
export const AUN = { perUser: 5, perDay: 100, perRun: 10, lockSecs: 110, doneSecs: 14 * 86_400, logMax: 300 };

export interface AunConfig {
  enabled: boolean;
  dryRun: boolean;
  /** The bot's own X user id: its own posts are never answered. */
  selfId?: string;
  perUser?: number;
  perDay?: number;
}

export interface AunLogEntry {
  at: number;
  postId: string;
  handle: string;
  checker: string | null;
  /** "replied" | "dry" (would have replied) | "skipped:<why>" | "error:<what>" */
  outcome: string;
  reply?: string;
  replyId?: string;
}

const day = (ts: number) => new Date(ts).toISOString().slice(0, 10);

export async function runAun(a: { source: MentionSource | null; poster: ReplyPoster | null; checkers: Checker[]; store: AunStore; config: AunConfig; now?: number; onEvent?: (e: { checker: string; dry: boolean }) => void }): Promise<{ ran: boolean; why?: string; handled: AunLogEntry[] }> {
  const now = a.now ?? Date.now();
  if (!a.source) return { ran: false, why: "no X keys: nothing to read", handled: [] };
  if (!a.config.enabled && !a.config.dryRun) return { ran: false, why: "Aun is off (AUN_ENABLED off and AUN_DRY_RUN off)", handled: [] };
  const owner = `${now}-${Math.random().toString(36).slice(2, 8)}`;
  if (!(await a.store.setNx("aun:lock", owner, AUN.lockSecs))) return { ran: false, why: "another run is in progress", handled: [] };

  const perUser = a.config.perUser ?? AUN.perUser, perDay = a.config.perDay ?? AUN.perDay;
  const posting = a.config.enabled && !a.config.dryRun && !!a.poster;
  const handled: AunLogEntry[] = [];
  const since = await a.store.get("aun:since");
  const { mentions, newestId } = await a.source.fetchSince(since, AUN.perRun);
  let lastDone: string | null = null;

  for (const m of mentions) {
    const log = async (e: Omit<AunLogEntry, "at" | "postId" | "handle">) => {
      const entry: AunLogEntry = { at: now, postId: m.id, handle: m.authorHandle, ...e };
      handled.push(entry);
      await a.store.pushLog("aun:log", JSON.stringify(entry), AUN.logMax);
    };
    // Each mention is handled once, ever, whatever happens next.
    if (!(await a.store.setNx(`aun:done:${m.id}`, "1", AUN.doneSecs))) { lastDone = m.id; continue; }
    const skip = async (why: string) => { await log({ checker: null, outcome: `skipped:${why}` }); lastDone = m.id; };
    if (a.config.selfId && m.authorId === a.config.selfId) { await skip("own post"); continue; }
    if (m.protectedAuthor) { await skip("protected author"); continue; }
    const checker = a.checkers.find((c) => c.wants(m));
    if (!checker) { await skip("no command"); continue; }
    // Caps are read first and charged only when there is a reply (or a would-be reply in a dry run).
    const dayKey = `aun:day:${day(now)}`, userKey = `aun:user:${day(now)}:${m.authorId}`;
    if (Number((await a.store.get(dayKey)) ?? 0) >= perDay) { await skip("daily cap"); continue; }
    if (Number((await a.store.get(userKey)) ?? 0) >= perUser) { await skip("per-user cap"); continue; }

    let res: Awaited<ReturnType<Checker["run"]>>;
    try { res = await checker.run(m); }
    catch (e) { await log({ checker: checker.id, outcome: `error:${(e as Error).message.slice(0, 120)}` }); lastDone = m.id; continue; }
    if ("retry" in res) {
      // The product is still working on it: forget this mention so the next run tries again, and stop here.
      await a.store.del(`aun:done:${m.id}`);
      break;
    }
    if ("silent" in res) { await log({ checker: checker.id, outcome: `skipped:${res.silent}` }); lastDone = m.id; continue; }

    const text = composeReply(res as CheckReply);
    await a.store.incr(dayKey, 2 * 86_400);
    await a.store.incr(userKey, 2 * 86_400);
    a.onEvent?.({ checker: checker.id, dry: !posting });
    if (!posting) { await log({ checker: checker.id, outcome: "dry", reply: text }); lastDone = m.id; continue; }
    try {
      const posted = await a.poster!.reply(m.id, text);
      await log({ checker: checker.id, outcome: "replied", reply: text, replyId: posted.id });
    } catch (e) {
      await log({ checker: checker.id, outcome: `error:${(e as Error).message.slice(0, 120)}`, reply: text });
    }
    lastDone = m.id;
  }

  // Move the cursor past what was handled (all of it, unless a mention asked to be retried).
  const cursor = lastDone === mentions[mentions.length - 1]?.id ? newestId ?? lastDone : lastDone;
  if (cursor) await a.store.set("aun:since", cursor);
  await a.store.delIf("aun:lock", owner);
  return { ran: true, handled };
}
