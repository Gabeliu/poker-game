import { describe, expect, it, vi } from "vitest";
import type { ActionRequest, RoomState } from "@/lib/types";
import { REGULAR_IDS } from "@/lib/characters";
import { cardCode, scoreCodes } from "@/server/ai/fastEval";
import { decideAction } from "@/server/ai/decide";
import { observeTable, tableNotes } from "@/server/ai/observer";
import { PERSONALITIES, SKILL } from "@/server/ai/personalities";
import { BB, blueprintFor, chances } from "@/server/ai/solver/blueprint";
import "@/server/ai/solver/files";
import { Brain, legalMoves, type Limits } from "@/server/ai/solver/brain";
import { KINDS, comboOf, handSet, kindName, randomFrom, rankHands } from "@/server/ai/solver/cards";
import { Solver, anyHand, rangeFor } from "@/server/ai/solver/cfr";
import { spotFrom, type Spot } from "@/server/ai/solver/spot";
import { buildTree } from "@/server/ai/solver/tree";
import { playAdvice } from "@/server/ai/tycoon";
import { chooseRunIt, continueRunout, startHand, submitAction } from "@/server/engine/handEngine";
import { Deck, createOrderedDeck, shuffleDeck } from "@/server/engine/deck";
import { buildClientView } from "@/server/services/roomService";
import { makeTable, seeded, totalChips } from "./harness";

/**
 * The poker brain behind the Back Room's owner and G-Money's assistant. Where
 * the right answer is known, it has to find it; everywhere else it has to
 * play by the rules, with nothing but what its player can see.
 */

vi.mock("@/server/engine/seats", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/engine/seats")>();
  return {
    ...actual,
    getStartHandError: (players: Parameters<typeof actual.getStartHandError>[0]) =>
      actual.getStartHandError(players.map((p) => ({ ...p, bot: undefined }))),
  };
});

const card = (s: string) => "23456789TJQKA".indexOf(s[0]) * 4 + "cdhs".indexOf(s[1]);
const cards = (s: string) => s.split(" ").map(card);
const combo = (s: string) => comboOf(...(cards(s) as [number, number]));

