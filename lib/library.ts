import { msg } from "./i18n";
import { PRACTICE, templateById, type BoardRow, type Rules } from "./practice";
import { describeRules } from "./social";

/**
 * The strategy library: every strategy that has a forward record on Miokuri's real decisions (the public templates,
 * creators' published strategies and visitors' own practices), with the same fields so they can be compared.
 *
 * Only forward records, never backtests: each one counts the decisions made after it started, with pretend money,
 * at the price Miokuri was quoted plus costs and the copy fee, marked at the source's price now. A paid strategy's
 * rules stay hidden here (its sources too); its record is public. Pure.
 */
export type Source = "market_prob" | "wallet" | "x_call";
export interface LibraryRow {
  id: string;
  kind: "template" | "strategy" | "member";
  name: string;
  /** Creator's name for a creator strategy; a short wallet for a visitor's practice. */
  by: string | null;
  /** Creator's wallet, for the creator page. */
  owner: string | null;
  /** The rule in plain words, when it is public. */
  rule: string | null;
  sources: Source[] | "any" | null;
  onlyDeskYes: boolean;
  priceUsdc: number;
  followers: number;
  since: number;
  /** Enough priced trades to be compared on result. */
  ranked: boolean;
  result: BoardRow["result"];
  /** Recorded hourly results (lib/archive.ts curveOf), oldest first. Empty for visitors' own practices. */
  curve?: { at: number; pct: number; pnl: number; priced: number }[];
}

export interface CardInfo { id: string; owner: string; priceUsdc: number; followers: number; creator: { name: string } | null; visible: boolean }

const short = (w: string) => `${w.slice(0, 4)}…${w.slice(-4)}`;

export function libraryRows(rows: BoardRow[], cards: CardInfo[]): LibraryRow[] {
  const byId = new Map(cards.map((c) => [c.id, c]));
  return rows.map((r) => {
    const ranked = r.result.priced >= PRACTICE.minTrades && r.result.returnPct != null;
    const base = { id: r.who, name: r.name, since: r.since, ranked, result: r.result };
    if (r.kind === "template") {
      const t = templateById(r.template);
      return { ...base, kind: "template", by: null, owner: null, rule: t?.rule ?? null, sources: t?.sources ?? null, onlyDeskYes: !!t?.onlyDeskYes, priceUsdc: 0, followers: 0 } satisfies LibraryRow;
    }
    if (r.kind === "strategy") {
      const c = byId.get(r.who.replace(/^strategy:/, ""));
      const open = !!c && c.priceUsdc === 0;
      const rules: Rules | undefined = open ? r.rules : undefined;
      return {
        ...base, kind: "strategy", name: r.name.replace(/ by .*$/, ""), by: c?.creator?.name ?? (c ? short(c.owner) : null), owner: c?.owner ?? null,
        rule: rules ? describeRules(rules) : msg("Rules shown to subscribers."), sources: rules?.sources ?? null, onlyDeskYes: !!rules?.onlyDeskYes,
        priceUsdc: c?.priceUsdc ?? 0, followers: c?.followers ?? 0,
      } satisfies LibraryRow;
    }
    // A visitor's own practice: which template or strategy it runs is public, the wallet is shortened.
    const t = templateById(r.template);
    return { ...base, kind: "member", by: short(r.who), owner: null, rule: t?.rule ?? null, sources: t?.sources ?? null, onlyDeskYes: !!t?.onlyDeskYes, priceUsdc: 0, followers: 0 } satisfies LibraryRow;
  });
}

export type SortKey = "result" | "worst" | "trades" | "longest" | "newest";

/** Sorting the library. Records too short to compare always go after the ranked ones when sorting by a result. */
export function sortRows(rows: LibraryRow[], key: SortKey): LibraryRow[] {
  const byResult = (a: LibraryRow, b: LibraryRow) => (b.result.returnPct ?? -Infinity) - (a.result.returnPct ?? -Infinity) || b.result.priced - a.result.priced;
  const cmp: Record<SortKey, (a: LibraryRow, b: LibraryRow) => number> = {
    result: byResult,
    // Least bad worst trade first; no trades yet go last.
    worst: (a, b) => (b.result.worst ?? -Infinity) - (a.result.worst ?? -Infinity),
    trades: (a, b) => b.result.priced - a.result.priced || byResult(a, b),
    longest: (a, b) => a.since - b.since || byResult(a, b),
    newest: (a, b) => b.since - a.since,
  };
  const out = [...rows].sort(cmp[key]);
  return key === "result" || key === "worst" ? [...out.filter((r) => r.ranked), ...out.filter((r) => !r.ranked)] : out;
}
