/**
 * The terms of a market that a person with an open position depends on, and what changed in them. Pure types: where the
 * terms are read (sources.ts) and where they are kept (store.ts) are passed in, so the watch is tested without a network.
 */
export type Value = string | number | boolean | null;
export type Field =
  // perps
  | "listed" | "status" | "maxLeverage" | "maintenance" | "takerFee" | "makerFee" | "liquidationFee" | "fundingEvery" | "isolatedOnly" | "tiers" | "earnings"
  // predictions
  | "rules" | "source" | "closes" | "dispute";

/** One market as read now. A field that its source doesn't publish is left out. */
export interface Market {
  venue: string;
  /** "NVDA" on Phoenix, "POLY-701504" for a question. */
  id: string;
  name: string;
  terms: Partial<Record<Field, Value>>;
  /** The full text that decides a question's payout. Kept apart from the terms, which only hold its fingerprint. */
  text?: string;
}
export interface RuleChange {
  at: string;
  venue: string;
  id: string;
  name: string;
  field: Field;
  from: Value;
  to: Value;
  /** Can it change what a person with a position pays, owes or is paid? Routine ones (a new market) are kept, marked as minor. */
  major: boolean;
}