describe("the solver", () => {
  it("ranks every hand on a board the way the table does", () => {
    for (const text of ["Ah Kh 7h 7d 2c", "9c 8c 7c 6c 2d", "Qs Qd Qh 4c 4d", "Th Jh Qh Kh Ah"]) {
      const board = cards(text), set = handSet(board), { order } = rankHands(set, board);
      let last = -1;
      for (const h of order) {
        const score = scoreCodes([...board, set.a[h], set.b[h]]);
        expect(score).toBeGreaterThanOrEqual(last);
        last = score;
      }
      expect(order.length).toBe(set.n);
    }
  });

  it("finds the textbook answer to a pot-sized bet: bluff one for every two real ones, call half the time", () => {
    // Quads or nothing, against aces that beat only the nothing.
    const board = cards("Qh Qd 7c 7s 2d");
    const weights = (...hands: string[]) => {
      const w = new Float32Array(1326);
      for (const h of hands) w[combo(h)] = 1;
      return w;
    };
    const set = handSet(board);
    const tree = buildTree({ street: 3, pot: 100, stack: 100, bets: [0, 0], first: 1, bigBlind: 10, sizes: { 3: { bet: [1], raise: [], most: 1, shoveUnder: 9 } } });
    const solver = new Solver({ tree, set, board, ranges: [rangeFor(set, weights("Qs Qc", "4c 3c")), rangeFor(set, weights("Ah Ad"))], random: randomFrom(1) });
    solver.run({ iterations: 3000 });
    const checked = tree.root.kids[tree.root.moves.findIndex((m) => m.kind === "check")];
    const bet = checked.moves.findIndex((m) => m.kind === "raise");
    const often = (hand: string, node = checked) => solver.frequencies(node, set.at[combo(hand)]);
    expect(often("Qs Qc")[bet]).toBeGreaterThan(0.97);
    expect(often("4c 3c")[bet]).toBeCloseTo(0.5, 1);
    const facing = checked.kids[bet];
    expect(often("Ah Ad", facing)[facing.moves.findIndex((m) => m.kind === "call")]).toBeCloseTo(0.5, 1);
  });

  it("leaves a perfect opponent next to nothing on a river, and less the longer it looks", () => {
    const board = cards("Ah Kd 7h 5s 2c"), set = handSet(board);
    const tree = buildTree({ street: 3, pot: 400, stack: 1200, bets: [0, 0], first: 1, bigBlind: 50, sizes: { 3: { bet: [0.5, 1], raise: [0.8], most: 2, shoveUnder: 2 } } });
    const solver = new Solver({ tree, set, board, ranges: [rangeFor(set, new Float32Array(1326).fill(1)), rangeFor(set, new Float32Array(1326).fill(1))], random: randomFrom(2) });
    solver.run({ iterations: 25 });
    const early = solver.exploitable()! / 400;
    solver.run({ iterations: 300 });
    const late = solver.exploitable()! / 400;
    expect(late).toBeLessThan(early);
    expect(late).toBeLessThan(0.004);
    expect(late).toBeGreaterThan(-0.001);
  });

  it("solves the same game the same way from the same start", () => {
    const run = () => {
      const board = cards("Ah Kd 7h 5s"), set = handSet(board);
      const tree = buildTree({ street: 2, pot: 400, stack: 900, bets: [0, 0], first: 1, bigBlind: 50, sizes: { 2: { bet: [0.75], raise: [], most: 1, shoveUnder: 2 }, 3: { bet: [0.75], raise: [], most: 1, shoveUnder: 2 } } });
      const solver = new Solver({ tree, set, board, ranges: [anyHand(set), anyHand(set)], random: randomFrom(3) });
      solver.run({ iterations: 6 });
      return solver.frequencies(tree.root, set.at[combo("As Qs")]);
    };
    expect(run()).toEqual(run());
  });
});

describe("the strategy it knows by heart", () => {
  const names = Array.from({ length: KINDS }, (_, k) => kindName(k));
  const chance = (depth: number, hand: string, facing: boolean, kind: string) => {
    const bp = blueprintFor(depth)!;
    const root = bp.tree.root;
    const opened = root.kids[root.moves.findIndex((m) => m.kind === "raise" && !m.allIn)];
    const node = facing ? opened : root;
    const all = chances(bp, node, names.indexOf(hand));
    return node.moves.reduce((sum, m, i) => sum + (m.kind === kind ? all[i] : 0), 0);
  };

  it("covers every stack from a few blinds to very deep", () => {
    expect(BB).toBe(100);
    for (const depth of [2, 4, 9, 25, 80, 160, 400]) expect(blueprintFor(depth), String(depth)).not.toBeNull();
  });

  it("plays its best hands and lets go of its worst", () => {
    for (const depth of [10, 20, 45, 110]) {
      for (const best of ["AA", "KK", "AKs"]) {
        expect(chance(depth, best, false, "fold"), `${best} at ${depth}`).toBeLessThan(0.02);
        expect(chance(depth, best, true, "fold"), `${best} at ${depth}`).toBeLessThan(0.02);
      }
      expect(chance(depth, "AA", false, "raise") + chance(depth, "AA", false, "call")).toBeGreaterThan(0.98);
      expect(chance(depth, "72o", true, "fold"), `72o at ${depth}`).toBeGreaterThan(0.6);
      expect(chance(depth, "AKs", true, "raise"), `AKs at ${depth}`).toBeGreaterThan(chance(depth, "J8o", true, "raise"));
    }
  });
});

