import { MODELS, PRICE_PER_M } from "../config";
import type { LlmProvider, LlmResult } from "../ports";

/**
 * Model-provider adapter: any endpoint that speaks the OpenAI chat-completions API.
 * LLM_BASE_URL picks the provider (default: OpenRouter); LLM_API_KEY or OPENROUTER_API_KEY is the key.
 */
export function openAiCompatible(baseUrl = MODELS.baseUrl, apiKey = MODELS.apiKey): LlmProvider {
  const host = (() => { try { return new URL(baseUrl).host; } catch { return baseUrl; } })();
  const reportsCost = /openrouter\.ai$/.test(host);
  const live = () => apiKey.length > 0;
  return {
    id: "openai-compatible",
    name: host,
    live,
    async askJson<T>(model: string, system: string, user: string, maxTokens = 500): Promise<LlmResult<T>> {
      if (!live()) return { ok: false, data: null, model: "rule-based (no model key)", costUsd: 0, error: "no api key" };
      try {
        const res = await fetch(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}`, "X-Title": "Solana Trading Agent" },
          body: JSON.stringify({
            model,
            messages: [
              { role: "system", content: system + "\nReply with one JSON object and nothing else." },
              { role: "user", content: user },
            ],
            temperature: 0.2,
            max_tokens: maxTokens,
            response_format: { type: "json_object" },
            // Asks the provider to return what the call cost. Only sent where it is understood.
            ...(reportsCost ? { usage: { include: true } } : {}),
          }),
          signal: AbortSignal.timeout(45_000),
        });
        const body = await res.json();
        if (!res.ok) return { ok: false, data: null, model, costUsd: 0, error: `${res.status} ${JSON.stringify(body).slice(0, 200)}` };
        const text: string = body.choices?.[0]?.message?.content ?? "";
        const usage = body.usage ?? {};
        const [pin, pout] = PRICE_PER_M[model] ?? [1, 5];
        const costUsd = typeof usage.cost === "number" ? usage.cost : ((usage.prompt_tokens ?? 0) * pin + (usage.completion_tokens ?? 0) * pout) / 1e6;
        const start = text.indexOf("{");
        const end = text.lastIndexOf("}");
        if (start < 0 || end <= start) return { ok: false, data: null, model, costUsd, error: "no JSON in reply" };
        return { ok: true, data: JSON.parse(text.slice(start, end + 1)) as T, model, costUsd, cut: body.choices?.[0]?.finish_reason === "length" };
      } catch (e) {
        return { ok: false, data: null, model, costUsd: 0, error: (e as Error).message.slice(0, 200) };
      }
    },
  };
}
