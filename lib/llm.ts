import { llm } from "./wiring";
import type { LlmResult } from "./ports";

export type { LlmResult };

/** What the roles call. Each role passes its own model and its own context: nothing is shared between them. */
export const llmLive = () => llm().live();
export const askJson = <T>(model: string, system: string, user: string, maxTokens = 500): Promise<LlmResult<T>> => llm().askJson<T>(model, system, user, maxTokens);
