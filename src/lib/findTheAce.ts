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

/** A random line, avoiding the one just said. */
export function pickLine(lines: readonly string[], last: string | null, rnd: () => number = Math.random): string {
  const options = lines.length > 1 ? lines.filter((l) => l !== last) : lines;
  return options[Math.min(options.length - 1, Math.floor(rnd() * options.length))];
}
