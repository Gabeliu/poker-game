"use client";

import { createContext, useContext } from "react";
import type { AbilityMode } from "@/lib/presentationPrefs";
import type { AbilityVariant } from "@/lib/abilityDirector";

/**
 * Knobs the dev-only Motion Studio turns on the production presentation
 * layer. Nothing in the game provides this context, so at a real table
 * every value is undefined and the player's own settings apply.
 */
export interface StudioOverrides {
  /** Instead of the saved Character animations setting. */
  mode?: AbilityMode;
  /** Instead of the system's reduced-motion preference. */
  reducedMotion?: boolean;
  /** Always draw this size, skipping adaptive intensity. */
  variant?: AbilityVariant;
  /** Multiplies every performance's length. */
  timeScale?: number;
  /** False mutes character stingers (one of four compared frames plays). */
  audio?: boolean;
}

export const StudioContext = createContext<StudioOverrides>({});

export function useStudioOverrides(): StudioOverrides {
  return useContext(StudioContext);
}
