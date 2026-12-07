import { RAILS } from "./config";
import { receiptRoot } from "./receipt";
import type { DeskData, Learned, Lesson, Receipt, Strategy } from "./types";

/**
 * Autolearning, on by default (LEARNING=off freezes it).
 *
 * After every turn the desk reads its own receipts, per source, and marks them at the source's current price:
 *  - copies (on-chain or paper): what each share bought is worth now, minus what it cost;
 *  - signals it let go at the edge gate: what copying would have made, after the copy costs it estimated then.
 * When the record is clear enough it moves that source's settings one bounded step, and the step is written as a
 * lesson with its evidence, hashed and anchored like a receipt. Learning changes the Strategist's numbers only:
 * the rails, the Risk gates and the caps never learn, and every learned value is clamped back inside the rails.
 */
export const LEARN = {
  /** Decisions younger than this are not judged yet: the price needs time to say anything. */
  minAgeMs: 10 * 60_000,
  /** Most recent decisions per source that count. */
  window: 12,
  minSample: 3,
  /** Per-share result, in probability points, that counts as a clear win or loss. */
  clear: 0.01,
  /** A source that loses this much per share across five copies goes back to paper. */
  demoteAt: -0.03,
  tightenBps: 25,
  relaxBps: 10,
  weightStep: 0.1,
  weightMin: 0.3,
  /** Turns a source waits after a lesson before the next one, so one move is judged before the next. */
  cooldownTurns: 6,
  /**
   * How far learning may lower the edge below what the Strategist asked for. Relaxing is the risky direction (it lets
   * thinner trades through), so it is bounded relative to the Strategist's number, not only by the global floor.
   */
  maxRelaxBps: 30,
};

export const learningOn = () => (process.env.LEARNING || "on").toLowerCase() !== "off";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const tok = (side: "yes" | "no", pYes: number) => (side === "yes" ? pYes : 1 - pYes);
const pts = (x: number | null) => (x == null ? "n/a" : `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}c`);

/** The lowest edge learning may ask for on a source: the Strategist's number minus `maxRelaxBps`, never under the rail floor. */
export function relaxFloor(strategy: Strategy, sourceId: string): number {
  const asked = strategy.sources[sourceId]?.minEdgeBps ?? strategy.minEdgeBps;
  return Math.max(RAILS.minEdgeBpsFloor, asked - LEARN.maxRelaxBps);
}

/** The settings a decision on this source runs with: the Strategist's version with what was learned on top, inside the rails. */
export function effective(strategy: Strategy, learned: Record<string, Learned>, sourceId: string): { strategy: Strategy; lessonId: string | null } {
  const l = learned[sourceId];
  const base = strategy.sources[sourceId];
  if (!l || !base) return { strategy, lessonId: null };
  const mode: Strategy["sources"][string]["mode"] = base.mode === "ignore" ? "ignore" : (l.mode ?? base.mode);
  const src = {
    ...base, mode,
    weight: clamp(l.weight ?? base.weight, LEARN.weightMin, 1),
    // Clamped against the Strategist's current number too, so a new strategy version re-bounds older lessons.
    minEdgeBps: Math.round(clamp(l.minEdgeBps ?? base.minEdgeBps ?? strategy.minEdgeBps, relaxFloor(strategy, sourceId), RAILS.minEdgeBpsCeil)),
  };
  return { strategy: { ...strategy, sources: { ...strategy.sources, [sourceId]: src } }, lessonId: l.lessonId };
}

export interface SourceRecord { copies: number; copyPerShare: number | null; paper: number; paperPerShare: number | null; letGo: number; letGoPerShare: number | null; evidence: string[] }

/**
 * One source's record, marked at the current source price of each market (pSourceNow: market → YES probability).
 * Only decisions taken after turn `afterTurn` count: a lesson is judged on decisions made under the setting it changed,
 * and no decision is evidence for two lessons.
 */
export function recordOf(receipts: Receipt[], sourceId: string, pSourceNow: Map<string, number>, now = Date.now(), afterTurn = 0): SourceRecord {
  const rs = receipts.filter((r) => r.signal.sourceId === sourceId && r.turn > afterTurn && now - r.ts >= LEARN.minAgeMs && pSourceNow.has(r.signal.marketPda)).slice(-LEARN.window);
  const copies: number[] = [], paper: number[] = [], letGo: number[] = [];
  const evidence: string[] = [];
  for (const r of rs) {
    const mark = tok(r.signal.side, pSourceNow.get(r.signal.marketPda)!);
    const ex = r.execution;
    if ((r.outcome === "COPIED" || r.outcome === "PAPER") && ex && !ex.error && ex.avgPrice > 0) {
      (r.outcome === "COPIED" ? copies : paper).push(mark - ex.avgPrice);
      evidence.push(r.id);
    } else if (r.outcome === "NOT_COPIED" && r.risk.gates.find((g) => g.id === "edge")?.pass === false && !r.signal.promo) {
      // What copying would have made: the share then, plus the costs Risk estimated for it, against the share now.
      letGo.push(mark - tok(r.signal.side, r.risk.pAmm) - r.risk.costs.totalCost);
      evidence.push(r.id);
    }
  }
  const r4 = (x: number | null) => (x == null ? null : Number(x.toFixed(4)));
  return { copies: copies.length, copyPerShare: r4(avg(copies)), paper: paper.length, paperPerShare: r4(avg(paper)), letGo: letGo.length, letGoPerShare: r4(avg(letGo)), evidence };
}

