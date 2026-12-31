import type { Card, Rank } from "./types";
import { evaluateBestHand, HAND_CATEGORY } from "@/server/engine/evaluator";
import { en } from "@/lib/i18n/en";

/** The hand-naming words of one language (Dict["hands"]). */
export type HandWords = typeof en.hands;

const VALUE: Record<Rank, number> = {
  "2": 2, "3": 3, "4": 4, "5": 5, "6": 6, "7": 7, "8": 8, "9": 9, "10": 10,
  J: 11, Q: 12, K: 13, A: 14,
};
/** Starting-hand shorthand: AKs, T9o. */
const SHORT: Record<number, string> = {
  2: "2", 3: "3", 4: "4", 5: "5", 6: "6", 7: "7", 8: "8", 9: "9", 10: "T", 11: "J", 12: "Q", 13: "K", 14: "A",
};

/** The kinds of hand, from the worst to the best. */
const RANKS = ["high", "pair", "twoPair", "trips", "straight", "flush", "fullHouse", "quads", "straightFlush", "royal"] as const;
export type HandRank = (typeof RANKS)[number];

/** Which kind of hand they have: before the flop, a pair or nothing yet. */
export function handRank(hole: Card[], board: Card[]): HandRank | null {
  if (hole.length < 2) return null;
  if (board.length < 3) return hole[0].rank === hole[1].rank ? "pair" : "high";
  const { category, tiebreakers } = evaluateBestHand([...hole, ...board]);
  return category === HAND_CATEGORY.STRAIGHT_FLUSH && tiebreakers[0] === 14 ? "royal" : RANKS[category];
}

/**
 * What the viewer is holding, the short way an online room labels it:
 * preflop "Pocket Kings" or "AKs"; after the flop the best five cards,
 * e.g. "Two Pair, Kings & Sevens", "Set of Nines" (a pocket pair that hit)
 * vs "Trip Nines", "Ace-High Flush". Null with fewer than two hole cards.
 *
 * `short` keeps it to about 16 characters for the label under the stack:
 * "Two Pair, K & 7", "Kings Full", "A-High Flush".
 */
export function describeMadeHand(
  hole: Card[],
  board: Card[],
  { short = false, words = en.hands }: { short?: boolean; words?: HandWords } = {}
): string | null {
  if (hole.length < 2) return null;
  const [a, b] = hole.map((c) => VALUE[c.rank]).sort((x, y) => y - x);
  if (board.length < 3) {
    if (a === b) return words.pocketPair(a);
    return words.startingHand(SHORT[a], SHORT[b], hole[0].suit === hole[1].suit);
  }
  const score = evaluateBestHand([...hole, ...board]);
  const [t0, t1] = score.tiebreakers;
  if (short) {
    switch (score.category) {
      case HAND_CATEGORY.STRAIGHT_FLUSH:
        return t0 === 14 ? words.royalFlush : words.straightFlushShort;
      case HAND_CATEGORY.FULL_HOUSE:
        return words.fullHouseShort(t0);
      case HAND_CATEGORY.FLUSH:
        return words.flushShort(t0);
      case HAND_CATEGORY.STRAIGHT:
        return words.straightShort(t0);
      case HAND_CATEGORY.TWO_PAIR:
        return words.twoPairShort(t0, t1);
    }
  }
  switch (score.category) {
    case HAND_CATEGORY.STRAIGHT_FLUSH:
      return t0 === 14 ? words.royalFlush : words.straightFlush(t0);
    case HAND_CATEGORY.FOUR_OF_A_KIND:
      return words.quads(t0);
    case HAND_CATEGORY.FULL_HOUSE:
      return words.fullHouse(t0, t1);
    case HAND_CATEGORY.FLUSH:
      return words.flush(t0);
    case HAND_CATEGORY.STRAIGHT:
      return words.straight(t0);
    case HAND_CATEGORY.THREE_OF_A_KIND:
      return a === b && a === t0 ? words.set(t0) : words.trips(t0);
    case HAND_CATEGORY.TWO_PAIR:
      return words.twoPair(t0, t1);
    case HAND_CATEGORY.PAIR:
      return words.pair(t0);
    default:
      return words.highCard(t0);
  }
}
