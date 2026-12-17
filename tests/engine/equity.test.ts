import { describe, expect, it } from "vitest";
import type { Card } from "@/lib/types";
import { runoutOdds } from "@/server/engine/equity";

function cards(spec: string): Card[] {
  const suit: Record<string, Card["suit"]> = { c: "clubs", d: "diamonds", h: "hearts", s: "spades" };
  return spec.split(" ").map((s) => ({ rank: s.slice(0, -1) as Card["rank"], suit: suit[s.slice(-1)] }));
}

describe("the odds shown during a runout", () => {
  it("counts the outs exactly with one card to come", () => {
    // Nut-flush draw and two overcards against queens: 9 hearts, 3 aces and
    // 3 kings make 15 winners out of 44 cards.
    const odds = runoutOdds([{ id: "a", cards: cards("Ah Kh") }, { id: "b", cards: cards("Qc Qd") }], cards("2h 7h 9s Jc"));
    expect(odds.a).toBeCloseTo(15 / 44, 6);
    expect(odds.b).toBeCloseTo(29 / 44, 6);
  });

  it("knows when someone is drawing dead", () => {
    const odds = runoutOdds([{ id: "a", cards: cards("Ah Ad") }, { id: "b", cards: cards("Kc Ks") }], cards("Ac As 2d"));
    expect(odds).toEqual({ a: 1, b: 0 });
  });

  it("splits a board both players play", () => {
    expect(runoutOdds([{ id: "a", cards: cards("2c 3d") }, { id: "b", cards: cards("4c 5d") }], cards("As Ks Qs Js 10s"))).toEqual({ a: 0.5, b: 0.5 });
  });

  it("before the flop, lands close to the known numbers, and the same every time", () => {
    const hands = [{ id: "aces", cards: cards("As Ah") }, { id: "kings", cards: cards("Kd Kc") }];
    const odds = runoutOdds(hands, []);
    // Aces against kings is about 82%.
    expect(odds.aces).toBeGreaterThan(0.78);
    expect(odds.aces).toBeLessThan(0.86);
    expect(odds.aces + odds.kings).toBeCloseTo(1, 6);
    expect(runoutOdds(hands, [])).toEqual(odds);
  });

  it("leaves out cards already used, like a first run's board", () => {
    // Only a heart can save "a" on the river; with every heart already out
    // (dead), it's over.
    const hands = [{ id: "a", cards: cards("Ah Kh") }, { id: "b", cards: cards("Qc Qd") }];
    const board = cards("2h 7h 9s Jc");
    const dead = cards("3h 4h 5h 6h 8h 9h 10h Jh Qh As Ad Ac Ks Kd Kc");
    expect(runoutOdds(hands, board, dead)).toEqual({ a: 0, b: 1 });
  });
});
