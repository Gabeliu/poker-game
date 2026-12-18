import { describe, expect, it } from "vitest";
import { ACE, applySwap, dealOrder, pickLine, planRound } from "@/lib/findTheAce";
import { en } from "@/lib/i18n/en";

const ACE_LINES = en.ace.lines;

/** A repeatable stand-in for Math.random. */
function seeded(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

describe("Find the Ace", () => {
  it("gets harder each round: more swaps, each one quicker, within limits", () => {
    const plans = Array.from({ length: 14 }, (_, round) => planRound(round, seeded(round + 1)));
    expect(plans[0].swaps).toHaveLength(4);
    expect(plans[0].swapMs).toBe(440);
    for (let i = 1; i < plans.length; i++) {
      expect(plans[i].swaps.length).toBeGreaterThanOrEqual(plans[i - 1].swaps.length);
      expect(plans[i].swapMs).toBeLessThanOrEqual(plans[i - 1].swapMs);
    }
    expect(plans.at(-1)!.swaps).toHaveLength(12);
    expect(plans.at(-1)!.swapMs).toBe(190);
  });

  it("never repeats a swap straight away, so no move undoes the last one", () => {
    for (let seed = 1; seed < 40; seed++) {
      const { swaps } = planRound(8, seeded(seed));
      for (let i = 1; i < swaps.length; i++) expect(swaps[i]).not.toEqual(swaps[i - 1]);
      for (const [a, b] of swaps) {
        expect(a).not.toBe(b);
        expect([0, 1, 2]).toContain(a);
        expect([0, 1, 2]).toContain(b);
      }
    }
  });

  it("follows the ace through every swap", () => {
    const order = [1, ACE, 2];
    const after = [[0, 1], [1, 2], [0, 2]].reduce<number[]>((o, s) => applySwap(o, s as [number, number]), order);
    // ace: slot 1 -> 0 -> 0 -> 2
    expect(after.indexOf(ACE)).toBe(2);
    expect([...after].sort()).toEqual([0, 1, 2]);
    expect(order).toEqual([1, ACE, 2]); // the input isn't changed
  });

  it("deals all three cards, the ace anywhere", () => {
    const seen = new Set<number>();
    const rnd = seeded(42);
    for (let deal = 0; deal < 60; deal++) {
      const order = dealOrder(rnd);
      expect([...order].sort()).toEqual([0, 1, 2]);
      seen.add(order.indexOf(ACE));
    }
    expect(seen).toEqual(new Set([0, 1, 2]));
  });

  it("doesn't say the same line twice in a row", () => {
    let last: string | null = null;
    for (let i = 0; i < 50; i++) {
      const line = pickLine(ACE_LINES.poke, last);
      expect(line).not.toBe(last);
      last = line;
    }
  });
});
