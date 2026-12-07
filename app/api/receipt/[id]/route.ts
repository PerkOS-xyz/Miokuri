import { load } from "@/lib/store";
import { canonical, receiptRoot } from "@/lib/receipt";
import { handle } from "@/lib/http";

/** The exact bytes that were hashed (a receipt or a lesson), so anyone can recompute the root and compare it with the on-chain memo. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return handle(() => {
    // Receipts and lessons are hashed the same way: everything except the root and the anchor.
    const d = load();
    const r = d.receipts.find((x) => x.id === id) ?? d.lessons.find((x) => x.id === id) ?? d.perpReceipts.find((x) => x.id === id);
    if (!r) throw new Error("receipt not found");
    const { root, anchor, ...body } = r;
    return { root, recomputed: receiptRoot(r as unknown as Record<string, unknown>), anchor, canonical: canonical(body) };
  });
}
