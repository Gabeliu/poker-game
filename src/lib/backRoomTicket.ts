/** A Back Room ticket (server/services/backRoomSaves.ts), "FOX-4821", read
 * from however it was typed: any case, with or without the dash, and with a
 * Chinese keyboard's full-width letters and digits. Null if it isn't one. */
export function cleanTicket(typed: unknown): string | null {
  if (typeof typed !== "string" || typed.length > 40) return null;
  const m = /^([A-Z]{3,6})(\d{4})$/.exec(typed.normalize("NFKC").toUpperCase().replace(/[^\p{L}\p{N}]/gu, ""));
  return m ? `${m[1]}-${m[2]}` : null;
}

export type TicketError =
  /** Nothing is kept under it. */
  | "unknown"
  /** Too many tries from one address. */
  | "slow"
  /** Couldn't be reached, or didn't answer. */
  | "down";
