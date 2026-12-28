import { describe, expect, it } from "vitest";
import "@/server/ai/solver/files";
import { comboOf, randomFrom } from "@/server/ai/solver/cards";
import { Coach } from "@/server/ai/solver/coach";
import { CrowdSolver } from "@/server/ai/solver/crowd";
import { everyHand, without } from "@/server/ai/solver/ranges";
import type { Spot } from "@/server/ai/solver/spot";
import { cards, settle, share, spotOf, study, worth } from "./spots";

/**
 * What the Academy's coach works out on the spot, on the flop, and against several.
 * Where there's a right answer it has to find it, and two goes at the same
 * decision have to come to the same thing. (Four files of much the same
 * length, coachRiver, coachFlop, coachTwice and coachTwiceRiver, so they run
 * side by side; the quick ones are in coach.)
 */

describe("known answers on the flop", () => {
  const verdict = (spot: Spot, move: { kind: "fold" | "check" | "call" | "raise"; to?: number; allIn?: boolean }) => {
    const coach = new Coach(randomFrom(21));
    return coach.judge(settle(coach, spot, "ready"), { to: 0, allIn: false, ...move }, 4000);
  };

  it("a set wants the chips in: raising is right and folding is terrible", () => {
    const spot = spotOf({ seats: "btn bb", me: "bb", hole: "7d 7c", board: "Js 7h 6h", log: "btn r2.5, bb c | bb k, btn r3.5" });
    const s = study(spot);
    expect(worth(s, "raise")).toBeGreaterThan(worth(s, "fold") + spot.pot * 0.5);
    expect(share(s, "fold")).toBeLessThan(0.02);
    expect(verdict(spot, { kind: "fold" }).grade).toBe("major");
  }, 60_000);
});

describe("what's been seen of someone", () => {
  it("changes what works against them, and never the balanced answer", () => {
    // Someone who has never once bet or raised, bets the river.
    const coach = new Coach(randomFrom(31));
    const passive = (hand: number): Spot => spotOf({ seats: "btn bb", me: "btn", hole: "9h 9c", board: "Ks 8d 4c 2s 7h", hand, log: "btn r2.5, bb c | bb k, btn r2.5, bb f" });
    for (let hand = 1; hand <= 10; hand++) {
      const before = { ...passive(hand), board: cards("Ks 8d 4c"), log: passive(hand).log.slice(0, 3) };
      settle(coach, { ...before, pot: 50, toCall: 0 }, "ready");
      coach.finish({ ...passive(hand), board: cards("Ks 8d 4c") });
    }
    const spot = { ...spotOf({ seats: "btn bb", me: "btn", hole: "5h 6d", board: "Ks 8d 4c", hand: 20, log: "btn r2.5, bb c | bb k" }) };
    const s = settle(coach, spot).study(true), habit = s.rivals[0].habits.find((h) => h.what === "fold");
    expect(habit!.seen).toBe(1);
    expect(habit!.expected).toBeLessThan(0.7);
    expect(s.exploit).toMatchObject({ rival: "bb", what: "fold", more: true });
    const raises = s.moves.map((m, i) => ({ i, m })).filter((x) => x.m.kind === "raise");
    for (const { i, m } of raises) expect(s.exploit!.evs[i]).toBeGreaterThan(m.ev);
    // The balanced numbers are those of someone who'd never met them.
    const fresh = study(spot, 77);
    s.moves.forEach((m, i) => expect(Math.abs(m.ev - fresh.moves[i].ev)).toBeLessThan(0.08 * spot.pot + m.margin));
  }, 90_000);
});

describe("several players", () => {
  it("nobody could do much better against the rest on a river", () => {
    const board = cards("Ks 8d 4c 2s 7h"), players = Array.from({ length: 3 }, () => ({ range: without(everyHand(), board), stack: 400 }));
    const solver = new CrowdSolver({ board, players, pot: 100, bigBlind: 10, path: [], hero: { player: 0, combo: comboOf(...(cards("Kh Qd") as [number, number])) }, random: randomFrom(4) });
    solver.run({ iterations: 60 });
    const early = solver.exploitable()!;
    solver.run({ iterations: 500 });
    const late = solver.exploitable()!;
    expect(late).toBeLessThan(early);
    expect(late / 100).toBeLessThan(0.02);
  }, 60_000);

  it("the nuts are never folded, nothing doesn't call, and folding is nought", () => {
    const at = (hole: string) => spotOf({ seats: "co btn sb bb", me: "bb", hole, board: "Ks 8d 4c 2s 7h", log: "co r2.5, btn c, sb f, bb c | bb k, co k, btn k | bb k, co k, btn k | bb k, co r6, btn c" });
    const best = study(at("8h 8c")), worst = study(at("6d 3d"));
    expect(best.basis).toBe("crowd");
    expect(share(best, "fold")).toBeLessThan(0.01);
    expect(worst.moves[worst.best].kind).toBe("fold");
    expect(worst.moves[0].ev).toBe(0);
    expect(worth(worst, "call")).toBeLessThan(-0.15 * worst.pot);
    // It's a rougher answer, and the margin says so.
    for (const m of best.moves) expect(m.margin).toBeGreaterThanOrEqual(0.03 * best.pot);
  }, 60_000);
});
