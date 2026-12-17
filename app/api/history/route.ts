import { history } from "@/lib/history";
import { handle } from "@/lib/http";
import { allow, tooMany } from "@/lib/rate";

/** Price series and decision marks for one mirror market. Read-only. */
export async function GET(req: Request) {
  if (!allow(req, "history", 60)) return tooMany();
  const market = new URL(req.url).searchParams.get("market") ?? "";
  return handle(() => history(market));
}
