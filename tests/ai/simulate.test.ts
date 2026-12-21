import { describe, expect, it } from "vitest";
import { estimateEquity } from "@/server/ai/simulate";
import { preflopPercentile } from "@/server/ai/preflop";
import { cardCode } from "@/server/ai/fastEval";
import type { Card } from "@/lib/types";

function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const codes = (s: string) =>
  s.split(" ").filter(Boolean).map((c) => cardCode({ rank: c.slice(0, -1), suit: { h: "hearts", d: "diamonds", c: "clubs", s: "spades" }[c.slice(-1)] } as Card));
const any = { minPercentile: 0, confidence: 0 };

describe("Monte Carlo equity", () => {
  it("knows aces from seven-deuce", () => {
    const aces = estimateEquity({ hole: codes("Ah As"), board: [], opponents: [any], iterations: 4000, random: seeded(1), budgetMs: 1000 });
    const trash = estimateEquity({ hole: codes("7h 2c"), board: [], opponents: [any], iterations: 4000, random: seeded(2), budgetMs: 1000 });
    expect(aces).toBeGreaterThan(0.8);
    expect(aces).toBeLessThan(0.9);
    expect(trash).toBeGreaterThan(0.28);
    expect(trash).toBeLessThan(0.4);
  });

  it("drops as more players stay in", () => {
    const one = estimateEquity({ hole: codes("Kh Qh"), board: [], opponents: [any], iterations: 3000, random: seeded(3), budgetMs: 1000 });
    const five = estimateEquity({ hole: codes("Kh Qh"), board: [], opponents: [any, any, any, any, any], iterations: 3000, random: seeded(4), budgetMs: 1000 });
    expect(five).toBeLessThan(one - 0.25);
  });

  it("is certain of the nuts on the river, and splits a board that plays", () => {
    const nuts = estimateEquity({ hole: codes("Ah Kh"), board: codes("Qh Jh 10h 2c 3d"), opponents: [any, any], iterations: 500, random: seeded(5) });
    expect(nuts).toBe(1);
    // Royal flush on the board: everyone splits.
    const chop = estimateEquity({ hole: codes("2c 3d"), board: codes("As Ks Qs Js 10s"), opponents: [any], iterations: 500, random: seeded(6) });
    expect(chop).toBeCloseTo(0.5, 5);
  });

  it("thinks less of a middling hand against someone who raised", () => {
    const hole = codes("Jc 9c");
    const vsAnyone = estimateEquity({ hole, board: [], opponents: [any], iterations: 4000, random: seeded(7), budgetMs: 1000 });
    const vsRaiser = estimateEquity({ hole, board: [], opponents: [{ minPercentile: 0.85, confidence: 0.95 }], iterations: 4000, random: seeded(7), budgetMs: 1000 });
    expect(vsRaiser).toBeLessThan(vsAnyone - 0.08);
  });

  it("works out a decision quickly", () => {
    const started = performance.now();
    estimateEquity({ hole: codes("Ah Kd"), board: codes("Qh 7c 2s"), opponents: [any, any, any, any, any, any, any], iterations: 1500, random: seeded(8), budgetMs: 1000 });
    expect(performance.now() - started).toBeLessThan(250);
  });
});

describe("preflop hand ranking", () => {
  it("ranks starting hands the way players do", () => {
    const pct = (s: string) => preflopPercentile(codes(s)[0], codes(s)[1]);
    expect(pct("Ah As")).toBeGreaterThan(0.99);
    expect(pct("Ah Kh")).toBeGreaterThan(0.95);
    expect(pct("Ah Kh")).toBeGreaterThan(pct("Ah Kc"));
    expect(pct("9h 8h")).toBeGreaterThan(pct("9h 4c"));
    expect(pct("7h 2c")).toBeLessThan(0.1);
    expect(pct("Qd Qc")).toBeGreaterThan(pct("Ac 10d"));
  });
});
