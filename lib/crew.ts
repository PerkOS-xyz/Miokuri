import { EN, msg, type T } from "./i18n";

/**
 * The crew's names (brand decision, 8 Dec 2026). Miokuri is the lead character and the product; each seat has a
 * member of PerkOS's Solana crew (the Solana lore, shared by PerkOS products on Solana only). Display only: code, receipts, IDs and contracts keep the seat key ("trader").
 * Public and Pro write "Name · Seat"; Simple, for people new to trading, puts the seat first: "Seat (Name)".
 */
export type Seat = "scout" | "strategist" | "risk" | "trader" | "auditor";

export const CREW: Record<Seat, { name: string; kanji: string; seat: string }> = {
  scout: { name: "Hikari", kanji: "光", seat: msg("Scout") },
  strategist: { name: "Kenji", kanji: "賢治", seat: msg("Strategist") },
  // The stone komainu: never a person. The seat's verdict never uses a model (the chat Aun answers in, lib/chat, only words what the desk recorded).
  risk: { name: "Aun", kanji: "阿吽", seat: msg("Risk||the crew seat that can say no") },
  trader: { name: "Rin", kanji: "凛", seat: msg("Trader") },
  auditor: { name: "Tadashi", kanji: "正", seat: msg("Auditor") },
};

/** "Rin · Trader": the public site and Pro. */
export const seatTitle = (s: Seat, t: T = EN) => `${CREW[s].name} · ${t(CREW[s].seat)}`;
/** "Trader (Rin)": Simple mode, where the job matters more than the name. */
export const seatPlain = (s: Seat, t: T = EN) => `${t(CREW[s].seat)} (${CREW[s].name})`;
