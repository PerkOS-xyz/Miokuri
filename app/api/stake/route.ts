import { msg } from "@/lib/i18n";
import { NET } from "@/lib/network";
import { load, log, save } from "@/lib/store";
import { venue } from "@/lib/wiring";
import { handle } from "@/lib/http";
import { allowShared, tooMany, visitorKey, withinBudget } from "@/lib/rate";

export const maxDuration = 60;

const AMOUNT = 25;
/**
 * The agent keeps this much test money for its own trades, whatever visitors ask for. Its trades are a few dollars
 * each; mirror deposits refill from the faucet. Set STAKE_RESERVE_USDC to change it.
 */
const AGENT_RESERVE = Math.max(0, Number(process.env.STAKE_RESERVE_USDC ?? 100) || 0);
const MAX_PER_DAY = 40;
const MAX_PER_VISITOR_A_DAY = 5;
const MAX_TOTAL = 400;

/**
 * Test money for a visitor whose wallet the faucet could not fund (it has a shared daily cap). Once per wallet,
 * capped per day and in total, only on a venue that runs on a test network and supports it.
 */
export async function POST(req: Request) {
  if (!(await allowShared(req, "stake", 10))) return tooMany();
  const { wallet } = (await req.json().catch(() => ({}))) as { wallet?: string };
  return handle(async () => {
    if (!NET.testMoney) throw new Error(msg("there are no test funds on mainnet: fund your wallet yourself"));
    const v = venue();
    if (!v.fundVisitorQuote) throw new Error(msg("this venue does not hand out test funds"));
    const key = v.normalizeAddress(String(wallet));
    const d = load();
    const day = new Date().toISOString().slice(0, 10);
    if (d.stakeToday.day !== day) d.stakeToday = { day, n: 0 };
    if (d.stakeSent.includes(key)) throw new Error(msg("this wallet already got its test funds from the desk"));
    if (d.stakeSent.length >= MAX_TOTAL) throw new Error(msg("the desk's test-fund budget is used up"));
    if (d.stakeToday.n >= MAX_PER_DAY) throw new Error(msg("today's test-fund budget is used up: try again tomorrow"));
    const { quote } = await v.balances();
    if (quote - AMOUNT < AGENT_RESERVE) throw new Error(`the agent is keeping its last ${AGENT_RESERVE} ${v.unit} to trade: no test funds for now`);
    // The slot is only used once the transfer went through.
    // New wallets cost nothing to make: one visitor can't take the whole day's budget with them.
    if (!(await withinBudget(`stake:${visitorKey(req)}`, MAX_PER_VISITOR_A_DAY, 86_400_000))) throw new Error(msg("today's test-fund budget is used up: try again tomorrow"));
    const tx = await v.fundVisitorQuote(key, AMOUNT);
    d.stakeSent.push(key);
    d.stakeToday.n += 1;
    log("desk", `Sent ${AMOUNT} test ${v.unit} to visitor ${key.slice(0, 4)}…${key.slice(-4)} (the faucet was out)`); save();
    return { tx, amount: AMOUNT };
  }, { write: true, lock: true });
}
