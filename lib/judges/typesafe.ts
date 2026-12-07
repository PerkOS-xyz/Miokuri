import type { Judge, JudgeAnswer, JudgeQuestion } from "../ports";

/**
 * Judge adapter for TypeSafe's System One API (model Jev): typed answers with calibrated probabilities.
 * TYPESAFE_API_KEY enables it; TYPESAFE_MODEL and TYPESAFE_BASE_URL are optional.
 */
export function typeSafeJudge(
  apiKey = process.env.TYPESAFE_API_KEY || "",
  model = process.env.TYPESAFE_MODEL || "jev-latest",
  baseUrl = process.env.TYPESAFE_BASE_URL || "https://api.typesafe.ai",
): Judge {
  return {
    id: "typesafe",
    name: "TypeSafe Jev",
    live: () => apiKey.length > 0,
    async ask(state, questions: Record<string, JudgeQuestion>) {
      if (!apiKey) return { ok: false, answers: {}, model, error: "no api key" };
      try {
        const res = await fetch(`${baseUrl}/v1/systemone`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({ model, state, questions }),
          signal: AbortSignal.timeout(10_000),
        });
        const body = (await res.json().catch(() => null)) as { model?: string; answers?: Record<string, JudgeAnswer>; error?: unknown } | null;
        if (!res.ok || !body?.answers) return { ok: false, answers: {}, model, error: `TypeSafe ${res.status}` };
        // Keep only well-formed answers: the caller treats a missing answer as "not judged".
        const answers: Record<string, JudgeAnswer> = {};
        for (const [id, a] of Object.entries(body.answers)) {
          if (a?.type === "choice" && typeof a.choice === "string" && a.probabilities) answers[id] = a;
          else if (a?.type === "noul" && typeof a.noul === "number") answers[id] = a;
          else if (a?.type === "score" && typeof a.score === "number") answers[id] = a;
        }
        return { ok: true, answers, model: `typesafe/${body.model || model}` };
      } catch (e) {
        return { ok: false, answers: {}, model, error: (e as Error).message.split("\n")[0].slice(0, 120) };
      }
    },
  };
}
