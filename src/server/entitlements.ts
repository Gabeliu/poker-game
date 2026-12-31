import { cleanProgress } from "@/lib/backRoom";
import { ENTITLEMENTS, earnedBy, type Entitlement } from "@/lib/entitlements";
import type { VipKind } from "@/lib/vip";

/**
 * Who has unlocked what. Asked once as a player opens or joins a table; the
 * answer goes on their seat (Player.unlocks), and setPlayerCharacter in
 * roomService refuses any locked character that isn't in it. Nothing a
 * client asks for counts: not the name typed in, not the character picked.
 * The one thing taken on trust is `wins`, since Back Room wins are only
 * kept on the player's own device (there are no accounts); all it can open
 * is a look.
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
  /** What their device says it has won in the Back Room. */
  wins?: unknown;
}

type Source = (who: Who) => readonly Entitlement[] | Promise<readonly Entitlement[]>;

/** The house's gifts: Tycoon, the assistant and the Academy were made for
 * G-Money, and the Back Room is their own, with whoever lives under it. */
const gifts: Source = ({ vip }) => (vip === "gmoney" ? ["character:tycoon", "character:kraken", "feature:assistant", "feature:back-room", "feature:academy"] : []);

/** Won: the Kraken, for beating everyone in the Back Room. */
const won: Source = ({ wins }) => earnedBy(cleanProgress(wins));

const SOURCES: readonly Source[] = [gifts, won];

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
