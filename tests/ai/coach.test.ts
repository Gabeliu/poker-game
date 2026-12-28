import { describe, expect, it } from "vitest";
import { LINES, gradeOf, leakOf, type CoachStudy, type Judged } from "@/lib/academy";
import { categoryOf, scoreCodes } from "@/server/ai/fastEval";
import "@/server/ai/solver/files";
import { advice, bookPage, walkBook } from "@/server/ai/solver/book";
import { CARD_A, CARD_B, COMBOS, KIND, KINDS, comboOf, kindName, randomFrom } from "@/server/ai/solver/cards";
import { Coach } from "@/server/ai/solver/coach";
import { drawOf, handClass, improvements, oddsOf } from "@/server/ai/solver/look";
import { everyHand } from "@/server/ai/solver/ranges";
import type { Spot } from "@/server/ai/solver/spot";
import { cards, settle, share, spotOf, study, worth } from "./spots";

/**
 * The Academy's coach, the parts that are there straight away. Whatever it
 * calls exact is counted again here the long way round, the strategies it
 * goes by before the flop have to look like poker, and the grades have to
 * follow their own rules. (What it solves on the spot: coachRiver, coachFlop, coachTwice.)
 */

const DECK = Array.from({ length: 52 }, (_, c) => c);
const beats = (mine: number[], theirs: number[], board: number[]) => { const x = scoreCodes([...mine, ...board]), y = scoreCodes([...theirs, ...board]); return x > y ? 1 : x === y ? 0.5 : 0; };
const range = (...hands: string[]) => { const w = new Float32Array(COMBOS); for (const h of hands) w[comboOf(...(cards(h) as [number, number]))] = 1; return w; };

