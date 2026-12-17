import { describe, expect, it } from "vitest";
import { betPresets, type BetPresetInput } from "@/lib/betPresets";

const at = (list: ReturnType<typeof betPresets>) => Object.fromEntries(list.map((p) => [p.key, p.amount]));
const base: BetPresetInput = { phase: "preflop", bigBlind: 2, smallBlind: 1, pot: 3, currentBet: 2, myBet: 0, min: 4, max: 200, };

describe("raise-panel sizes", () => {
  it("first in preflop at 1/2: 2.5x, 3x, 4x the big blind, and a pot raise to 7", () => {
    const sizes = at(betPresets(base));
    // 2.5 x 2 = 5, rounded to the small blind (1)
    expect(sizes).toEqual({ "2.5x": 5, "3x": 6, "4x": 8, pot: 7, allin: 200 });
  });

  it("facing a raise to 6 preflop: min, 3x, and a pot-sized 3-bet to 21", () => {
    // pot: 1 + 2 + 6 = 9; call 6 first, so the pot is 15, raise by 15: to 21
    const sizes = at(betPresets({ ...base, pot: 9, currentBet: 6, min: 10 }));
    expect(sizes).toEqual({ min: 10, "3x": 18, pot: 21, allin: 200 });
  });

  it("the big blind with the option counts its own blind as already in", () => {
    // everyone limped (pot 6 at 1/2, three players): BB has 2 in, nothing to call
    const sizes = at(betPresets({ ...base, pot: 6, currentBet: 2, myBet: 2 }));
    expect(sizes.pot).toBe(8);
  });

  it("postflop, first to act into 20: a third, half, three quarters, pot", () => {
    const sizes = at(betPresets({ ...base, phase: "flop", pot: 20, currentBet: 0, min: 2 }));
    expect(sizes).toEqual({ third: 7, half: 10, "3q": 15, pot: 20, allin: 200 });
  });

  it("postflop, facing a bet of 10 into 20: a pot raise is to 50", () => {
    // pot now 30; call 10 makes 40; raise by 40: to 50 (= three bets plus the old pot)
    const sizes = at(betPresets({ ...base, phase: "turn", pot: 30, currentBet: 10, min: 20 }));
    expect(sizes).toEqual({ min: 20, half: 30, "3q": 40, pot: 50, allin: 200 });
  });

  it("keeps every size inside the legal range", () => {
    const sizes = betPresets({ ...base, phase: "river", pot: 1000, currentBet: 0, min: 2, max: 120 });
    for (const s of sizes) {
      expect(s.amount).toBeGreaterThanOrEqual(2);
      expect(s.amount).toBeLessThanOrEqual(120);
    }
    expect(at(sizes).pot).toBe(120);
  });
});
