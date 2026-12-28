import { describe, expect, it } from "vitest";
import { noteOf } from "@/lib/academy";
import "@/server/ai/solver/files";
import { randomFrom } from "@/server/ai/solver/cards";
import { Coach, placeIn } from "@/server/ai/solver/coach";
import type { Spot } from "@/server/ai/solver/spot";
import { settle, share, spotOf, study } from "./spots";

/**
 * What the Academy's coach works out on the spot, on the river.
 * Where there's a right answer it has to find it, and two goes at the same
 * decision have to come to the same thing. (Four files of much the same
 * length, coachRiver, coachFlop, coachTwice and coachTwiceRiver, so they run
 * side by side; the quick ones are in coach.)
 */

describe("on the river, one against one", () => {
  it("the price of a call", () => {
    const s = settle(new Coach(randomFrom(1)), spotOf({ seats: "btn bb", me: "bb", hole: "Kh 9h", board: "Ks 8d 4c 2s 3h", log: "btn r2.5, bb c | bb k, btn k | bb k, btn k | bb k, btn r5" }), "ready").study(true);
    // Five to win what was there (five) and their five.
    expect(s.need).toBeCloseTo(5 / 15, 9);
    expect(s.pot).toBe(100);
    expect(s.toCall).toBe(50);
  }, 30_000);

  const facing = (hole: string) => spotOf({ seats: "btn bb", me: "bb", hole, board: "Ks 8d 4c 2s 7h", log: "btn r2.5, bb c | bb k, btn r1.7 , bb c | bb k, btn r5, bb c | bb k, btn a", stack: 25 });

  it("a call that ends it is worth its share of the pot less its price, to the chip", () => {
    for (const hole of ["Kh Qd", "8h 9h", "Ah Qh"]) {
      const s = study(facing(hole)), { pot, toCall, odds } = s;
      expect(s.odds.exact).toBe(true);
      expect(s.moves.map((m) => m.kind)).toEqual(["fold", "call"]);
      expect(s.moves[0].ev).toBe(0);
      // (What the solve goes by is a sample of their hands; the odds, all.)
      expect(Math.abs(s.moves[1].ev - (odds.equity * (pot + toCall) - toCall))).toBeLessThan(0.05 * (pot + toCall));
    }
  }, 30_000);

  it("never folds the best hand there is, never calls with the worst, and says how sure it is", () => {
    const best = study(facing("8c 8h")), worst = study(facing("6d 3d"));
    expect(share(best, "call")).toBeGreaterThan(0.99);
    expect(best.moves[best.best].kind).toBe("call");
    expect(share(worst, "fold")).toBeGreaterThan(0.99);
    expect(worst.moves[worst.best].kind).toBe("fold");
    for (const s of [best, worst]) {
      expect(s.basis).toBe("checked");
      expect(s.accuracy!).toBeGreaterThanOrEqual(0);
      expect(s.accuracy!).toBeLessThan(0.01);
    }
  }, 30_000);
});

describe("known answers", () => {
  it("the record gets what the verdict said", () => {
    const coach = new Coach(randomFrom(9)), spot = spotOf({ seats: "btn bb", me: "bb", hole: "8h 8c", board: "Ks 8d 4c 2s 7h", log: "btn r2.5, bb c | bb k, btn k | bb k, btn k | bb k, btn r4" });
    const d = settle(coach, spot, "ready"), v = coach.judge(d, { kind: "fold", to: 0, allIn: false }, 2000), n = noteOf(v);
    expect(n).toMatchObject({ grade: "major", street: 3, place: "bb", hand: "two", situation: "versusBet", did: "fold", leak: "overfold", pot: 9 });
    expect(n.lost).toBeCloseTo(v.loss / 10, 9);
    expect(placeIn(v.study, { kind: "fold", to: 0, allIn: false })).toBe(v.chosen);
  }, 30_000);

  const verdict = (spot: Spot, move: { kind: "fold" | "check" | "call" | "raise"; to?: number; allIn?: boolean }) => {
    const coach = new Coach(randomFrom(21));
    return coach.judge(settle(coach, spot, "ready"), { to: 0, allIn: false, ...move }, 4000);
  };

  it("folding the nuts is a major mistake, called what it is", () => {
    const v = verdict(spotOf({ seats: "btn bb", me: "bb", hole: "Ah Kh", board: "Qh Jh Th 3c 2d", log: "btn r2.5, bb c | bb k, btn r2.5, bb c | bb k, btn r7, bb c | bb k, btn r20" }), { kind: "fold" });
    expect(v.grade).toBe("major");
    expect(v.leak).toBe("overfold");
    expect(v.loss).toBeGreaterThan(v.study.pot);
  }, 30_000);

  it("calling a big river bet with nothing at all is one too", () => {
    const v = verdict(spotOf({ seats: "btn bb", me: "bb", hole: "6d 3d", board: "Ks Qd 8c 9s Ac", log: "btn r2.5, bb c | bb k, btn r2.5, bb c | bb k, btn r7, bb c | bb k, btn r20" }), { kind: "call" });
    expect(v.grade).toBe("major");
    expect(v.leak).toBe("overcall");
  }, 30_000);

  it("a bet of a size nobody thought of is worked out as itself", () => {
    const spot = spotOf({ seats: "btn bb", me: "btn", hole: "As Ks", board: "Kd 8c 3h 5s 2c", log: "btn r2.5, bb c | bb k, btn r2.5, bb c | bb k, btn k | bb k" });
    const v = verdict(spot, { kind: "raise", to: 63 });
    expect(v.study.moves[v.chosen]).toMatchObject({ kind: "raise", to: 63 });
    expect(v.study.basis).toBe("checked");
    // More would have been better, but not by enough to call it a mistake.
    expect(v.study.moves[v.study.best].to).toBeGreaterThan(63);
    expect(["good", "acceptable"]).toContain(v.grade);
  }, 60_000);
});
