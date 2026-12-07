import { NET } from "@/lib/network";
import { load, log, save } from "@/lib/store";
import { venue } from "@/lib/wiring";
import { handle } from "@/lib/http";

export const maxDuration = 60;

const TOP_UP = 0.01;
/** The agent keeps this much fee money for its own trades and anchors, whatever visitors ask for. */
const AGENT_RESERVE = 1;
const MAX_PER_DAY = 25;
const MAX_TOTAL = 150;

/** One small fee-money top-up per visitor wallet, capped per day and in total, so a burner can pay its transaction fees. */
export async function POST(req: Request) {
  const { wallet } = (await req.json().catch(() => ({}))) as { wallet?: string };
  return handle(async () => {
    if (!NET.testMoney) throw new Error("there are no test funds on mainnet: fund your wallet yourself");
    const v = venue();
    const key = v.normalizeAddress(String(wallet));
    const d = load();
    const day = new Date().toISOString().slice(0, 10);
    if (d.gasToday.day !== day) d.gasToday = { day, n: 0 };
    if (d.gasSent.includes(key)) throw new Error("this wallet already got its top-up");
    if (d.gasSent.length >= MAX_TOTAL) throw new Error("the top-up budget is used up");
    if (d.gasToday.n >= MAX_PER_DAY) throw new Error("today's top-up budget is used up: try again tomorrow");
    const { native } = await v.balances();
    if (native - TOP_UP < AGENT_RESERVE) throw new Error(`the agent is keeping its last ${AGENT_RESERVE} ${v.nativeUnit} for its own fees: no top-ups for now`);
    // The slot is only used once the transfer went through: a refused or failed send costs the visitor nothing.
    const tx = await v.fundVisitor(key, TOP_UP);
    d.gasSent.push(key);
    d.gasToday.n += 1;
    log("desk", `Sent ${TOP_UP} ${v.network} ${v.nativeUnit} of fee money to visitor ${key.slice(0, 4)}…${key.slice(-4)}`); save();
    return { tx };
  }, { write: true, lock: true });
}
