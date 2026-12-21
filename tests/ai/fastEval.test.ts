import { describe, expect, it } from "vitest";
import { cardCode, categoryOf, scoreCodes } from "@/server/ai/fastEval";
import { compareHandScores, evaluateBestHand } from "@/server/engine/evaluator";
import { createOrderedDeck, shuffleDeck } from "@/server/engine/deck";
import type { Card } from "@/lib/types";

/** The AI's quick scorer must order hands exactly as the hand engine does
 * (the engine still decides every real pot; this only feeds simulations). */

function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const sign = (n: number) => (n > 0 ? 1 : n < 0 ? -1 : 0);
const parse = (s: string): Card[] =>
  s.split(" ").map((c) => ({ rank: c.slice(0, -1), suit: { h: "hearts", d: "diamonds", c: "clubs", s: "spades" }[c.slice(-1)] }) as Card);

describe("the AI's hand scorer", () => {
  it("puts every hand in the same category as the engine", () => {
    const random = seeded(11);
    const deck = createOrderedDeck();
    for (let i = 0; i < 4000; i++) {
      const seven = shuffleDeck(deck, random).slice(0, 7);
      expect(categoryOf(scoreCodes(seven.map(cardCode)))).toBe(evaluateBestHand(seven).category);
    }
  });

  it("orders any two hands on a shared board exactly like the engine", () => {
    const random = seeded(29);
    const deck = createOrderedDeck();
    for (let i = 0; i < 6000; i++) {
      const cards = shuffleDeck(deck, random).slice(0, 9);
      const board = cards.slice(4);
      const a = [cards[0], cards[1], ...board];
      const b = [cards[2], cards[3], ...board];
      const engine = sign(compareHandScores(evaluateBestHand(a), evaluateBestHand(b)));
      const fast = sign(scoreCodes(a.map(cardCode)) - scoreCodes(b.map(cardCode)));
      expect(fast, `${JSON.stringify(a)} vs ${JSON.stringify(b)}`).toBe(engine);
    }
  });

  it("gets the awkward hands right", () => {
    const score = (s: string) => scoreCodes(parse(s).map(cardCode));
    // The wheel is a five-high straight, below a six-high one.
    expect(score("Ah 2d 3c 4s 5h 9c Kd")).toBeLessThan(score("2h 3d 4c 5s 6h 9c Kd"));
    expect(categoryOf(score("Ah 2d 3c 4s 5h 9c Kd"))).toBe(4);
    // Steel wheel: a straight flush.
    expect(categoryOf(score("Ah 2h 3h 4h 5h 9c Kd"))).toBe(8);
    // Two sets make a full house, the higher set on top.
    expect(score("9h 9d 9c 4s 4h 4c Kd")).toBeGreaterThan(score("8h 8d 8c Ks Kh 2c 3d"));
    // Three pairs: the best two count, and the third can be the kicker.
    expect(score("Ah Ad Kc Ks 7h 7c 2d")).toBe(score("Ah Ad Kc Ks 7h 6c 2d"));
    // A flush beats a straight on the same cards.
    expect(categoryOf(score("2h 5h 7h 9h Jh 10c 8d"))).toBe(5);
  });
});
