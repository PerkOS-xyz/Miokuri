import { fromOwnPages, newPass, PASS_SECONDS } from "@/lib/access/pass";
import { PASS_COOKIE, passSecret } from "@/lib/door";
import { allowShared, tooMany } from "@/lib/rate";

/**
 * The "Continue" button of a person past the day's free pages (lib/door.ts): a pass for one more day's worth, and back to the page.
 * In production Vercel's firewall checks first that a person's browser is asking (rule "Continue button: people only"), and
 * that check loads this address again when it ends: that is why this is a GET. It changes nothing but the visitor's own cookie.
 */
export async function GET(req: Request) {
  if (!fromOwnPages(req.headers) || !passSecret()) return Response.json({ error: "not allowed" }, { status: 403 });
  // Enough for an office behind one address; not for a program that asks for one pass after another.
  if (!(await allowShared(req, "pass", 40, 86_400_000))) return tooMany();
  const to = new URL(req.url).searchParams.get("to") ?? "";
  // Only back to one of Miokuri's pages.
  const back = /^\/([\w./-]*)(\?[^\s\\]*)?$/.test(to) && !to.includes("//") ? to : "/";
  return new Response(null, { status: 303, headers: { location: back, "cache-control": "no-store", "set-cookie": `${PASS_COOKIE}=${newPass(passSecret())}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${PASS_SECONDS}` } });
}
