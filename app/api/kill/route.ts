import { setKillSwitch } from "@/lib/desk";
import { handle } from "@/lib/http";

export const maxDuration = 60;

export async function POST(req: Request) {
  const { on } = (await req.json().catch(() => ({}))) as { on?: boolean };
  return handle(() => setKillSwitch(Boolean(on)), { req, admin: true, write: true, lock: true });
}
