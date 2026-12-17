/**
 * "Find the Ace": Ace's three-card trick on the title screen. A toy, played
 * locally: nothing here touches a table, chips or the server.
 *
 * Cards are 0 (the ace of spades), 1 and 2 (the two red decoys). `order`
 * lists which card sits in each slot, left to right. The shuffle is fair and
 * fully visible: every swap is animated, so a sharp eye can always follow it.
 */

export const ACE = 0;
export type CardFace = "as" | "kh" | "qh";
export const FACES: readonly CardFace[] = ["as", "kh", "qh"];
export const FACE_NAMES: Record<CardFace, string> = { as: "ace of spades", kh: "king of hearts", qh: "queen of hearts" };
export const SLOT_NAMES = ["Left", "Middle", "Right"] as const;

export type Swap = readonly [number, number];

export interface RoundPlan {
  swaps: Swap[];
  /** How long one swap takes on screen. */
  swapMs: number;
}

/** Each round you survive gets more swaps, and quicker ones. */
export function planRound(round: number, rnd: () => number = Math.random): RoundPlan {
  const count = Math.min(12, 4 + round);
  const swapMs = Math.max(190, 440 - round * 42);
  const pairs: Swap[] = [[0, 1], [1, 2], [0, 2]];
  const swaps: Swap[] = [];
  for (let i = 0; i < count; i++) {
    // Never the same pair twice running: that just undoes the last swap.
    const options = pairs.filter((p) => p !== swaps[i - 1]);
    swaps.push(options[Math.min(options.length - 1, Math.floor(rnd() * options.length))]);
  }
  return { swaps, swapMs };
}

/** The order after two slots trade cards. */
export function applySwap(order: readonly number[], [a, b]: Swap): number[] {
  const next = [...order];
  [next[a], next[b]] = [next[b], next[a]];
  return next;
}

/** A starting order with the ace somewhere random. */
export function dealOrder(rnd: () => number = Math.random): number[] {
  const order = [0, 1, 2];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

export const BEST_KEY = "felt:find-the-ace-best";

export function readBest(): number {
  try {
    const n = Number(window.localStorage.getItem(BEST_KEY));
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

export function saveBest(n: number): void {
  try {
    window.localStorage.setItem(BEST_KEY, String(n));
  } catch {
    // Private mode: the best streak just doesn't stick.
  }
}

/** What Ace says. Short enough for a speech bubble on a small phone. */
export const ACE_LINES = {
  poke: [
    "Pick a card. Any card.",
    "Careful. The feathers are rented.",
    "I never bluff. I perform.",
    "Chips here are free. Pride isn't.",
    "Looking for a seat? Create a table.",
    "The ace? Oh, it's always somewhere.",
    "Tap my card if you're feeling lucky.",
  ],
  warn: "One more poke and it's showtime.",
  storm: "Fine. Showtime!",
  invite: "Psst. Fancy a trick? Tap my card.",
  watch: "Keep your eye on the ace.",
  pick: "Well? Where's my ace?",
  win: [
    "Sharp eyes. Again?",
    "Lucky. Or good? Let's find out.",
    "Bravo. I'll go faster.",
    "You're wasted on the cheap seats.",
  ],
  best: "A new best! Don't let it go to your head.",
  lose: [
    "Is this your card? No? Of course not.",
    "So close. Well, not really.",
    "Watch the hands, not the beak.",
    "The ace sends its regards.",
  ],
} as const;

/** A random line, avoiding the one just said. */
export function pickLine(lines: readonly string[], last: string | null, rnd: () => number = Math.random): string {
  const options = lines.length > 1 ? lines.filter((l) => l !== last) : lines;
  return options[Math.min(options.length - 1, Math.floor(rnd() * options.length))];
}
