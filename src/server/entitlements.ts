import { ENTITLEMENTS, type Entitlement } from "@/lib/entitlements";
import type { VipKind } from "@/lib/vip";

/**
 * Who has unlocked what. Asked once as a player opens or joins a table; the
 * answer goes on their seat (Player.unlocks), and setPlayerCharacter in
 * roomService refuses any premium character that isn't in it. Nothing a
 * client sends counts: not the name typed in, not the character asked for.
 *
 * Each way of owning something is a source below. Selling a character later
 * means one more of them, looking up what this player has bought, and
 * whatever tells players apart added to `Who`. Nothing else has to change:
 * the tables, the picker and its lock all work from the list this returns.
 */
export interface Who {
  /** Whose name this is, once its passcode has been checked (provenVip):
   * on a live server, never on the strength of the name alone. */
  vip: VipKind | null;
}

type Source = (who: Who) => readonly Entitlement[] | Promise<readonly Entitlement[]>;

/** The house's gifts: Tycoon, the assistant and the Academy were made for
 * G-Money, and the Back Room is their own. */
const gifts: Source = ({ vip }) => (vip === "gmoney" ? ["character:tycoon", "feature:assistant", "feature:back-room", "feature:academy"] : []);

const SOURCES: readonly Source[] = [gifts];

/** Everything this player has unlocked. A source that fails unlocks nothing
 * and never keeps anyone from their table; one that asks a database should
 * give up after a few seconds, since the player is waiting. */
export async function unlocksFor(who: Who, sources: readonly Source[] = SOURCES): Promise<Entitlement[]> {
  const found = await Promise.all(
    sources.map(async (source) => {
      try {
        return await source(who);
      } catch (err) {
        console.warn("[entitlements] a source failed:", err instanceof Error ? err.message : err);
        return [];
      }
    })
  );
  const all = new Set(found.flat());
  return ENTITLEMENTS.filter((e) => all.has(e));
}