describe("what it calls exact", () => {
  it("the more there are, the less one pair is worth", () => {
    const two = oddsOf(cards("Ah Ad"), cards("Ks 8d 4c"), [everyHand()], 40_000, randomFrom(8)), four = oddsOf(cards("Ah Ad"), cards("Ks 8d 4c"), [everyHand(), everyHand(), everyHand()], 40_000, randomFrom(8));
    expect(four.equity).toBeLessThan(two.equity - 0.1);
  });

  it("a hand against a range on the river and the turn: every card counted", () => {
    const hole = cards("Ah Kd"), theirs = range("Qs Qd", "Kc Qc", "9h 8h", "As Ks", "7c 7h");
    for (const text of ["Ks 7h 2c 9d 3s", "Ks 7h 2c 9d"]) {
      const board = cards(text), left = DECK.filter((c) => !hole.includes(c) && !board.includes(c));
      let sum = 0, all = 0;
      for (let c = 0; c < COMBOS; c++) {
        if (!theirs[c]) continue;
        const other = [CARD_A[c], CARD_B[c]];
        if (other.some((x) => !left.includes(x))) continue;
        for (const river of board.length === 5 ? [null] : left.filter((x) => !other.includes(x))) { sum += beats(hole, other, river === null ? board : [...board, river]); all++; }
      }
      const odds = oddsOf(hole, board, [theirs], 0, Math.random);
      expect(odds.exact).toBe(true);
      expect(odds.equity).toBeCloseTo(sum / all, 9);
      expect(odds.win + odds.tie / 2).toBeCloseTo(odds.equity, 9);
    }
  });

  it("and it says when it's dealt out instead, near enough to the count", () => {
    const hole = cards("Ah Kd"), board = cards("Ks 7h 2c"), theirs = range("Qs Qd", "7c 7d");
    let sum = 0, all = 0;
    for (const other of [cards("Qs Qd"), cards("7c 7d")]) {
      const left = DECK.filter((c) => ![...hole, ...board, ...other].includes(c));
      for (let i = 0; i < left.length; i++) for (let j = 0; j < i; j++) { sum += beats(hole, other, [...board, left[i], left[j]]); all++; }
    }
    const odds = oddsOf(hole, board, [theirs], 60_000, randomFrom(3));
    expect(odds.exact).toBe(false);
    expect(odds.error).toBeGreaterThan(0);
    expect(Math.abs(odds.equity - sum / all)).toBeLessThan(4 * odds.error);
  });

  it("the chances of a hand getting better", () => {
    // The textbook ones: nine cards make a flush, eight an open straight.
    const flush = improvements(cards("Ah 5h"), cards("Kh 9h 2c"))!, to = (w: typeof flush, cat: number) => w.ways.find((x) => x.to === cat)!;
    expect(to(flush, 5).next).toBeCloseTo(9 / 47, 9);
    expect(to(flush, 5).river).toBeCloseTo(1 - (38 * 37) / (47 * 46), 2);
    expect(drawOf(cards("Ah 5h"), cards("Kh 9h 2c"))).toEqual({ flush: true, straight: null, outs: 9 });
    expect(drawOf(cards("9c 8d"), cards("7h 6s 2c"))).toEqual({ flush: false, straight: "open", outs: 8 });
    expect(drawOf(cards("Jc 8d"), cards("7h 9s 2c"))).toEqual({ flush: false, straight: "gutshot", outs: 4 });
    const turn = improvements(cards("9c 8d"), cards("7h 6s 2c Kd"))!;
    expect(to(turn, 4).next).toBeCloseTo(8 / 46, 9);
    // And a count of every river, from scratch.
    const hole = cards("Qs Js"), board = cards("Ts 4s 4d"), left = DECK.filter((c) => !hole.includes(c) && !board.includes(c)), count = new Map<number, number>();
    let all = 0;
    for (let i = 0; i < left.length; i++) for (let j = 0; j < i; j++) {
      const b = [...board, left[i], left[j]], mine = categoryOf(scoreCodes([...hole, ...b])), shared = categoryOf(scoreCodes(b));
      if (mine > shared) count.set(mine, (count.get(mine) ?? 0) + 1);
      all++;
    }
    for (const w of improvements(hole, board)!.ways) expect(w.river).toBeCloseTo((count.get(w.to) ?? 0) / all, 9);
  });


  it("whose pair it is, and what the board gives everyone", () => {
    expect(handClass(cards("Ah 2d"), cards("Ks Kd 7c"))).toBe("air");
    expect(handClass(cards("Ah 7d"), cards("Ks Kd 7c"))).toBe("pair");
    expect(handClass(cards("Kh 7d"), cards("Ks 7s 2c"))).toBe("two");
    expect(handClass(cards("Ah Ad"), cards("Ks 7s 2c"))).toBe("top");
    expect(handClass(cards("9h 8h"), cards("7h 6h 2c"))).toBe("draw");
  });
});

