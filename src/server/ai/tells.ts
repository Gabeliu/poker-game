import { TELLS } from "@/lib/backRoom";
import type { CharacterId } from "@/lib/characters";
import type { PokerAction } from "@/lib/types";
import type { Holding } from "./decide";
import type { Personality } from "./personalities";

/**
 * The Regulars' tells, in the Back Room only (lib/backRoom.ts): a habit that
 * slips out just before they act. Mostly when it means something, now and
 * then when it doesn't, so it has to be read against how they've been
 * playing. It is the house showing the player something on purpose: an AI
 * player never sees anybody's, and ordinary tables have none.
 */

/** How often it slips out when it means it, and when it doesn't. Bluffs are
 * rarer than good hands, so more of them show. */
const TRUE_SLIP = 0.72;
const BLUFF_SLIP = 0.88;
const FALSE_SLIP = 0.07;
/** Holding something good, they may not bet it, and that shows too, less. */
const QUIET_SLIP = 0.45;

/** One against one, the liars lie more than at a full table: it's what
 * they're there for, and there'd be nothing to catch them at otherwise. */
export function backRoomSelf(character: CharacterId, p: Personality): Personality {
  if (TELLS[character] !== "bluffing") return p;
  return { ...p, bluff: Math.min(0.9, p.bluff + 0.35), aggression: Math.min(1, p.aggression + 0.08) };
}

const BETTING: ReadonlySet<PokerAction> = new Set(["bet", "raise", "all-in"]);

export function slips(character: CharacterId, action: PokerAction, holding: Holding, random: () => number): boolean {
  if (action === "fold") return false;
  const betting = BETTING.has(action);
  if (TELLS[character] === "bluffing") {
    // It's about a bet: there's nothing to give away in a check.
    if (!betting) return false;
    return random() < (holding === "weak" ? BLUFF_SLIP : FALSE_SLIP);
  }
  if (holding === "strong") return random() < (betting ? TRUE_SLIP : QUIET_SLIP);
  return random() < FALSE_SLIP;
}
