import type { Judge } from "../ports";

/** No judge configured: every question comes back unanswered and callers use their fallbacks. */
export const noJudge: Judge = {
  id: "off",
  name: "none",
  live: () => false,
  ask: async () => ({ ok: false, answers: {}, model: "none", error: "no judge configured" }),
};