/** Plays hands with the brain in one seat, straight through the engine. */
function session(o: { others: number; hands: number; seed: number; limits: Limits; buyIn?: number; blind?: number; wild?: boolean; each?: (spot: Spot, room: RoomState, id: string) => void }) {
  const { room, botIds } = makeTable({
    bots: REGULAR_IDS.slice(0, o.others + 1).map((character) => ({ character, difficulty: "hard" as const })),
    hostPlays: false, buyIn: o.buyIn ?? 5000, smallBlind: (o.blind ?? 50) / 2, bigBlind: o.blind ?? 50,
  });
  const random = seeded(o.seed), brain = new Brain(seeded(o.seed + 1)), me = botIds[0], all = totalChips(room);
  let version = 0, thought = 0;
  const see = () => observeTable({ ...buildClientView(room, null), stateVersion: ++version });
  see();
  for (let h = 0; h < o.hands; h++) {
    const deck = Deck.fromOrderedDraws(shuffleDeck(createOrderedDeck(), random));
    startHand(room, deck);
    see();
    for (let step = 0; room.hand.phase !== "hand-complete" && step < 300; step++) {
      const decision = room.hand.runItDecision;
      if (decision) chooseRunIt(room, decision.eligiblePlayerIds.find((x) => !decision.choices[x])!, "once");
      else if (room.hand.runout) continueRunout(room, deck);
      else {
        const actor = room.players.find((p) => p.id === room.hand.activePlayerId)!;
        const view = buildClientView(room, actor.id);
        let action: ActionRequest;
        if (actor.id === me) {
          const spot = spotFrom(view, tableNotes(room.id), me);
          expect(spot, "it follows every hand from the start").not.toBeNull();
          o.each?.(spot!, room, me);
          const advice = brain.think(spot!, o.limits);
          thought++;
          expect(advice.moves.length).toBeGreaterThan(0);
          expect(advice.moves.reduce((sum, m) => sum + m.share, 0)).toBeCloseTo(1, 5);
          for (const m of advice.moves) {
            expect(Number.isFinite(m.share) && m.share >= 0, JSON.stringify(m)).toBe(true);
            expect(m.ev === null || Number.isFinite(m.ev), JSON.stringify(m)).toBe(true);
            // Anything it might suggest is something the table would take.
            const copy = structuredClone(room);
            const res = submitAction(copy, new Deck(), me, playAdvice({ ...advice, moves: [m] }, spot!, random), { paced: true });
            expect(res.ok, `${JSON.stringify(m)}: ${res.error}`).toBe(true);
          }
          if (o.limits.explain) {
            expect(advice.equity).toBeGreaterThanOrEqual(0);
            expect(advice.equity).toBeLessThanOrEqual(1);
            expect(advice.versus.length).toBeGreaterThan(0);
            for (const v of advice.versus) expect(v.grid).toHaveLength(169);
          }
          action = playAdvice(advice, spot!, random);
        } else if (o.wild && random() < 0.5) {
          // Someone who bets strange amounts at strange times.
          action = { action: "all-in" };
          const p = actor, top = room.hand.currentBetAmount;
          const to = Math.round(top + room.hand.minRaise + random() * p.chips * 0.4);
          if (to < p.chips + p.currentBet && random() < 0.85) action = { action: top > 0 ? "raise" : "bet", amount: to };
          if (!submitAction(structuredClone(room), new Deck(), actor.id, action, { paced: true }).ok) action = { action: top > p.currentBet ? "call" : "check" };
        } else action = decideAction(view, actor.id, PERSONALITIES[actor.character as keyof typeof PERSONALITIES]!, SKILL.hard, tableNotes(room.id), random)!.action;
        const res = submitAction(room, deck, actor.id, action, { paced: true });
        expect(res.ok, `${JSON.stringify(action)}: ${res.error}`).toBe(true);
      }
      see();
    }
    expect(room.hand.phase).toBe("hand-complete");
    expect(totalChips(room)).toBe(all);
    // Everyone starts the next one with chips again.
    if (room.players.some((p) => p.seat !== null && p.bot && p.chips < room.settings.bigBlind)) for (const p of room.players) if (p.bot) p.chips = all / (o.others + 1);
  }
  return thought;
}

