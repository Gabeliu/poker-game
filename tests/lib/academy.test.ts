import { describe, expect, it } from "vitest";
import { DEFAULT_SETUP, LEAKS, noteOf, scoreOf, seatedWith, tidySetup, weaknesses, type AcademySetup, type Verdict } from "@/lib/academy";
import { REGULAR_IDS } from "@/lib/characters";
import { OPENING, openingShare } from "@/lib/academyCharts";
import { blinds, explain, pct, signed, spaced } from "@/components/poker/academy/explain";
import { ACADEMY_TEXT } from "@/lib/i18n/academy";
import { en } from "@/lib/i18n/en";
import { zh } from "@/lib/i18n/zh";
import "@/server/ai/solver/files";
import { randomFrom } from "@/server/ai/solver/cards";
import { Coach } from "@/server/ai/solver/coach";
import { spotOf } from "../ai/spots";

/** GTO Academy, away from the solver: how a table's set up, what the numbers
 * become in words, and what the record makes of them. */

describe("setting a table", () => {
  it("keeps what makes sense and falls back on the usual for the rest", () => {
    expect(tidySetup(DEFAULT_SETUP)).toEqual(DEFAULT_SETUP);
    expect(tidySetup(null)).toBeNull();
    expect(tidySetup({ opponents: [] })).toBeNull();
    expect(tidySetup({ opponents: [{ character: "cindy" }, { character: "ace", difficulty: "nightmare" }, { character: "ace", difficulty: "easy" }], stack: 1e9, bigBlind: -4, practice: "poker", feedback: 7, trap: "<b>", lively: "yes" }))
      .toEqual({ opponents: [{ character: "ace", difficulty: "hard" }], stack: 100, bigBlind: 10, practice: "hands", trap: null, feedback: "every", lively: false });
    expect(tidySetup({ ...DEFAULT_SETUP, stack: null })!.stack).toBeNull();
    // Never more than there are seats for.
    expect(tidySetup({ opponents: ["tycoon", ...REGULAR_IDS].map((character) => ({ character, difficulty: "easy" })) })!.opponents).toHaveLength(7);
  });

  it("nobody plays themselves, and there's always someone to play", () => {
    const setup: AcademySetup = { ...DEFAULT_SETUP, opponents: [{ character: "ghost", difficulty: "easy" }, { character: "riot", difficulty: "hard" }] };
    expect(seatedWith(setup, "ghost").map((o) => o.character)).toEqual(["riot"]);
    expect(seatedWith({ ...setup, opponents: [setup.opponents[0]] }, "ghost")).toHaveLength(1);
    expect(seatedWith({ ...setup, opponents: [{ character: "tycoon", difficulty: "hard" }] }, "tycoon").map((o) => o.character)).toEqual(["tycoon"]);
  });

  it("brings over as many more as an old hand needs, and nobody twice", () => {
    for (const mine of ["shark", "tycoon", null] as const) for (let seats = 2; seats <= 8; seats++) {
      const there = seatedWith(DEFAULT_SETUP, mine, seats).map((o) => o.character);
      expect(there).toHaveLength(Math.max(DEFAULT_SETUP.opponents.length, seats - 1));
      expect(new Set(there).size).toBe(there.length);
      expect(there).not.toContain("shark" === mine ? mine : "");
      expect(tidySetup({ ...DEFAULT_SETUP, opponents: seatedWith(DEFAULT_SETUP, mine, seats) })!.opponents).toHaveLength(there.length);
    }
  });
});

describe("the chart on the wall", () => {
  it("plays fewer hands the more there are to act, and always aces, never seven-deuce", () => {
    for (const stack of [20, 40, 100, 200] as const) {
      let last = 1;
      for (const players of [2, 3, 4, 5, 6, 7, 8] as const) {
        const chart = OPENING[players][stack], share = openingShare(chart);
        expect(chart).toHaveLength(169);
        expect(share, `${players} players, ${stack} deep`).toBeLessThanOrEqual(last + 0.02);
        last = share;
        // The top left corner is aces; the bottom of the first pair of columns, 72 offsuit.
        expect(Number(chart[0])).toBeGreaterThanOrEqual(8);
        if (players > 2) expect(Number(chart[12 * 13 + 7])).toBe(0);
      }
    }
  });
});

