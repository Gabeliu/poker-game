import type { ComponentType } from "react";
import type { PremiumId } from "@/lib/characters";
import { TYCOON_MS, TycoonEntrance } from "./TycoonEntrance";

export interface EntranceProps {
  /** Seeds whatever falls or scatters, so a re-render never reshuffles it. */
  seed: string;
  /** What's announced: "All hail G-Money!", or the player's own name. */
  line: string;
  /** Marks it as one of the two special names' (lib/vip.ts). */
  vip?: string;
  /** Cards are out: something small, clear of them. */
  busy?: boolean;
}

/** How each premium character comes into a room, and for how long (ms). Its
 * sound is STINGERS[id].entrance. A new one goes here and nowhere else: the
 * table and the character picker both play it from this list. */
export const PREMIUM_ENTRANCES: Record<PremiumId, { Entrance: ComponentType<EntranceProps>; ms: number }> = {
  tycoon: { Entrance: TycoonEntrance, ms: TYCOON_MS },
};
