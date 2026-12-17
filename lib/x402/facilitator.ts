// The facilitator: the service that checks an x402 payment and puts it on Solana, paying the network's fee. It never
// holds the money: the transfer goes from the buyer's wallet to the treasury. Behind its own port, so it can be changed
// with one setting (X402_FACILITATOR_URL) for any other that speaks x402 v2, PerkOS Stack included once it has Solana.
import type { PaymentPayload, Requirements, Settlement } from "./protocol";

export interface Facilitator {
  name: string;
  /** The account that pays the network's fee on `network`, or null if it doesn't take payments there. */
  feePayer(network: string): Promise<string | null>;
  verify(p: PaymentPayload, r: Requirements): Promise<{ isValid: boolean; invalidReason?: string; payer?: string }>;
  /** Throws when it isn't known whether the payment went through (no answer, a server error). */
  settle(p: PaymentPayload, r: Requirements): Promise<Settlement>;
}

const URL_ = () => (process.env.X402_FACILITATOR_URL || "https://facilitator.payai.network").replace(/\/$/, "");

async function ask<T>(path: string, body?: unknown, ms = 10_000): Promise<{ status: number; data: T }> {
  const res = await fetch(`${URL_()}${path}`, {
    method: body ? "POST" : "GET",
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(ms),
  });
  const data = (await res.json().catch(() => null)) as T | null;
  if (!data || typeof data !== "object") throw new Error(`facilitator ${path} ${res.status}`);
  return { status: res.status, data };
}

const body = (p: PaymentPayload, r: Requirements) => ({ x402Version: 2, paymentPayload: p, paymentRequirements: r });

export const httpFacilitator: Facilitator = {
  name: "x402-http",
  async feePayer(network) {
    type Kind = { x402Version: number; scheme: string; network: string; extra?: { feePayer?: string } };
    const { data } = await ask<{ kinds?: Kind[] }>("/supported");
    return data.kinds?.find((k) => k.x402Version === 2 && k.scheme === "exact" && k.network === network)?.extra?.feePayer ?? null;
  },
  async verify(p, r) {
    const { status, data } = await ask<{ isValid?: boolean; invalidReason?: string; payer?: string }>("/verify", body(p, r));
    if (typeof data.isValid !== "boolean") throw new Error(`facilitator /verify ${status}`);
    return { isValid: data.isValid, invalidReason: data.invalidReason, payer: data.payer };
  },
  async settle(p, r) {
    const { status, data } = await ask<Partial<Settlement>>("/settle", body(p, r), 30_000);
    if (typeof data.success !== "boolean") throw new Error(`facilitator /settle ${status}`);
    return { success: data.success, transaction: data.transaction ?? "", network: data.network ?? r.network, payer: data.payer, errorReason: data.errorReason };
  },
};
