import { setKillSwitch } from "@/lib/desk";
import { handle } from "@/lib/http";

export const maxDuration = 60;

export async function POST(req: Request) {
  const { on } = (await req.json().catch(() => ({}))) as { on?: boolean };
  // Only an explicit true or false: a missing or malformed value must never flip the switch by accident.
  if (typeof on !== "boolean") return Response.json({ error: "send {\"on\": true} or {\"on\": false}" }, { status: 400 });
  return handle(() => setKillSwitch(on), { req, admin: true, write: true, lock: true });
}