type Draft = Omit<Lesson, "id" | "turn" | "ts" | "root" | "anchor">;

/** At most one bounded step per source per call. Pure: reads the state, returns the lessons it would write. */
export function proposeLessons(d: DeskData, pSourceNow: Map<string, number>, now = Date.now()): Draft[] {
  const out: Draft[] = [];
  if (!d.strategy) return out;
  for (const s of d.sources) {
    const base = d.strategy.sources[s.id];
    if (!base || base.mode === "ignore" || s.promo) continue;
    const prev = d.learned[s.id];
    if (prev && d.turn - prev.turn < LEARN.cooldownTurns) continue;
    const cur = effective(d.strategy, d.learned, s.id).strategy.sources[s.id];
    const edge = cur.minEdgeBps ?? d.strategy.minEdgeBps, weight = cur.weight;
    const rec = recordOf(d.receipts, s.id, pSourceNow, now, prev?.turn ?? 0);
    const floor = relaxFloor(d.strategy, s.id);
    const sample = { copies: rec.copies + rec.paper, copyPerShare: avg([rec.copyPerShare, rec.paperPerShare].filter((x): x is number => x != null)), letGo: rec.letGo, letGoPerShare: rec.letGoPerShare, markedAt: now };
    sample.copyPerShare = sample.copyPerShare == null ? null : Number(sample.copyPerShare.toFixed(4));
    const base_ = { sourceId: s.id, sample, evidence: rec.evidence };

    if (cur.mode === "execute" && rec.copies >= 5 && (rec.copyPerShare ?? 0) <= LEARN.demoteAt) {
      out.push({ ...base_, kind: "demote", changes: [{ field: "mode", from: "execute", to: "paper" }],
        why: `${rec.copies} copies of ${s.label.trim()} lost ${pts(rec.copyPerShare)} per share on average at today's price: back to paper until it earns capital again.` });
    } else if (cur.mode === "paper" && rec.paper >= 5 && (rec.paperPerShare ?? 0) >= LEARN.clear && s.evidence >= RAILS.minEvidenceToExecute) {
      out.push({ ...base_, kind: "promote", changes: [{ field: "mode", from: "paper", to: "execute" }],
        why: `${rec.paper} paper copies of ${s.label.trim()} made ${pts(rec.paperPerShare)} per share on average: real trades from now on, inside the same caps.` });
    } else if (sample.copies >= LEARN.minSample && (sample.copyPerShare ?? 0) <= -LEARN.clear) {
      const to = Math.min(edge + LEARN.tightenBps, RAILS.minEdgeBpsCeil), w = Math.max(Number((weight - LEARN.weightStep).toFixed(2)), LEARN.weightMin);
      const changes: Lesson["changes"] = [];
      if (to !== edge) changes.push({ field: "minEdgeBps", from: edge, to });
      if (w !== weight) changes.push({ field: "weight", from: weight, to: w });
      if (changes.length) out.push({ ...base_, kind: "tighten", changes,
        why: `Copies of ${s.label.trim()} lost ${pts(sample.copyPerShare)} per share over ${sample.copies}: ask for more edge and size smaller.` });
    } else if (rec.letGo >= LEARN.minSample && (rec.letGoPerShare ?? 0) >= LEARN.clear && (sample.copies < LEARN.minSample || (sample.copyPerShare ?? 0) >= 0) && edge > floor) {
      const to = Math.max(edge - LEARN.relaxBps, floor);
      out.push({ ...base_, kind: "relax", changes: [{ field: "minEdgeBps", from: edge, to }],
        why: `${rec.letGo} signals from ${s.label.trim()} let go at the edge gate would have made ${pts(rec.letGoPerShare)} per share after costs: ask for a little less edge.` });
    }
  }
  return out;
}

/** Turn a draft into a lesson (id, hash) and record what it changed. The caller anchors it and saves. */
export function applyLesson(d: DeskData, draft: Draft): Lesson {
  const body = { ...draft, id: `l${d.turn}-${++d.lessonSeq}`, turn: d.turn, ts: Date.now() };
  const lesson: Lesson = { ...body, root: receiptRoot(body as unknown as Record<string, unknown>), anchor: null };
  const l: Learned = { ...(d.learned[draft.sourceId] ?? {}), lessonId: lesson.id, turn: d.turn };
  for (const c of draft.changes) {
    if (c.field === "minEdgeBps") l.minEdgeBps = Number(c.to);
    else if (c.field === "weight") l.weight = Number(c.to);
    else if (c.field === "mode") l.mode = c.to === "execute" ? "execute" : "paper";
  }
  d.learned[draft.sourceId] = l;
  d.lessons.push(lesson);
  if (d.lessons.length > 200) d.lessons = d.lessons.slice(-200);
  return lesson;
}
