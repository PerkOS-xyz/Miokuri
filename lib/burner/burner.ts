import { onlyBlockhashMissing } from "../tx-error";
import { msg } from "../i18n";
import { NET } from "../network";
/**
 * Burner wallets for pm-AMM devnet apps: your users trade in one tap, with no
 * wallet extension and no devnet setup.
 *
 * On first load, a keypair is created in the browser (localStorage) and funded
 * by the pm-AMM faucet (1,000 mUSDC + a little devnet SOL for fees). The
 * returned client signs with it directly — no popups.
 *
 * CHAIN ONLY: the secret key lives in localStorage. Never use this pattern
 * with real funds; for mainnet, use a real wallet or an embedded-wallet
 * provider.
 *
 * Deps: @pm-amm/sdk @solana/web3.js @anchor-lang/core @solana/spl-token bs58
 */
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  Transaction,
  type TransactionInstruction,
  VersionedTransaction,
} from "@solana/web3.js";
import { AnchorProvider } from "@anchor-lang/core";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PmAmmClient } from "@pm-amm/sdk";
import bs58 from "bs58";

export const CHAIN = {
  // Browser RPC. Public on purpose (it ships in the page): use a key restricted to this site's domains.
  rpc: process.env.NEXT_PUBLIC_SOLANA_RPC_URL || NET.publicRpc,
  genesisHash: NET.genesis,
  programId: new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"),
  usdcMint: new PublicKey(NET.quoteMint), // mUSDC on devnet, USDC on mainnet; 6 dp
  // The pm-AMM devnet faucet. There is no faucet on mainnet: real money is never handed out.
  faucetUrl: NET.testMoney ? "https://pm-amm-devnet.vercel.app/api/faucet" : "",
};

/** Change it per app so two apps on the same domain don't share a wallet. */
const DEFAULT_KEY = "pm-amm-burner";

// ---- storage -------------------------------------------------------------

/** The saved burner, or a new one (saved immediately). Browser only. */
export function loadOrCreateBurner(storageKey = DEFAULT_KEY): Keypair {
  const saved = localStorage.getItem(storageKey);
  if (saved) {
    try {
      return Keypair.fromSecretKey(bs58.decode(saved));
    } catch {
      // corrupted entry: fall through and replace it
    }
  }
  const kp = Keypair.generate();
  localStorage.setItem(storageKey, bs58.encode(kp.secretKey));
  return kp;
}

/** Base58 secret key: importable in Phantom / Solflare, or on another device. */
export function exportBurner(storageKey = DEFAULT_KEY): string | null {
  return localStorage.getItem(storageKey);
}

/** Replace the burner with an exported one. Throws on an invalid key. */
export function importBurner(secretBase58: string, storageKey = DEFAULT_KEY): Keypair {
  const kp = Keypair.fromSecretKey(bs58.decode(secretBase58.trim()));
  localStorage.setItem(storageKey, bs58.encode(kp.secretKey));
  return kp;
}

/** Forget the burner (a fresh one is created on the next load). */
export function resetBurner(storageKey = DEFAULT_KEY): void {
  localStorage.removeItem(storageKey);
}

// ---- balances & funding ---------------------------------------------------

export interface Balances {
  sol: number;
  usdc: number;
}

export async function getBalances(connection: Connection, owner: PublicKey): Promise<Balances> {
  const ata = getAssociatedTokenAddressSync(CHAIN.usdcMint, owner);
  const [lamports, usdc] = await Promise.all([
    connection.getBalance(owner),
    connection
      .getTokenAccountBalance(ata)
      .then((b) => Number(b.value.uiAmount ?? 0))
      .catch(() => 0), // no token account yet
  ]);
  return { sol: lamports / LAMPORTS_PER_SOL, usdc };
}

export type FundResult =
  | { funded: true; signature: string; usdc: number; sol: number }
  | { funded: false; reason: string; retryAfterSecs?: number };

/**
 * Ask the faucet for mUSDC (+ devnet SOL for fees) as a "player" wallet.
 * Never throws: a refusal (e.g. 1 claim per wallet per hour) comes back as
 * `{ funded: false, reason }` so the UI can show it.
 */
