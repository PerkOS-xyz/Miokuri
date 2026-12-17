import { href, type T } from "../i18n";
import { flagWord } from "../rules/words";
import type { News } from "./news";

const SITE = "https://www.miokuri.xyz";
const MAX = 8;
export const short = (wallet: string) => `${wallet.slice(0, 4)}…${wallet.slice(-4)}`;

export function alertText(list: News[], wallet: string, t: T): string {
  const lines = list.slice(0, MAX).map(({ position: p, flag }) => `• ${p.kind === "perp" ? p.symbol : [p.event, p.question].filter((x) => x && !/^(yes|no)$/i.test(x)).join(" · ")} (${p.venueName}): ${flagWord(flag, t)}`);
  if (list.length > MAX) lines.push(`• ${t("And {n} more.", { n: list.length - MAX })}`);
  return [t("Miokuri: something to look at in {wallet}", { wallet: short(wallet) }), "", ...lines, "", `${SITE}${href(t.lang, "/positions")}?wallet=${wallet}`].join("\n");
}

export const botWords = {
  linked: (t: T, wallet: string) => t("Done. Miokuri will write here about the open positions of {wallet}: when the price nears a liquidation, when a market changes its rules, when a result is disputed or a market is about to close, and when there is a payout to collect. Perps are read every 15 minutes and predictions every hour, so a sudden move can be faster than the message. Not financial advice. Send /stop to end it.", { wallet: short(wallet) }),
  stopped: (t: T) => t("Stopped. Miokuri won't write here anymore, and your wallet was deleted from the alerts."),
  help: (t: T) => `${t("To get alerts, check a wallet on this page and press “Get alerts on Telegram”. /stop ends them.")}\n${SITE}${href(t.lang, "/positions")}`,
  full: (t: T) => t("Alerts are full right now. Your link works for a day: try it again later."),
};
