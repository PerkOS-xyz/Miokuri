import { followActiveWallet } from "@/lib/desk";
import { handle } from "@/lib/http";

export const maxDuration = 60;

export async function POST(req: Request) {
  const { marketPda } = (await req.json().catch(() => ({}))) as { marketPda?: string };
  return handle(() => followActiveWallet(String(marketPda ?? "")), { req, admin: true, write: true, lock: true });
}
