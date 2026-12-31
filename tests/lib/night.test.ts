import { describe, expect, it } from "vitest";
import { edition, headlineOf, newTally, type NightTally } from "@/lib/night";
import type { BuyInSummary, ClientRoomView } from "@/lib/types";

const people = (nets: Record<string, number>, night: Record<string, Partial<NightTally>> = {}) => ({
  players: Object.keys(nets).map((id) => ({ id, character: id === "Ana" ? "shark" : null })),
  buyIns: Object.entries(nets).map(([id, net]): BuyInSummary => ({ playerId: id, name: id, buys: [], total: 1_000, stack: 1_000 + net })),
  club: { night: Object.fromEntries(Object.entries(night).map(([id, t]) => [id, { ...newTally(), ...t }])) },
}) as unknown as Pick<ClientRoomView, "buyIns" | "players" | "club">;

describe("tonight's paper", () => {
  it("has no news until somebody's up", () => {
    expect(edition(people({}))).toBeNull();
    expect(edition(people({ Ana: 0, Ben: 0 }))).toBeNull();
    expect(edition({ players: [], club: undefined, buyIns: undefined })).toBeNull();
  });

  it("leads with whoever's up most, and says who paid", () => {
    expect(edition(people({ Ben: -900, Ana: 700, Cy: 200 }, { Ana: { hands: 12 }, Ben: { hands: 14 } }))).toMatchObject({
      star: { name: "Ana", character: "shark", net: 700 }, payer: "Ben", hands: 14,
    });
  });

  it("has a column for the most of each thing, three at most, and none for too little", () => {
    const paper = edition(people({ Ana: 700, Ben: -900, Cy: 200 }, {
      Ana: { hands: 20, best: 640, allIns: 1, throws: 2, folds: 5, won: 6 },
      Ben: { hands: 20, best: 90, allIns: 4, throws: 31, folds: 9, won: 1 },
      Cy: { hands: 4, best: 640, allIns: 1, throws: 3, folds: 3, won: 1 },
    }))!;
    expect(paper.columns.map((c) => [c.id, c.name, c.n])).toEqual([["pot", "Ana", 640], ["shove", "Ben", 4], ["arm", "Ben", 31]]);
    const quiet = edition(people({ Ana: 50, Ben: -50 }, { Ana: { hands: 9, best: 50, folds: 4 }, Ben: { hands: 6, folds: 4 } }))!;
    expect(quiet.columns.map((c) => [c.id, c.name, c.n, c.of])).toEqual([["pot", "Ana", 50, 9], ["rock", "Ben", 4, 6]]);
  });

  it("gives a level column to whoever hasn't had one", () => {
    const paper = edition(people({ Ana: 100, Ben: -100 }, { Ana: { hands: 9, best: 80, allIns: 2 }, Ben: { hands: 9, allIns: 2 } }))!;
    expect(paper.columns.map((c) => c.name)).toEqual(["Ana", "Ben"]);
  });

  it("prints the same headline for everyone all night", () => {
    expect(headlineOf("ABCDEF", "Ana", 4)).toBe(headlineOf("ABCDEF", "Ana", 4));
    const seen = new Set(Array.from({ length: 60 }, (_, i) => headlineOf(`R${i}`, "Ana", 4)));
    expect([...seen].sort()).toEqual([0, 1, 2, 3]);
  });
});
