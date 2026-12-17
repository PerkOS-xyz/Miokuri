import { LOCALE, msg, type T } from "../i18n";
import type { Flag } from "../positions/flags";
import type { Field, RuleChange, Value } from "./types";

/** The venues, by the name their own users know them. */
export const VENUES: Record<string, string> = { jupiter: "Jupiter Perps", gum: "Jupiter Beta markets", phoenix: "Phoenix", pacifica: "Pacifica", "jupiter-predict": "Jupiter Prediction" };

const FIELD: Record<Field, string> = {
  listed: msg("Market listed"), status: msg("Market status"), maxLeverage: msg("Highest leverage"), maintenance: msg("Margin needed to stay open"), takerFee: msg("Fee for market orders"), makerFee: msg("Fee for limit orders"),
  liquidationFee: msg("Liquidation fee"), fundingEvery: msg("How often funding is charged"), isolatedOnly: msg("Isolated margin only"), tiers: msg("Position size for each leverage"), earnings: msg("Earnings date"),
  rules: msg("Text that decides the payout"), source: msg("Where the result is taken from"), closes: msg("Closing date"), dispute: msg("Dispute"),
};
export const fieldWord = (f: Field, t: T) => t(FIELD[f]);

const day = (iso: string, t: T, time = false) => new Intl.DateTimeFormat(LOCALE[t.lang], { day: "numeric", month: "short", year: "numeric", ...(time ? { hour: "2-digit", minute: "2-digit", timeZoneName: "short" } : {}), timeZone: "UTC" }).format(new Date(iso));
export const dayWord = day;

/** A value as a person reads it. */
export function valueWord(f: Field, v: Value, t: T): string {
  if (v == null || v === "") return t("none||a value that is not set");
  if (typeof v === "boolean") return v ? t("yes||a yes-or-no setting") : t("no||a yes-or-no setting");
  if (f === "maxLeverage") return `${v}x`;
  if ((f === "takerFee" || f === "makerFee" || f === "liquidationFee") && typeof v === "number") return `${Number((v * 100).toFixed(4))}%`;
  if (f === "maintenance") return `${v}%`;
  if (f === "fundingEvery") return t("every {h} h", { h: Number(v) / 3600 });
  if ((f === "closes" || f === "earnings") && typeof v === "string" && !Number.isNaN(Date.parse(v))) return day(v, t, f === "closes");
  return String(v);
}

/** One change in one sentence. The two texts of a question's rules are shown apart, because they are long. */
export function changeWord(c: RuleChange, t: T): string {
  if (c.field === "listed") return c.to ? t("New market") : t("The market is no longer listed");
  if (c.field === "dispute") return c.to ? t("Its result is being disputed") : t("The dispute ended");
  if (c.field === "rules") return t("The text that decides the payout was edited");
  return t("{what}: from {from} to {to}", { what: fieldWord(c.field, t), from: valueWord(c.field, c.from, t), to: valueWord(c.field, c.to, t) });
}

const usd = (n: number, t: T) => new Intl.NumberFormat(LOCALE[t.lang], { style: "currency", currency: "USD", currencyDisplay: "narrowSymbol", signDisplay: "negative", maximumFractionDigits: Math.abs(n) >= 1000 ? 0 : 2 }).format(n);
export const usdWord = usd;

export function flagWord(f: Flag, t: T): string {
  switch (f.code) {
    case "liquidation": return t("The price is {pct}% away from its liquidation price", { pct: f.pct });
    case "status": return t("The market is not open as usual: its status is “{status}”", { status: f.status });
    case "dispute": return t("The result of this question is being disputed");
    case "rule": return t("{change} ({day})", { change: changeWord(f.change, t), day: day(f.change.at, t) });
    case "claim": return t("A payout of {usd} is waiting to be collected", { usd: usd(f.usd, t) });
    case "no-buyer": return t("Nobody is buying this side right now");
    case "sell-gap": return t("Selling now would cost {usd} ({pct}%) against the price shown", { usd: usd(f.usd, t), pct: f.pct });
    case "closes": return t("It closes on {day}", { day: day(f.at, t, true) });
    case "earnings": return t("The company reports earnings on {day}: the price can jump", { day: day(f.date, t) });
  }
}
