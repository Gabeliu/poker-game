import { PREMIUM_IDS, characterById, isPlayableCharacter, type CharacterId, type PremiumId } from "./characters";

/**
 * What a player has unlocked, as plain strings: today only premium
 * characters ("character:tycoon"), later anything else worth owning. The
 * server alone decides who has what (src/server/entitlements.ts) and checks
 * it on every pick; the client is only told its own, to draw the lock.
 */
export type Entitlement = `character:${PremiumId}`;

export const ENTITLEMENTS: readonly Entitlement[] = PREMIUM_IDS.map((id) => `character:${id}` as const);

/** Whether this character is a premium one the player hasn't unlocked. */
export function isLocked(id: CharacterId, unlocks: readonly Entitlement[] | null | undefined): boolean {
  const premium = characterById(id)?.premium;
  return premium !== undefined && !unlocks?.includes(`character:${premium.id}`);
}

/** Whether a player with these unlocks may play as `id`: finished, and
 * either one of the Regulars, who are everyone's, or unlocked. */
export function canPlay(id: unknown, unlocks: readonly Entitlement[] | null | undefined): id is CharacterId {
  return isPlayableCharacter(id) && !isLocked(id, unlocks);
}
