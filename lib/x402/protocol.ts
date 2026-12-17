// x402 version 2, the parts Miokuri uses (the same file as in Tadashi): what a 402 answer says, what a payment carries, and how both travel in HTTP
// headers. Follows the published spec (x402-specification-v2, transports-v2/http, schemes/exact/svm). Pure: no I/O.
import { createHash } from "node:crypto";

export const H_REQUIRED = "PAYMENT-REQUIRED";
export const H_SIGNATURE = "PAYMENT-SIGNATURE";
export const H_RESPONSE = "PAYMENT-RESPONSE";

export const SOLANA_MAINNET = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
export const SOLANA_DEVNET = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1";

export interface Requirements {
  scheme: "exact";
  network: string;
  /** In the token's smallest units: "10000" is 0.01 USDC. */
  amount: string;
  asset: string;
  payTo: string;
  maxTimeoutSeconds: number;
  /** feePayer: the facilitator's account, which pays the network's fee and signs last. */
  extra: { feePayer: string };
}
export interface Resource { url: string; description: string; mimeType: string; serviceName: string; tags?: string[]; iconUrl?: string }
export interface PaymentRequired { x402Version: 2; error: string; resource: Resource; accepts: Requirements[]; extensions?: Record<string, unknown> }
export interface PaymentPayload { x402Version: 2; accepted: Requirements; payload: { transaction: string }; [k: string]: unknown }
export interface Settlement { success: boolean; transaction: string; network: string; payer?: string; errorReason?: string }

export const encode = (o: unknown) => Buffer.from(JSON.stringify(o), "utf8").toString("base64");

/** Reads a payment from its header. Null when it isn't one: nothing about it is trusted until the facilitator checks it. */
export function parsePayment(header: string): PaymentPayload | null {
  if (header.length > 16_000) return null;
  try {
    const p = JSON.parse(Buffer.from(header, "base64").toString("utf8")) as Partial<PaymentPayload>;
    const a = p?.accepted as Partial<Requirements> | undefined;
    if (p?.x402Version !== 2 || !a || typeof a !== "object" || typeof p.payload?.transaction !== "string") return null;
    return messageHash(p.payload.transaction) ? (p as PaymentPayload) : null;
  } catch {
    return null;
  }
}

/** The payment is for exactly what was asked: same network, token, amount, receiver and fee payer. */
export const sameTerms = (a: Partial<Requirements>, b: Requirements) =>
  a.scheme === b.scheme && a.network === b.network && a.amount === b.amount && a.asset === b.asset && a.payTo === b.payTo && a.extra?.feePayer === b.extra.feePayer;

/**
 * What identifies a payment: the hash of the transaction's message, without its signatures. The fee payer's signature is
 * still blank when it arrives, so anyone could fill it with anything: the whole transaction would hash differently, the message doesn't.
 */
export function messageHash(transaction: string): string | null {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(transaction)) return null;
  const b = Buffer.from(transaction, "base64");
  if (b.length < 100 || b.length > 4096) return null;
  // Version 1 transactions start with their version and carry the signatures at the end; the others, at the start.
  const message = b[0] & 0x80 ? b.subarray(0, b.length - 64 * b[1]) : b.subarray(1 + 64 * b[0]);
  return message.length >= 40 ? createHash("sha256").update(message).digest("hex") : null;
}
