import { allowShared, tooMany } from "@/lib/rate";
import { msg } from "@/lib/i18n";
import { NET } from "@/lib/network";
import { geoOf } from "@/lib/geo";
import { feeConfig, feeRoles } from "@/lib/fees";
import { PublicKey } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { handle } from "@/lib/http";
import { hydrate, load } from "@/lib/store";
import { agentWallets, venue } from "@/lib/wiring";
import type { PlainIx } from "@/lib/ports";

export const maxDuration = 30;

/** Most moved in at once. With real money it stays small: what sits in the autopilot wallet is what is at risk. */
const MAX_FUND = NET.isMainnet ? 25 : 50;
const plain = (ix: { programId: PublicKey; keys: { pubkey: PublicKey; isSigner: boolean; isWritable: boolean }[]; data: Buffer }): PlainIx => ({
  programId: ix.programId.toBase58(),
  keys: ix.keys.map((k) => ({ pubkey: k.pubkey.toBase58(), isSigner: k.isSigner, isWritable: k.isWritable })),
  data: Buffer.from(ix.data).toString("base64"),
});

/**
 * Prepares the transactions a visitor signs in their own wallet to run the autopilot: grant (create the agent
 * account and give the autopilot its limited role), fund, revoke, withdraw. Nothing here signs or sends: anyone may
 * ask, but only the owner's wallet can sign what comes back. Grant uses the daily limit the owner already signed.
 */
export async function POST(req: Request) {
  if (!(await allowShared(req, "prepare", 30))) return tooMany();
  const b = (await req.json().catch(() => ({}))) as { wallet?: string; action?: string; amount?: number; perDay?: number };
  return handle(async () => {
    const v = venue();
    const owner = v.normalizeAddress(String(b.wallet));
    const ag = agentWallets();
    if (!ag.live()) throw new Error(msg("the autopilot is not available on this deployment"));
    const scope = v.agentScope?.();
    if (!scope) throw new Error(`${v.name} has no autopilot scope`);
    const d = load();

    if (b.action === "grant") {
      const geo = geoOf(req.headers);
      if (geo.enforced && geo.blocked) throw new Error(`the autopilot isn't offered in your country (${geo.country}) yet`);
      let rules = d.members[owner]?.autopilot;
      // The page just saved these limits, maybe through another instance: read them again before granting older ones.
      if (b.perDay != null && rules?.perDayUsdc !== b.perDay) {
        await new Promise((ok) => setTimeout(ok, 2600));
        rules = (await hydrate()).members[owner]?.autopilot;
      }
      if (!rules?.on) throw new Error(msg("save your autopilot limits first (signed), then grant"));
      return { txs: await ag.grant(owner, { perDay: rules.perDayUsdc, programs: scope.programs, quoteMint: scope.quoteMint, ...feeRoles(rules.perDayUsdc, feeConfig()) }) };
    }
    if (b.action === "revoke") return { txs: [await ag.revoke(owner)].filter((t) => t.length) };
    if (b.action === "withdraw") {
      const mints = v.tokensOf ? await v.tokensOf(d.markets.map((m) => m.pda)) : [scope.quoteMint];
      return { txs: [await ag.withdraw(owner, mints)].filter((t) => t.length) };
    }
    if (b.action === "fund") {
      const amount = Math.round(Number(b.amount) * 100) / 100;
      if (!(amount >= 1 && amount <= MAX_FUND)) throw new Error(`fund 1 to ${MAX_FUND} ${NET.unit}`);
      const st = await ag.status(owner);
      if (!st.exists) throw new Error(msg("grant the autopilot first: that creates your agent account"));
      const mint = new PublicKey(scope.quoteMint), who = new PublicKey(owner), to = new PublicKey(st.account);
      const from = getAssociatedTokenAddressSync(mint, who), dest = getAssociatedTokenAddressSync(mint, to, true);
      return { txs: [[
        plain(createAssociatedTokenAccountIdempotentInstruction(who, dest, to, mint)),
        plain(createTransferInstruction(from, dest, who, BigInt(Math.round(amount * 1e6)))),
      ]] };
    }
    throw new Error("unknown action");
  });
}
