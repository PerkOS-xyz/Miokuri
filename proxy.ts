import { NextResponse, type NextRequest } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { findReceipt, hydrate, load } from "@/lib/store";

/**
 * A real 404 for creator and decision pages that don't exist. Those pages stream (Next 16 cache components), so the
 * status is sent before the page can call notFound(); checking here first keeps search engines and link previews from
 * treating an unknown id as a live page. Only /c/<wallet> and /r/<id> run through this.
 */
export async function proxy(request: NextRequest) {
  const [, kind, id] = request.nextUrl.pathname.split("/");
  let exists = false;
  try {
    await hydrate();
    const d = load();
    if (kind === "c") { try { exists = !!d.profiles[new PublicKey(id).toBase58()]; } catch { exists = false; } }
    // In the window, kept whole under its own key after leaving it, or (early decisions) only in the compact archive.
    else if (kind === "r") exists = /^r\d{1,7}-\d{1,9}$/.test(id) && (d.receipts.some((r) => r.id === id) || (d.archive ?? []).some((a) => a.id === id) || !!(await findReceipt(id)));
  } catch {
    // The store didn't answer: let the page render and decide.
    return NextResponse.next();
  }
  if (exists) return NextResponse.next();
  const what = kind === "c" ? "creator" : "decision";
  return new NextResponse(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Not found · Miokuri</title></head>` +
    `<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0B0A12;color:#F2EFF8;font-family:system-ui,sans-serif">` +
    `<div style="text-align:center"><p style="font-size:14px;color:#A7A2B8">404</p><h1 style="font-weight:500">No ${what} here</h1>` +
    `<p><a href="/" style="color:#14F195">Back to Miokuri</a></p></div></body></html>`,
    { status: 404, headers: { "content-type": "text/html; charset=utf-8" } },
  );
}

export const config = { matcher: ["/c/:wallet", "/r/:id"] };
