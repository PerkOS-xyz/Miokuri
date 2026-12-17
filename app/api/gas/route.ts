import { msg } from "@/lib/i18n";
import { NET } from "@/lib/network";
import { load, log, save } from "@/lib/store";
import { venue } from "@/lib/wiring";
import { handle } from "@/lib/http";
import { allowShared, tooMany, visitorKey, withinBudget } from "@/lib/rate";

export const maxDuration = 60;

/** Fee money per visitor wallet, in all: enough to set up the Autopilot (its wallet, roles and token accounts) and trade. */
const PER_WALLET = 0.03;
/** A wallet holding this much already pays its own fees. */
const ENOUGH = 0.02;
/** What a wallet listed before amounts were kept got. */
const LEGACY = 0.01;
/** The agent keeps this much fee money for its own trades and anchors, whatever visitors ask for. */
const AGENT_RESERVE = 1;
const MAX_PER_DAY = 40;
const MAX_PER_VISITOR_A_DAY = 5;
const MAX_TOTAL = 150;

/**
 * Tops a visitor wallet up to its fee-money budget, so a fresh wallet can pay its fees and set up the Autopilot.
 * Only while the wallet holds under ENOUGH; capped per wallet, per day and in total. Test networks only.
 */
export async function POST(req: Request) {
  if (!(await allowShared(req, "gas", 10))) return tooMany();
  const { wallet } = (await req.json().catch(() => ({}))) as { wallet?: string };
  return handle(async () => {
    if (!NET.testMoney) throw new Error("there are no test funds on mainnet: fund your wallet yourself");
    const v = venue();
    const key = v.normalizeAddress(String(wallet));
    const d = load();
    d.gasGiven ??= {};
    const day = new Date().toISOString().slice(0, 10);
    if (d.gasToday.day !== day) d.gasToday = { day, n: 0 };
    const known = d.gasSent.includes(key);
    const given = d.gasGiven[key] ?? (known ? LEGACY : 0);
    const room = Number((PER_WALLET - given).toFixed(4));
    if (room < 0.005) throw new Error("this wallet already got its fee money from the desk");
    const have = v.balancesOf ? (await v.balancesOf(key)).native : 0;
    if (have >= ENOUGH) throw new Error(`this wallet already has ${have.toFixed(3)} ${v.nativeUnit} for fees`);
    if (!known && d.gasSent.length >= MAX_TOTAL) throw new Error("the top-up budget is used up");
    if (d.gasToday.n >= MAX_PER_DAY) throw new Error("today's top-up budget is used up: try again tomorrow");
    const amount = Number(Math.min(room, PER_WALLET - have).toFixed(4));
    const { native } = await v.balances();
    if (native - amount < AGENT_RESERVE) throw new Error(`the agent is keeping its last ${AGENT_RESERVE} ${v.nativeUnit} for its own fees: no top-ups for now`);
    // The budget is only used once the transfer went through: a refused or failed send costs the visitor nothing.
    // New wallets cost nothing to make: one visitor can't take the whole day's budget with them.
    if (!(await withinBudget(`gas:${visitorKey(req)}`, MAX_PER_VISITOR_A_DAY, 86_400_000))) throw new Error(msg("today's test-fund budget is used up: try again tomorrow"));
    const tx = await v.fundVisitor(key, amount);
    if (!known) d.gasSent.push(key);
    d.gasGiven[key] = Number((given + amount).toFixed(4));
    d.gasToday.n += 1;
    log("desk", `Sent ${amount} ${v.network} ${v.nativeUnit} of fee money to visitor ${key.slice(0, 4)}…${key.slice(-4)}`); save();
    return { tx, amount };
  }, { write: true, lock: true });
}
