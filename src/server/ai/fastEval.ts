import type { Card, Rank, Suit } from "@/lib/types";

/**
 * A quick hand scorer for the AI players' simulations only. The table never
 * uses it: who wins a pot is always decided by the hand engine's own
 * evaluator (engine/evaluator.ts). This one exists because the AI deals out
 * thousands of imaginary boards per decision, and the engine's evaluator —
 * written to describe hands, at about 40µs each — would hold up every other
 * table on the server while it did. Same ordering, no allocation, a single
 * number per hand (tests/ai/fastEval.test.ts checks it against the engine's).
 *
 * Cards are numbers 0–51: rank index (2 = 0 … A = 12) × 4 + suit index.
 */

const RANK_INDEX: Record<Rank, number> = {
  "2": 0, "3": 1, "4": 2, "5": 3, "6": 4, "7": 5, "8": 6, "9": 7, "10": 8, J: 9, Q: 10, K: 11, A: 12,
};
const SUIT_INDEX: Record<Suit, number> = { clubs: 0, diamonds: 1, hearts: 2, spades: 3 };

export function cardCode(card: Card): number {
  return RANK_INDEX[card.rank] * 4 + SUIT_INDEX[card.suit];
}

const RANKS = Object.keys(RANK_INDEX).sort((a, b) => RANK_INDEX[a as Rank] - RANK_INDEX[b as Rank]) as Rank[], SUITS = Object.keys(SUIT_INDEX) as Suit[];
export const cardOf = (code: number): Card => ({ rank: RANKS[code >> 2], suit: SUITS[code & 3] });

export const rankOfCode = (code: number): number => code >> 2;
export const suitOfCode = (code: number): number => code & 3;

// Scratch space, reused by every call (the server is single-threaded and
// nothing here awaits), so scoring a hand allocates nothing.
const rankCounts = new Uint8Array(13);
const suitCounts = new Uint8Array(4);
const suitMasks = new Uint16Array(4);

/** The highest straight in a 13-bit rank mask (its top card's index), or -1.
 * The wheel (A-2-3-4-5) counts with 5 high. */
function straightHigh(mask: number): number {
  for (let high = 12; high >= 4; high--) {
    const run = 0x1f << (high - 4);
    if ((mask & run) === run) return high;
  }
  return (mask & 0x100f) === 0x100f ? 3 : -1;
}

/** The top `count` ranks set in a mask, packed four bits each, highest first. */
function topRanks(mask: number, count: number, skipA = -1, skipB = -1): number {
  let packed = 0;
  let taken = 0;
  for (let r = 12; r >= 0 && taken < count; r--) {
    if (r === skipA || r === skipB || !(mask & (1 << r))) continue;
    packed = (packed << 4) | r;
    taken++;
  }
  // Fewer than `count` available (only with fewer than 5 cards): pad low.
  for (; taken < count; taken++) packed <<= 4;
  return packed;
}

/**
 * Scores the best five-card hand in `cards` (5–7 card codes; `length` of
 * them, so callers can pass a reused buffer). Higher is better and equal
 * means a tie: category in the top bits (0 high card … 8 straight flush),
 * then up to five tiebreak ranks.
 */
export function scoreCodes(cards: ArrayLike<number>, length = cards.length): number {
  rankCounts.fill(0);
  suitCounts.fill(0);
  suitMasks.fill(0);
  let rankMask = 0;
  for (let i = 0; i < length; i++) {
    const c = cards[i];
    const r = c >> 2;
    const s = c & 3;
    rankCounts[r]++;
    suitCounts[s]++;
    suitMasks[s] |= 1 << r;
    rankMask |= 1 << r;
  }

  let flushSuit = -1;
  for (let s = 0; s < 4; s++) if (suitCounts[s] >= 5) flushSuit = s;
  if (flushSuit >= 0) {
    const sf = straightHigh(suitMasks[flushSuit]);
    if (sf >= 0) return (8 << 20) | sf;
  }

  let quad = -1, trips = -1, trips2 = -1, pair = -1, pair2 = -1;
  for (let r = 12; r >= 0; r--) {
    const n = rankCounts[r];
    if (n === 4) quad = r;
    else if (n === 3) {
      if (trips < 0) trips = r;
      else if (trips2 < 0) trips2 = r;
    } else if (n === 2) {
      if (pair < 0) pair = r;
      else if (pair2 < 0) pair2 = r;
    }
  }

  if (quad >= 0) return (7 << 20) | (quad << 4) | topRanks(rankMask, 1, quad);
  if (trips >= 0 && (trips2 >= 0 || pair >= 0)) {
    return (6 << 20) | (trips << 4) | Math.max(trips2, pair);
  }
  if (flushSuit >= 0) return (5 << 20) | topRanks(suitMasks[flushSuit], 5);
  const straight = straightHigh(rankMask);
  if (straight >= 0) return (4 << 20) | straight;
  if (trips >= 0) return (3 << 20) | (trips << 8) | topRanks(rankMask, 2, trips);
  if (pair >= 0 && pair2 >= 0) return (2 << 20) | (pair << 8) | (pair2 << 4) | topRanks(rankMask, 1, pair, pair2);
  if (pair >= 0) return (1 << 20) | (pair << 12) | topRanks(rankMask, 3, pair);
  return topRanks(rankMask, 5);
}

/** The hand category (0 high card … 8 straight flush) of a score. */
export const categoryOf = (score: number): number => score >> 20;
