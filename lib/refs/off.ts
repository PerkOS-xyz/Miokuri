import type { ExecReference } from "../ports";

/** No executable reference: receipts carry only the source's own price. */
export const noRef: ExecReference = { id: "off", name: "none", quote: async () => null };
