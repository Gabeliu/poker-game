import { describe, expect, it } from "vitest";
import "@/server/ai/solver/files";
import { randomFrom } from "@/server/ai/solver/cards";
import { Coach } from "@/server/ai/solver/coach";
import type { Spot } from "@/server/ai/solver/spot";
import { settle, spotOf, study } from "./spots";

/**
 * What the Academy's coach works out on the spot, asked twice on the river.
 * Where there's a right answer it has to find it, and two goes at the same
 * decision have to come to the same thing. (Four files of much the same
 * length, coachRiver, coachFlop, coachTwice and coachTwiceRiver, so they run
 * side by side; the quick ones are in coach.)
 */

describe("a decision, looked at twice", () => {
  const spots: [string, Spot][] = [
    ["river", spotOf({ seats: "btn bb", me: "btn", hole: "9h 9c", board: "Qs 7h 3c 9d Kc", log: "btn r2.5, bb c | bb k, btn r2.5, bb c | bb k, btn k | bb k" })],
  ];
  it.each(spots)("%s: the same worth, near enough, whatever the luck of the deal", (_street, spot) => {
    const [x, y] = [study(spot, 11), study(spot, 12)];
    expect(x.moves.map((m) => [m.kind, m.to])).toEqual(y.moves.map((m) => [m.kind, m.to]));
    x.moves.forEach((m, i) => {
      const off = Math.abs(m.ev - y.moves[i].ev), top = Math.max(...x.moves.map((z) => z.ev));
      // Moves worth making are pinned down; the hopeless ones only have to
      // be hopeless both times.
      if (top - m.ev < 0.15 * spot.pot) expect(off).toBeLessThan(0.05 * spot.pot + Math.max(m.margin, y.moves[i].margin));
      else expect(Math.max(...y.moves.map((z) => z.ev)) - y.moves[i].ev).toBeGreaterThan(0.05 * spot.pot);
    });
    // The move it would make in one is a fine one in the other.
    const coach = new Coach(randomFrom(13)), best = x.moves[x.best];
    const verdict = coach.judge(settle(coach, spot), best, 4000);
    expect(["excellent", "good"]).toContain(verdict.grade);
  }, 60_000);

  it("knows nothing but what its player could see, and says the same of the same", () => {
    const spot = spots[0][1];
    expect(JSON.stringify(spot)).not.toMatch(/holeCards|deck/i);
    const { ms: _a, ...x } = study(spot, 5), { ms: _b, ...y } = study(spot, 5);
    expect(x).toEqual(y);
  }, 30_000);
});
