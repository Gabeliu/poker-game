"use client";

import { useSyncExternalStore } from "react";
import { isPlayableCharacter, type CharacterId } from "./characters";

/** How much of each character's performance this player wants to see. Local
 * to this browser, and never sent to the server: it changes nothing anyone
 * else sees, and nothing about the game.
 *  - full: skills on raises, ultimates on all-ins, at full length
 *  - lite: the same moments, short and small
 *  - ultimates: all-ins only (full length)
 *  - off: no character performances (chips, cards and callouts still move) */
export type AbilityMode = "full" | "lite" | "ultimates" | "off";
export const ABILITY_MODES: { id: AbilityMode; label: string; hint: string }[] = [
  { id: "full", label: "Full", hint: "Skills on raises, ultimates on all-ins" },
  { id: "lite", label: "Lite", hint: "Short, compact versions" },
  { id: "ultimates", label: "Ultimates only", hint: "Only all-ins perform" },
  { id: "off", label: "Off", hint: "No character performances" },
];

export interface PresentationPrefs {
  /** The Regular this player has picked on this device (null: none yet). */
  character: CharacterId | null;
  abilityMode: AbilityMode;
  /** Clubs green and diamonds blue, so no two suits share a colour. */
  fourColourDeck: boolean;
  /** Name the viewer's own best hand beside their stack. */
  showMadeHand: boolean;
  /** Things thrown at players' pictures (the club): seen and heard. */
  showThrows: boolean;
}

const CHARACTER_KEY = "felt:character";
const MODE_KEY = "felt:ability-mode";
const DECK_KEY = "felt:four-colour-deck";
const MADE_HAND_KEY = "felt:show-made-hand";
const THROWS_KEY = "felt:show-throws";
const DEFAULTS: PresentationPrefs = { character: null, abilityMode: "full", fourColourDeck: false, showMadeHand: true, showThrows: true };

let current: PresentationPrefs | null = null;
const listeners = new Set<() => void>();

function read(): PresentationPrefs {
  if (typeof window === "undefined") return DEFAULTS;
  try {
    const character = window.localStorage.getItem(CHARACTER_KEY);
    const mode = window.localStorage.getItem(MODE_KEY);
    const deck = window.localStorage.getItem(DECK_KEY);
    const madeHand = window.localStorage.getItem(MADE_HAND_KEY);
    const throws = window.localStorage.getItem(THROWS_KEY);
    return {
      showThrows: throws !== "0",
      fourColourDeck: deck === "1",
      showMadeHand: madeHand !== "0",
      character: isPlayableCharacter(character) ? character : null,
      abilityMode: ABILITY_MODES.some((m) => m.id === mode) ? (mode as AbilityMode) : DEFAULTS.abilityMode,
    };
  } catch {
    return DEFAULTS;
  }
}

export function getPresentationPrefs(): PresentationPrefs {
  current ??= read();
  return current;
}

function write(next: PresentationPrefs): void {
  current = next;
  try {
    if (next.character) window.localStorage.setItem(CHARACTER_KEY, next.character);
    else window.localStorage.removeItem(CHARACTER_KEY);
    window.localStorage.setItem(MODE_KEY, next.abilityMode);
    window.localStorage.setItem(DECK_KEY, next.fourColourDeck ? "1" : "0");
    window.localStorage.setItem(MADE_HAND_KEY, next.showMadeHand ? "1" : "0");
    window.localStorage.setItem(THROWS_KEY, next.showThrows ? "1" : "0");
  } catch {
    // Storage blocked (private mode etc.): the choice lasts for this visit.
  }
  for (const fn of listeners) fn();
}

export function storeCharacter(character: CharacterId | null): void {
  write({ ...getPresentationPrefs(), character });
}

export function storeAbilityMode(abilityMode: AbilityMode): void {
  write({ ...getPresentationPrefs(), abilityMode });
}

export function storeFourColourDeck(fourColourDeck: boolean): void {
  write({ ...getPresentationPrefs(), fourColourDeck });
}

export function storeShowMadeHand(showMadeHand: boolean): void {
  write({ ...getPresentationPrefs(), showMadeHand });
}

export function storeShowThrows(showThrows: boolean): void {
  write({ ...getPresentationPrefs(), showThrows });
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  // Another tab changing it.
  const onStorage = (e: StorageEvent) => {
    if (e.key === CHARACTER_KEY || e.key === MODE_KEY || e.key === DECK_KEY || e.key === MADE_HAND_KEY || e.key === THROWS_KEY) {
      current = read();
      fn();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", onStorage);
  };
}

/** Server render and first client render agree on the defaults; the stored
 * values arrive right after hydration. */
export function usePresentationPrefs(): PresentationPrefs {
  return useSyncExternalStore(subscribe, getPresentationPrefs, () => DEFAULTS);
}

const REDUCED = "(prefers-reduced-motion: reduce)";
function subscribeReduced(fn: () => void): () => void {
  const query = window.matchMedia(REDUCED);
  query.addEventListener("change", fn);
  return () => query.removeEventListener("change", fn);
}

/** The operating system's "reduce motion" setting. Character performances
 * are switched off under it whatever the saved mode says (the saved mode is
 * left alone, so turning the setting off brings it back). */
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReduced,
    () => window.matchMedia(REDUCED).matches,
    () => false
  );
}