describe("before the flop", () => {
  const six = "utg hj co btn sb bb";
  const kindOf = (name: string) => Array.from({ length: KINDS }, (_, k) => kindName(k)).indexOf(name);
  const page = (spot: Spot) => { const walk = walkBook(spot)!; return advice(bookPage(walk.book, walk.state)!); };

  it("opens the hands everyone opens and folds the ones nobody does", () => {
    for (const stack of [25, 40, 65, 100, 180]) {
      const { moves, chance, worth: ev } = page(spotOf({ seats: six, me: "utg", hole: "Ah Ad", log: "", stack }));
      const often = (name: string, kind: string) => moves.reduce((sum, m, i) => sum + (m.kind === kind ? chance[i][kindOf(name)] : 0), 0);
      for (const name of ["AA", "KK", "QQ", "JJ", "TT", "AKs", "AKo", "AQs"]) expect(often(name, "raise"), `${name} at ${stack}`).toBeGreaterThan(0.9);
      for (const name of ["72o", "83o", "J4o", "Q5o", "94s"]) expect(often(name, "fold"), `${name} at ${stack}`).toBeGreaterThan(0.9);
      expect(moves.reduce((sum, m, i) => sum + (m.kind === "call" ? chance[i].reduce((a, b) => a + b, 0) : 0), 0)).toBe(0);
      const raise = moves.findIndex((m) => m.kind === "raise");
      expect(ev[raise][kindOf("AA")]).toBeGreaterThan(ev[raise][kindOf("QQ")]);
      expect(ev[raise][kindOf("QQ")]).toBeGreaterThan(ev[raise][kindOf("88")]);
    }
  });

  it("opens more the nearer the button it sits", () => {
    const opened = (me: string, log: string) => { const { moves, chance } = page(spotOf({ seats: six, me, hole: "Ah Ad", log })); let sum = 0, all = 0; for (let c = 0; c < COMBOS; c++) { const k = KIND[c]; all++; moves.forEach((m, i) => { if (m.kind === "raise") sum += chance[i][k]; }); } return sum / all; };
    const utg = opened("utg", ""), hj = opened("hj", "utg f"), co = opened("co", "utg f, hj f"), btn = opened("btn", "utg f, hj f, co f");
    expect(utg).toBeGreaterThan(0.1);
    expect(utg).toBeLessThan(0.28);
    expect(hj).toBeGreaterThan(utg);
    expect(co).toBeGreaterThan(hj);
    expect(btn).toBeGreaterThan(co);
    expect(btn).toBeLessThan(0.7);
  });

  it("never recommends a limp, or calls one better than passable", () => {
    const coach = new Coach(randomFrom(2));
    for (const hole of ["Ah Ad", "Th Td", "9s 8s", "Ah 5h", "7c 2d"]) {
      const spot = spotOf({ seats: six, me: "utg", hole, log: "" }), d = settle(coach, spot), s = d.study(true), v = coach.judge(d, { kind: "call", to: 10, allIn: false }, 500);
      expect(s.moves[s.best].kind).not.toBe("call");
      expect(["acceptable", "mistake", "major"]).toContain(v.grade);
    }
  });

  it("aces go in, and nothing much calls a shove with rubbish", () => {
    const facing = (hole: string) => study(spotOf({ seats: six, me: "bb", hole, log: "utg f, hj f, co r2.5, btn f, sb a", stack: 40 }));
    const aces = facing("Ah Ad"), rubbish = facing("7c 2d");
    expect(share(aces, "fold")).toBeLessThan(0.01);
    expect(aces.moves[aces.best].kind).not.toBe("fold");
    expect(rubbish.moves[rubbish.best].kind).toBe("fold");
    expect(worth(rubbish, "call")).toBeLessThan(-30);
  });

  it("heads-up it plays most hands on the button, and puts it all in when short", () => {
    const deep = study(spotOf({ seats: "btn bb", me: "btn", hole: "Kh 7d", log: "", stack: 100 }));
    expect(deep.basis).toBe("book");
    expect(deep.moves[deep.best].kind).toBe("raise");
    expect(deep.usual!.raise + deep.usual!.call).toBeGreaterThan(0.6);
    const short = study(spotOf({ seats: "btn bb", me: "btn", hole: "Ah 9d", log: "", stack: 8 }));
    expect(short.moves[short.best].allIn).toBe(true);
  });

  it("follows a limped pot, a crowd and odd sizes without losing its way", () => {
    const coach = new Coach(randomFrom(6));
    for (const spot of [
      spotOf({ seats: six, me: "bb", hole: "Kh Jh", log: "utg c, hj f, co c, btn f, sb c" }),
      spotOf({ seats: six, me: "btn", hole: "9h 9c", log: "utg r2, hj c, co c" }),
      spotOf({ seats: six, me: "btn", hole: "Ah Qh", log: "utg r7, hj f, co f" }),
      spotOf({ seats: "utg ep mp hj co btn sb bb", me: "bb", hole: "8h 7h", log: "utg c, ep c, mp c, hj c, co c, btn c, sb c" }),
    ]) {
      const s = settle(coach, spot).study(true);
      expect(s.moves.reduce((sum, m) => sum + m.share, 0)).toBeCloseTo(1, 2);
      for (const m of s.moves) { expect(Number.isFinite(m.ev)).toBe(true); if (m.kind === "raise") { expect(m.to).toBeGreaterThanOrEqual(spot.minRaise!); expect(m.to).toBeLessThanOrEqual(spot.maxRaise!); } }
      expect(s.moves.some((m) => m.kind === (spot.toCall ? "call" : "check"))).toBe(true);
    }
  });
});

