import { allowShared, tooMany } from "@/lib/rate";
import { msg } from "@/lib/i18n";
import { feeConfig } from "@/lib/fees";
import { creditPool } from "@/lib/liquidity";
import { claimTrade } from "@/lib/reported-trades";
import { load, log, save, withLock } from "@/lib/store";
import { venue } from "@/lib/wiring";
import { handle } from "@/lib/http";

export const maxDuration = 60;

/**
 * A visitor reports a trade it signed with its own burner wallet. Nothing is recorded on the visitor's word:
 * the venue is asked whether that transaction is confirmed, was signed by that wallet and traded that market.
 */
export async function POST(req: Request) {
  if (!(await allowShared(req, "visit", 20))) return tooMany();
  const b = (await req.json().catch(() => ({}))) as { wallet?: string; tx?: string; side?: string; usdc?: number; marketPda?: string; copyOf?: string };
  return handle(async () => {
    const v = venue();
    const wallet = v.normalizeAddress(String(b.wallet));
    const tx = String(b.tx);
    const marketPda = String(b.marketPda);
    const claimed = typeof b.usdc === "number" ? b.usdc : Number.NaN;
    if (!Number.isFinite(claimed) || claimed <= 0) throw new Error("the amount must be a positive number");
    if (!v.isTxId(tx)) throw new Error("that is not a transaction signature");
    if (!load().markets.some((m) => m.pda === marketPda)) throw new Error(msg("unknown market"));

    // Checked before taking the writer lock: the chain may be slow, the desk should not wait on it.
    let checked: Awaited<ReturnType<typeof v.verifyTrade>>;
    const fees = feeConfig();
    try { checked = await v.verifyTrade({ tx, wallet, marketRef: marketPda, feeTo: fees.wallet, ...(fees.poolWallet ? { poolTo: fees.poolWallet } : {}) }); }
    catch { throw new Error(`could not check that transaction on ${v.network} right now: nothing was recorded, try again in a moment`); }
    if (!checked.ok) throw new Error(`trade not recorded: ${checked.reason ?? "it could not be verified"}`);
    if (!checked.quoteSpent || !checked.side) throw new Error(msg("trade not recorded: that transaction didn't buy shares in this market with this wallet's tokens"));

    await withLock(async () => {
      const d = load();
      if (d.visitorTrades.some((x) => x.tx === tx)) throw new Error(msg("that transaction is already recorded"));
      if (!d.markets.some((m) => m.pda === marketPda)) throw new Error(msg("unknown market"));
      claimTrade(d.usedTrades, tx, checked.at);
      // The amount and the side are what the chain shows: the wallet's quote token spent, and the shares it gained.
      // Nothing from the visitor's report is recorded as fact.
      const usdc = Math.min(checked.quoteSpent!, 1000);
      const side = checked.side!;
      // A copy of a decision counts only when that receipt exists and is the same market and side.
      const of = typeof b.copyOf === "string" ? d.receipts.find((r) => r.id === b.copyOf) : undefined;
      const copyOf = of && of.signal.marketPda === marketPda && of.signal.side === side ? of.id : undefined;
      d.visitorTrades.push({ wallet, tx, side, usdc, marketPda, ts: Date.now(), ...(copyOf ? { copyOf } : {}), ...(checked.feePaid ? { fee: checked.feePaid } : {}), ...(checked.poolPaid ? { pool: checked.poolPaid } : {}) });
      // The fee's pool part is owed to this market's pool; the desk deposits it there on a later turn.
      if (checked.poolPaid) creditPool(d.liquidityFund, marketPda, checked.poolPaid);
      if (d.visitorTrades.length > 1000) d.visitorTrades = d.visitorTrades.slice(-1000);
      log("desk", `Visitor ${wallet.slice(0, 4)}…${wallet.slice(-4)} ${copyOf ? `copied ${copyOf}` : "traded"} ${side.toUpperCase()} from its own wallet`); save();
    }, 25_000);
  }, { write: true });
}
