import { history } from "@/lib/history";
import { handle } from "@/lib/http";

/** Price series and decision marks for one mirror market. Read-only. */
export async function GET(req: Request) {
  const market = new URL(req.url).searchParams.get("market") ?? "";
  return handle(() => history(market));
}
