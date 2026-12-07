import { hydrate, load } from "@/lib/store";
import { canonical, receiptRoot } from "@/lib/receipt";
import { handle } from "@/lib/http";

/**
 * The exact bytes that were hashed (a receipt or a lesson), so anyone can recompute the root and compare it with the
 * on-chain memo. With ?raw=1 the answer is those bytes alone, as a file: `shasum -a 256` on it prints the root.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const find = () => {
    // Receipts and lessons are hashed the same way: everything except the root and the anchor.
    const d = load();
    const r = d.receipts.find((x) => x.id === id) ?? d.lessons.find((x) => x.id === id) ?? d.perpReceipts.find((x) => x.id === id);
    if (!r) throw new Error("receipt not found");
    return r;
  };
  if (new URL(req.url).searchParams.get("raw") === "1") {
    try {
      await hydrate();
      const { root: _r, anchor: _a, ...body } = find();
      void _r; void _a;
      return new Response(canonical(body), { headers: { "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="miokuri-${id}.json"` } });
    } catch (e) {
      return Response.json({ error: (e as Error).message.slice(0, 200) }, { status: 404 });
    }
  }
  return handle(() => {
    const r = find();
    const { root, anchor, ...body } = r;
    return { root, recomputed: receiptRoot(r as unknown as Record<string, unknown>), anchor, canonical: canonical(body) };
  });
}
