import { GET as readMe } from "@/app/api/me/route";
import { aunAnswer, type Turn } from "@/lib/chat/answer";
import { gatherFacts } from "@/lib/chat/facts";
import { MODELS } from "@/lib/config";
import { asLang } from "@/lib/i18n";
import { askJson, llmLive } from "@/lib/llm";
import { allowShared, tooMany, withinBudget, withinSpend } from "@/lib/rate";
import { sessionWallet } from "@/lib/session";
import { cachedState } from "@/lib/state-cache";

export const maxDuration = 60;
/** Room for one reply. The model thinks before it writes and that counts too: with 400, answers came out cut in half. */
const ROOM = 1500;

/** Asks a wallet may make in an hour, and everyone together in a day (a wallet is free to make, so the day's total is the real limit on spending). */
const PER_HOUR = 40, PER_DAY = Math.max(0, Number(process.env.CHAT_PER_DAY ?? 1500) || 0);

/**
 * Ask Aun: POST { text, lang, page, history } → { text, go }. For a signed-in wallet (the same week-long session as
 * "My desk"). Aun only reads: what Miokuri recorded, its markets now, the asking wallet's own desk, the real
 * positions open in a wallet, and the cost of a pasted Polymarket link. It cannot trade, sign or change anything. Questions are not stored.
 */
export async function POST(req: Request) {
  const no = { headers: { "cache-control": "private, no-store" } };
  if (!(await allowShared(req, "chat", 15))) return tooMany();
  const wallet = sessionWallet(req);
  if (!wallet) return Response.json({ error: "sign in with your wallet first" }, { status: 401, ...no });
  const b = (await req.json().catch(() => ({}))) as { text?: unknown; lang?: unknown; page?: unknown; history?: unknown };
  const text = typeof b.text === "string" ? b.text.trim().slice(0, 500) : "";
  if (!text) return Response.json({ error: "ask something first" }, { status: 400, ...no });
  if (!(await withinBudget(`chat:${wallet}`, PER_HOUR, 3_600_000))) return Response.json({ error: "hourly limit" }, { status: 429, ...no });
  const lang = asLang(b.lang);
  const page = typeof b.page === "string" && /^\/[\w\-/]{0,120}$/.test(b.page) ? b.page : "/";
  const history: Turn[] = (Array.isArray(b.history) ? b.history : [])
    .filter((x): x is Turn => !!x && typeof x === "object" && ((x as Turn).who === "you" || (x as Turn).who === "aun") && typeof (x as Turn).text === "string").slice(-6);

  try {
    const [state, me] = await Promise.all([
      cachedState().then((r) => JSON.parse(r.body)).catch(() => null),
      // The same private view the person sees: the request's own cookie decides what it may read.
      readMe(new Request(new URL(`/api/me?wallet=${wallet}`, req.url), { headers: req.headers })).then((r) => r.json()).catch(() => null),
    ]);
    const facts = await gatherFacts({ text, history: history.map((h) => h.text).join("\n"), page, lang, desk: state, me, wallet });
    // Over the day's total, or when it can't be counted, Aun still answers, with the desk's own sentences instead of a model.
    const model = llmLive() && (await withinSpend("chat:all", PER_DAY, 86_400_000));
    const out = await aunAnswer({ text, lang, history, page, facts, ask: model ? (sys, user) => askJson(MODELS.chat, sys, user, ROOM) : null });
    return Response.json({ text: out.text, go: out.go, by: out.by }, no);
  } catch (e) {
    console.error("chat", (e as Error).message);
    return Response.json({ error: "the desk isn't answering right now" }, { status: 503, ...no });
  }
}