describe("the grades", () => {
  const at = (more: Partial<Judged>) => gradeOf({ loss: 0, margin: 0, share: 0, kindShare: 0, best: false, pot: 100, bigBlind: 10, ...more });
  it("go by what was given up, as a share of the pot", () => {
    expect(at({ best: true })).toBe("excellent");
    expect(at({ loss: 0.5, share: 0.4 })).toBe("excellent");
    expect(at({ loss: 1.4 })).toBe("good");
    expect(at({ loss: 2.9 })).toBe("acceptable");
    expect(at({ loss: 6 })).toBe("mistake");
    expect(at({ loss: 11 })).toBe("major");
  });
  it("never call it a mistake on less than the estimate can tell apart", () => {
    expect(at({ loss: 6, margin: 6 })).not.toBe("mistake");
    expect(at({ loss: 11, margin: 5 })).toBe("mistake");
    // Too close to call is good enough for a move that's made at all.
    expect(at({ loss: 2.5, margin: 3, share: 0.06 })).toBe("good");
    expect(at({ loss: 2.5, margin: 3, share: 0.01 })).toBe("acceptable");
  });
  it("don't make much of crumbs, and a lot of chips is a lot in any pot", () => {
    expect(at({ loss: 0.9, pot: 10 })).toBe("acceptable");
    expect(at({ loss: 25, pot: 500 })).toBe("major");
    expect(at({ loss: 25, pot: 5000 })).toBe("good");
  });
  it("a move that's part of the balanced answer is a good one", () => {
    expect(at({ loss: 2.5, share: LINES.mixed })).toBe("good");
    expect(at({ loss: 2.5, share: 0 })).toBe("acceptable");
    expect(at({ loss: 0, share: 0.9, limp: true })).toBe("acceptable");
  });
  it("get worse as more's given up, never better", () => {
    const order = ["excellent", "good", "acceptable", "mistake", "major"];
    for (const margin of [0, 2, 8]) for (const pot of [15, 100, 900]) for (const s of [0, 0.3]) {
      let last = 0;
      for (let loss = 0; loss < pot; loss += pot / 200) { const g = order.indexOf(at({ loss, margin, pot, share: s, kindShare: s })); expect(g).toBeGreaterThanOrEqual(last); last = g; }
    }
  });

  it("name the slip by what was done instead of what", () => {
    const s = (hand: CoachStudy["hand"], best: number) => ({ street: 3, hand, best, odds: { equity: 0.5 }, moves: [
      { kind: "fold", to: 0 }, { kind: "call", to: 0 }, { kind: "raise", to: 30, called: 0.3 }, { kind: "raise", to: 90, called: 0.6 },
    ] }) as unknown as CoachStudy;
    expect(leakOf(s("air", 0), 1)).toBe("overcall");
    expect(leakOf(s("pair", 1), 0)).toBe("overfold");
    expect(leakOf(s("air", 0), 2)).toBe("bluff");
    expect(leakOf(s("top", 1), 2)).toBe("overplay");
    expect(leakOf(s("two", 2), 3)).toBe("tooBig");
    expect(leakOf(s("two", 3), 2)).toBe("tooSmall");
    expect(leakOf(s("two", 3), 1)).toBe("missedValue");
    expect(leakOf(s("air", 2), 1)).toBe("missedBluff");
    expect(leakOf(s("air", 1), 1)).toBeNull();
  });

});