describe("the brain at the table", () => {
  const quick: Limits = { ms: 60_000, iterations: 3 };

  it("plays any hand one against one by the rules, whatever it's up against", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    let thought = 0;
    for (const [seed, buyIn] of [[1, 5000], [2, 700], [3, 200], [4, 15000]]) thought += session({ others: 1, hands: 14, seed, buyIn, limits: quick, wild: seed % 2 === 0 });
    expect(thought).toBeGreaterThan(60);
    // Never by falling back on a guess because something broke.
    expect(log.mock.calls).toEqual([]);
    log.mockRestore();
  }, 60_000);

  it("and at a fuller table, with everything worked out for someone reading it", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const thought = session({ others: 3, hands: 12, seed: 9, limits: { ...quick, explain: true }, wild: true }) + session({ others: 1, hands: 5, seed: 10, limits: { ...quick, explain: true } });
    expect(thought).toBeGreaterThan(15);
    expect(log.mock.calls).toEqual([]);
    log.mockRestore();
  }, 60_000);

  it("knows nothing anyone else holds, or what's coming: change them and nothing changes", () => {
    let looked = 0;
    const random = seeded(5);
    session({
      others: 1, hands: 8, seed: 21, limits: quick,
      each: (spot, room, me) => {
        const other = structuredClone(room);
        const known = new Set([...room.hand.communityCards, ...room.players.find((p) => p.id === me)!.holeCards].map(cardCode));
        const rest = shuffleDeck(createOrderedDeck(), random).filter((c) => !known.has(cardCode(c)));
        for (const p of other.players) if (p.id !== me && p.holeCards.length) p.holeCards = [rest.pop()!, rest.pop()!];
        const swapped = spotFrom(buildClientView(other, me), tableNotes(room.id), me)!;
        expect(swapped).toEqual(spot);
        const think = (s: Spot) => ({ ...new Brain(seeded(77)).think(s, quick), ms: 0 });
        expect(think(swapped)).toEqual(think(spot));
        // And there's no one else's card written down in it anywhere.
        expect(Object.keys(spot).sort()).toEqual(["bigBlind", "board", "hand", "hole", "log", "maxRaise", "me", "minRaise", "players", "pot", "reads", "table", "toCall"]);
        expect(spot.board).toEqual(room.hand.communityCards.map(cardCode));
        looked++;
      },
    });
    expect(looked).toBeGreaterThan(8);
  }, 60_000);

  it("still has an answer when a solve goes wrong", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = new Brain(seeded(3));
    let asked = 0;
    session({
      others: 1, hands: 6, seed: 31, limits: quick,
      each: (spot) => {
        if (!spot.board.length) return;
        (broken as unknown as { solveStreet: () => never }).solveStreet = () => { throw new Error("no"); };
        const advice = broken.think(spot, quick);
        expect(advice.method).toBe("estimated");
        expect(advice.moves.length).toBeGreaterThan(0);
        asked++;
      },
    });
    expect(asked).toBeGreaterThan(3);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  }, 60_000);
});

describe("turning an answer into a move", () => {
  const spot = { board: [], log: [], bigBlind: 50, pot: 150, toCall: 50, minRaise: 200, maxRaise: 1000 } as unknown as Spot;
  it("keeps to the sizes the table allows and folds nothing for free", () => {
    const moves = legalMoves(spot, [
      { kind: "fold", to: 0, allIn: false, share: 0.2, ev: 0 },
      { kind: "raise", to: 60, allIn: false, share: 0.3, ev: null },
      { kind: "raise", to: 950, allIn: false, share: 0.3, ev: null },
      { kind: "call", to: 0, allIn: false, share: 0.2, ev: null },
    ]);
    expect(moves.map((m) => [m.kind, m.to, m.allIn])).toEqual([["fold", 0, false], ["raise", 200, false], ["raise", 1000, true], ["call", 0, false]]);
    expect(legalMoves({ ...spot, toCall: 0 }, moves).some((m) => m.kind === "fold" || m.kind === "call")).toBe(false);
    expect(legalMoves({ ...spot, minRaise: null, maxRaise: null }, moves).some((m) => m.kind === "raise")).toBe(false);
  });
});