export async function fundBurner(connection: Connection, owner: PublicKey): Promise<FundResult> {
  if (!CHAIN.faucetUrl) return { funded: false, reason: "there is no faucet on mainnet" } as FundResult;
  try {
    const res = await fetch(CHAIN.faucetUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet: owner.toBase58(), role: "player" }),
    });
    const body = await res.json();
    if (!res.ok) {
      const retry = Number(res.headers.get("Retry-After")) || undefined;
      return { funded: false, reason: body.error ?? `faucet ${res.status}`, retryAfterSecs: retry };
    }
    await connection.confirmTransaction(body.signature, "confirmed");
    return { funded: true, signature: body.signature, usdc: body.amount, sol: body.sol ?? 0 };
  } catch (e) {
    // fetch() only throws on network / CORS failures, with a cryptic message.
    const why = e instanceof Error ? e.message : String(e);
    return { funded: false, reason: `faucet unreachable (${why})` };
  }
}

/** Below these, `ensureFunded` asks the faucet for a top-up. */
export const LOW = { sol: 0.003, usdc: 10 };

/** Fund the wallet if it is low on SOL or mUSDC. */
export async function ensureFunded(connection: Connection, owner: PublicKey) {
  const before = await getBalances(connection, owner);
  if (before.sol >= LOW.sol && before.usdc >= LOW.usdc) return { balances: before, fund: null };
  const fund = await fundBurner(connection, owner);
  return { balances: fund.funded ? await getBalances(connection, owner) : before, fund };
}

// ---- signing client -------------------------------------------------------

const devnetChecked = new WeakMap<Connection, Promise<void>>();

/**
 * Program ids are the same on mainnet, and the hook accepts any RPC URL: refuse to sign unless the
 * connection really is devnet (checked once per connection, by genesis hash).
 */
export function assertNetworkConnection(connection: Connection): Promise<void> {
  let check = devnetChecked.get(connection);
  if (!check) {
    check = connection.getGenesisHash().then((hash) => {
      if (hash !== CHAIN.genesisHash) throw new Error(NET.isMainnet ? msg("RPC is not mainnet-beta: the wallet refuses to sign") : msg("RPC is not devnet: the wallet refuses to sign"));
    });
    devnetChecked.set(connection, check);
    check.catch(() => devnetChecked.delete(connection)); // an RPC hiccup is not remembered; a wrong network fails again anyway
  }
  return check;
}

/**
 * Anchor wallet interface backed by a local keypair (signs without popups).
 * `guard` runs before every signature and must throw to stop it.
 */
export function keypairWallet(kp: Keypair, guard?: () => Promise<void>) {
  const sign = <T extends Transaction | VersionedTransaction>(tx: T): T => {
    if (tx instanceof VersionedTransaction) tx.sign([kp]);
    else tx.partialSign(kp);
    return tx;
  };
  return {
    publicKey: kp.publicKey,
    payer: kp,
    signTransaction: async <T extends Transaction | VersionedTransaction>(tx: T) => {
      await guard?.();
      return sign(tx);
    },
    signAllTransactions: async <T extends Transaction | VersionedTransaction>(txs: T[]) => {
      await guard?.();
      return txs.map(sign);
    },
  };
}

/**
 * Builds one transaction from `ixs` with `feePayer`, has `sign` sign it, sends and confirms it. Devnet only: the
 * connection's genesis hash is checked before anything is signed.
 */
export async function sendInstructionsWith(
  connection: Connection, feePayer: PublicKey, ixs: TransactionInstruction[], sign: (tx: Transaction) => Promise<Transaction>,
): Promise<string> {
  await assertNetworkConnection(connection);
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer, blockhash, lastValidBlockHeight }).add(...ixs);
  const signed = await sign(tx);
  // A wallet can take long enough (a pending sign-in, a locked wallet) that the blockhash expires while it waits.
  // Then nothing can land: say so before sending, instead of a generic network error.
  if ((await connection.getBlockHeight("confirmed")) > lastValidBlockHeight) throw new Error("signing took too long: the transaction expired before it was sent");
  const raw = signed.serialize();
  // A load-balanced RPC can run the pre-check on a node a slot or two behind, which does not know the blockhash
  // yet. The same signed bytes can go again without that check: nothing new to sign, and the chain still decides.
  const sig = await connection.sendRawTransaction(raw).catch((e) => {
    if (onlyBlockhashMissing(e)) return connection.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 3 });
    throw e;
  });
  const res = await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
  if (res.value.err) throw new Error(`transaction failed: ${JSON.stringify(res.value.err)}`);
  return sig;
}

/** A pm-AMM client that signs with the burner, and only on devnet. */
export function createBurnerClient(connection: Connection, kp: Keypair): PmAmmClient {
  const provider = new AnchorProvider(connection, keypairWallet(kp, () => assertNetworkConnection(connection)), { commitment: "confirmed" });
  return PmAmmClient.fromProvider(provider, CHAIN.programId, CHAIN.usdcMint);
}