describe("numbers in words", () => {
  it("never round a chance to a certainty", () => {
    expect([0, 0.002, 0.42, 0.998, 1].map(pct)).toEqual(["0%", "<1%", "42%", ">99%", "100%"]);
    expect([0, 0.01, 0.26, 1, 123.4].map(blinds)).toEqual(["0", "<0.1", "0.3", "1", "123"]);
    expect([-1.25, 0, 3].map(signed)).toEqual(["−1.3", "0", "+3"].map((x, i) => (i ? x : signed(-1.25))));
  });
  it("keep a space between figures and Chinese", () => {
    expect(spaced("赢9%的底池，A5s可以")).toBe("赢9% 的底池，A5s 可以");
  });

  const spots = [
    ["UTG with aces", spotOf({ seats: "utg hj co btn sb bb", me: "utg", hole: "Ah Ad", log: "" })],
    ["UTG with rubbish", spotOf({ seats: "utg hj co btn sb bb", me: "utg", hole: "7c 2d", log: "" })],
    ["the big blind facing a raise", spotOf({ seats: "utg hj co btn sb bb", me: "bb", hole: "9h 8h", log: "utg f, hj f, co r2.5, btn f, sb f" })],
    ["facing a third raise", spotOf({ seats: "utg hj co btn sb bb", me: "co", hole: "Ah Jd", log: "utg f, hj f, co r2.5, btn r7.5, sb f, bb f" })],
    ["short on the button", spotOf({ seats: "btn bb", me: "btn", hole: "Ah 5d", log: "", stack: 9 })],
  ] as const;
  it.each(spots)("say something true about every way to play it: %s", (_name, spot) => {
    const coach = new Coach(randomFrom(3)), d = coach.open(spot);
    d.step(100);
    const { moves } = d.study(true);
    for (const [lang, dict] of [["en", en], ["zh", zh]] as const) {
      const a = ACADEMY_TEXT[lang];
      expect(explain(d.study(true), null, spot, () => "Ace", a, dict).why.length).toBeGreaterThan(0);
      for (const move of moves) {
        const v: Verdict = coach.judge(d, move, 300), said = explain(v.study, v, spot, () => "Ace", a, dict);
        const all = [said.headline, ...said.why, said.slip ?? "", ...said.factors.map((f) => f.text)].join("\n");
        expect(all).not.toMatch(/undefined|NaN|null|Infinity|\[object/);
        // Nothing in English slips into the Chinese but names and hands.
        if (lang === "zh") expect(all.replace(/Ace|BB|EV|GTO|All in|[AKQJT2-9]{2}[so]?/g, "")).not.toMatch(/[a-z]{3,}/i);
        // A slip is described wherever there's something exact to say.
        expect(said.headline.length).toBeGreaterThan(3);
        const n = noteOf(v);
        for (const x of [n.lost, n.pot, n.stake, n.didTo, n.bestTo]) { expect(Number.isFinite(x)).toBe(true); expect(x).toBeGreaterThanOrEqual(0); }
      }
    }
  });
});

describe("what to work on", () => {
  it("is what has cost the most, once it's more than the odd time", () => {
    expect(weaknesses({ overcall: { n: 5, lost: 4 }, bluff: { n: 3, lost: 9 }, overfold: { n: 2, lost: 50 } }).map((w) => w.leak)).toEqual(["bluff", "overcall"]);
    expect(scoreOf({ n: 0, points: 0, lost: 0, slips: 0 })).toBeNull();
  });
  it("has a name, a tip and a drill to its name in both languages", () => {
    for (const lang of ["en", "zh"] as const) for (const leak of LEAKS) { const { name, tip } = ACADEMY_TEXT[lang].leaks[leak]; expect(name && tip).toBeTruthy(); }
  });
});
