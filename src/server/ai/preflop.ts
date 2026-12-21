import { rankOfCode, suitOfCode } from "./fastEval";

/**
 * How good two hole cards are before the flop, as a percentile of all 1,326
 * starting hands: 1 for aces, near 0 for 7-2 offsuit. Built on Bill Chen's
 * well-known scoring formula, which is quick, needs no table of numbers to
 * ship, and orders hands the way players think of them. The AI players use
 * it to choose which hands to play (each Regular plays a different share of
 * them) and to imagine what an opponent who raised might be holding.
 */

/** Chen's points for a card, by rank index (2 = 0 … A = 12). */
const CHEN_HIGH = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 6, 7, 8, 10];

export function chenScore(a: number, b: number): number {
  const ra = rankOfCode(a);
  const rb = rankOfCode(b);
  const high = Math.max(ra, rb);
  const low = Math.min(ra, rb);
  if (ra === rb) return Math.max(5, CHEN_HIGH[high] * 2);
  let score = CHEN_HIGH[high];
  if (suitOfCode(a) === suitOfCode(b)) score += 2;
  const gap = high - low - 1;
  score -= gap === 0 ? 0 : gap === 1 ? 1 : gap === 2 ? 2 : gap === 3 ? 4 : 5;
  // Connected or one-gapped, both below a queen: straights to come.
  if (gap <= 1 && high < 10) score += 1;
  return Math.ceil(score);
}

/** Percentile by Chen score: the share of starting hands it's at least as
 * good as, ties counted halfway. Worked out once, at load. */
const PERCENTILE_BY_SCORE = (() => {
  const counts = new Map<number, number>();
  for (let a = 0; a < 52; a++) {
    for (let b = a + 1; b < 52; b++) {
      const s = chenScore(a, b);
      counts.set(s, (counts.get(s) ?? 0) + 1);
    }
  }
  const total = 1326;
  const scores = [...counts.keys()].sort((x, y) => x - y);
  const table = new Map<number, number>();
  let below = 0;
  for (const s of scores) {
    const n = counts.get(s)!;
    table.set(s, (below + n / 2) / total);
    below += n;
  }
  return table;
})();

export function preflopPercentile(a: number, b: number): number {
  return PERCENTILE_BY_SCORE.get(chenScore(a, b)) ?? 0;
}
