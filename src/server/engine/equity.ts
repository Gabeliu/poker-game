import type { Card } from "@/lib/types";
import { createOrderedDeck } from "./deck";
import { cardCode, scoreCodes } from "@/server/ai/fastEval";

/** Boards sampled, shared between the players, when three or more cards
 * are still to come (an all-in before the flop): close enough for a whole
 * percentage, and quick enough to work out between two streets. */
const SAMPLE_EVALUATIONS = 3000;

const key = (c: Card) => c.rank + c.suit;

/**
 * Each player's share of the pot from here, 0–1, over every way the rest of
 * the board can still come: every board when two or fewer cards are to come,
 * a fixed sample otherwise (seeded, so the same spot always shows the same
 * numbers on every screen). A tie splits that board's share.
 *
 * Only ever given cards everyone can already see (hands turned face up, the
 * board, a first run's cards when running twice as `dead`), so it can't
 * tell anyone anything they couldn't work out for themselves.
 *
 * Hands are scored with the fast scorer (ai/fastEval.ts, which ranks and
 * ties every hand exactly as the engine's evaluator does): it runs between
 * streets on the server's one thread, up to a few thousand boards a time.
 */
export function runoutOdds(hands: { id: string; cards: Card[] }[], board: Card[], dead: Card[] = []): Record<string, number> {
  const known = new Set([...hands.flatMap((h) => h.cards), ...board, ...dead].map(key));
  const rest = createOrderedDeck().filter((c) => !known.has(key(c))).map(cardCode);
  const need = Math.max(0, 5 - board.length);
  const share = hands.map(() => 0);
  let boards = 0;

  // Each hand's seven cards: its two, the board so far, then the cards drawn.
  const cards = hands.map((h) => {
    const seven = new Array<number>(7).fill(0);
    h.cards.forEach((c, i) => (seven[i] = cardCode(c)));
    board.forEach((c, i) => (seven[2 + i] = cardCode(c)));
    return seven;
  });
  const scores = new Array<number>(hands.length).fill(0);
  const score = (extra: number[]) => {
    let best = -1;
    for (let h = 0; h < hands.length; h++) {
      const seven = cards[h];
      for (let i = 0; i < extra.length; i++) seven[2 + board.length + i] = extra[i];
      scores[h] = scoreCodes(seven, 2 + board.length + extra.length);
      if (scores[h] > best) best = scores[h];
    }
    let winners = 0;
    for (const s of scores) if (s === best) winners++;
    for (let h = 0; h < hands.length; h++) if (scores[h] === best) share[h] += 1 / winners;
    boards++;
  };

  if (need === 0) score([]);
  else if (need === 1) for (const c of rest) score([c]);
  else if (need === 2) {
    for (let i = 0; i < rest.length; i++) for (let j = i + 1; j < rest.length; j++) score([rest[i], rest[j]]);
  } else {
    // mulberry32, from a fixed seed.
    let seed = 0x2f6b1a37;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pool = rest.slice();
    const samples = Math.max(200, Math.round(SAMPLE_EVALUATIONS / hands.length));
    for (let n = 0; n < samples; n++) {
      // A partial shuffle: the first `need` cards of the pool are the draw.
      for (let k = 0; k < need; k++) {
        const j = k + Math.floor(random() * (pool.length - k));
        [pool[k], pool[j]] = [pool[j], pool[k]];
      }
      score(pool.slice(0, need));
    }
  }

  return Object.fromEntries(hands.map((h, i) => [h.id, boards ? share[i] / boards : 0]));
}
