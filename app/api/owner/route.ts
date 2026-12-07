import { isAdmin } from "@/lib/store";

/** Lets the owner's browser check its key before keeping it. Says nothing when no key is configured. */
export async function POST(req: Request) {
  return Response.json({ ok: Boolean(process.env.ADMIN_TOKEN) && isAdmin(req) });
}
