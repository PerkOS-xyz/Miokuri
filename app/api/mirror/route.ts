import { openMirror } from "@/lib/desk";
import { handle } from "@/lib/http";

export const maxDuration = 60;

export async function POST(req: Request) {
  // `sourceMarketId` is the id of the market on the configured source; `polymarketId` is its older name.
  const body = (await req.json().catch(() => ({}))) as { sourceMarketId?: string; polymarketId?: string };
  const id = body.sourceMarketId ?? body.polymarketId;
  return handle(() => openMirror(id && /^[\w-]{1,80}$/.test(id) ? id : undefined), { req, admin: true, write: true });
}
