import { createHash } from "node:crypto";

/** Deterministic JSON: sorted keys, no whitespace. Same input, same root, on any machine. */
export function canonical(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(typeof v === "number" && !Number.isFinite(v) ? null : v ?? null);
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  const o = v as Record<string, unknown>;
  return "{" + Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => JSON.stringify(k) + ":" + canonical(o[k])).join(",") + "}";
}

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Root of a receipt: everything except the root itself and the on-chain anchor. */
export function receiptRoot(r: Record<string, unknown>): string {
  const { root: _r, anchor: _a, ...body } = r;
  void _r; void _a;
  return sha256(canonical(body));
}
