import { BRAND } from "../config";
import { checkWallet } from "../positions/check";
import { redisFromEnv } from "../stores/redis";
import { runAlerts } from "./run";
import { alertStore, type AlertStore } from "./store";
import { setWebhook, telegram, webhookMark } from "./telegram";

/** The alerts as deployed. Null until there is a bot (TELEGRAM_BOT_TOKEN) and a Redis store. */
export function alertsFromEnv(): AlertStore | null { const r = redisFromEnv(); return telegram.on() && r ? alertStore(r) : null; }

export async function runAlertsFromEnv() {
  const store = alertsFromEnv();
  if (!store) return { on: false };
  // The first pass after the bot's token is set (or changed) points the bot here: nobody has to run anything by hand.
  if (process.env.VERCEL_ENV === "production") {
    const url = `${BRAND.site || "https://www.miokuri.xyz"}/api/telegram/webhook`, mark = webhookMark(url);
    if ((await store.webhook()) !== mark && (await setWebhook(url))) await store.webhookSet(mark);
  }
  if (!(await store.start(55))) return { on: true, busy: true };
  return { on: true, ...(await runAlerts({ store, channel: telegram, check: checkWallet })) };
}
