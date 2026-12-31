import { beatEveryone, type Progress } from "./backRoom";
import { EARNED_IDS, PREMIUM_IDS, characterById, isPlayableCharacter, type CharacterId, type EarnedId, type PremiumId } from "./characters";

/** Things to unlock that aren't a character: the strategy assistant
 * (server/services/assistant.ts), every game in the Back Room from the
 * start instead of one at a time, and the GTO Academy (server/academy). */
export const FEATURES = ["assistant", "back-room", "academy"] as const;
export type Feature = (typeof FEATURES)[number];

/**
 * What a player has unlocked, as plain strings: premium and earned
 * characters ("character:tycoon", "character:kraken") and features
 * ("feature:assistant"), later anything else worth owning. The server alone decides who has what
 * (src/server/entitlements.ts) and checks it on every use; the client is
 * only told its own, to draw the lock.
 */
export type Entitlement = `character:${PremiumId | EarnedId}` | `feature:${Feature}`;

export const ENTITLEMENTS: readonly Entitlement[] = [
  ...[...PREMIUM_IDS, ...EARNED_IDS].map((id) => `character:${id}` as const),
  ...FEATURES.map((id) => `feature:${id}` as const),
];

/** Whether a player with these unlocks has this feature. */
export function hasFeature(feature: Feature, unlocks: readonly Entitlement[] | null | undefined): boolean {
  return unlocks?.includes(`feature:${feature}`) ?? false;
}

/** What winning in the Back Room has earned: beat everyone there, and the
 * Kraken's yours. */
export const earnedBy = (progress: Progress): Entitlement[] => (beatEveryone(progress) ? ["character:kraken"] : []);

/** Whether this character has to be unlocked, and this player hasn't. */
export function isLocked(id: CharacterId, unlocks: readonly Entitlement[] | null | undefined): boolean {
  const c = characterById(id), key = c?.premium?.id ?? c?.earned;
  return key !== undefined && !unlocks?.includes(`character:${key}`);
}

/** Whether a player with these unlocks may play as `id`: finished, and
 * either one of the Regulars, who are everyone's, or unlocked. */
export function canPlay(id: unknown, unlocks: readonly Entitlement[] | null | undefined): id is CharacterId {
  return isPlayableCharacter(id) && !isLocked(id, unlocks);
}
