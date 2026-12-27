import { roomStore } from "@/server/services/roomStore";

/** Answered directly, without waking Next.js: for the keep-awake request
 * (server.ts) and for a host's health checks. */
export const HEALTH_PATH = "/healthz";
/** The same, and whether anyone's playing: putting up a new version closes
 * every table, so it's worth a look first. Counts only, nothing about who. */
export const BUSY_PATH = "/healthz?tables";

/** Tables with a person at them right now, and how many people that is. */
export function busyNow(): { tables: number; people: number } {
  let tables = 0;
  let people = 0;
  for (const room of roomStore.all()) {
    const here = room.players.filter((p) => !p.bot && p.connectionStatus === "connected").length;
    if (here) tables++;
    people += here;
  }
  return { tables, people };
}

/** What to answer, or null if that isn't what was asked for. */
export function healthReply(url: string | undefined): string | null {
  if (url === HEALTH_PATH) return "ok";
  if (url !== BUSY_PATH) return null;
  const { tables, people } = busyNow();
  return `ok\ntables: ${tables}\npeople: ${people}\n`;
}
