import type { Card, Rank } from "./types";
import { evaluateBestHand, HAND_CATEGORY } from "@/server/engine/evaluator";

const VALUE: Record<Rank, number> = {
  "2": 2, "3": 3, "4": 4, "5": 5, "6": 6, "7": 7, "8": 8, "9": 9, "10": 10,
  J: 11, Q: 12, K: 13, A: 14,
};
const NAME: Record<number, string> = {
  2: "Deuce", 3: "Three", 4: "Four", 5: "Five", 6: "Six", 7: "Seven", 8: "Eight", 9: "Nine", 10: "Ten",
  11: "Jack", 12: "Queen", 13: "King", 14: "Ace",
};
/** Starting-hand shorthand: AKs, T9o. */
const SHORT: Record<number, string> = {
  2: "2", 3: "3", 4: "4", 5: "5", 6: "6", 7: "7", 8: "8", 9: "9", 10: "T", 11: "J", 12: "Q", 13: "K", 14: "A",
};
const names = (v: number) => (v === 6 ? "Sixes" : `${NAME[v]}s`);
/** Ranks as they're printed on the card, for the short form. */
const FACE: Record<number, string> = { ...SHORT, 10: "10" };

/**
 * What the viewer is holding, the short way an online room labels it:
 * preflop "Pocket Kings" or "AKs"; after the flop the best five cards,
 * e.g. "Two Pair, Kings & Sevens", "Set of Nines" (a pocket pair that hit)
 * vs "Trip Nines", "Ace-High Flush". Null with fewer than two hole cards.
 *
 * `short` keeps it to about 16 characters for the label under the stack:
 * "Two Pair, K & 7", "Kings Full", "A-High Flush".
 */
export function describeMadeHand(hole: Card[], board: Card[], { short = false }: { short?: boolean } = {}): string | null {
  if (hole.length < 2) return null;
  const [a, b] = hole.map((c) => VALUE[c.rank]).sort((x, y) => y - x);
  if (board.length < 3) {
    if (a === b) return `Pocket ${names(a)}`;
    return `${SHORT[a]}${SHORT[b]}${hole[0].suit === hole[1].suit ? "s" : "o"}`;
  }
  const score = evaluateBestHand([...hole, ...board]);
  const [t0, t1] = score.tiebreakers;
  if (short) {
    switch (score.category) {
      case HAND_CATEGORY.STRAIGHT_FLUSH:
        return t0 === 14 ? "Royal Flush" : "Straight Flush";
      case HAND_CATEGORY.FULL_HOUSE:
        return `${names(t0)} Full`;
      case HAND_CATEGORY.FLUSH:
        return `${FACE[t0]}-High Flush`;
      case HAND_CATEGORY.STRAIGHT:
        return `${FACE[t0]}-High Straight`;
      case HAND_CATEGORY.TWO_PAIR:
        return `Two Pair, ${FACE[t0]} & ${FACE[t1]}`;
    }
  }
  switch (score.category) {
    case HAND_CATEGORY.STRAIGHT_FLUSH:
      return t0 === 14 ? "Royal Flush" : `${NAME[t0]}-High Straight Flush`;
    case HAND_CATEGORY.FOUR_OF_A_KIND:
      return `Quad ${names(t0)}`;
    case HAND_CATEGORY.FULL_HOUSE:
      return `${names(t0)} Full of ${names(t1)}`;
    case HAND_CATEGORY.FLUSH:
      return `${NAME[t0]}-High Flush`;
    case HAND_CATEGORY.STRAIGHT:
      return `${NAME[t0]}-High Straight`;
    case HAND_CATEGORY.THREE_OF_A_KIND:
      return a === b && a === t0 ? `Set of ${names(t0)}` : `Trip ${names(t0)}`;
    case HAND_CATEGORY.TWO_PAIR:
      return `Two Pair, ${names(t0)} & ${names(t1)}`;
    case HAND_CATEGORY.PAIR:
      return `Pair of ${names(t0)}`;
    default:
      return `${NAME[t0]} High`;
  }
}
