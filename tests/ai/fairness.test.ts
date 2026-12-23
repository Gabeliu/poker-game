import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { ActionRequest, ClientRoomView, RoomState } from "@/lib/types";
import { REGULAR_IDS, type CharacterId } from "@/lib/characters";
import { buildClientView } from "@/server/services/roomService";
import { observeTable, tableNotes } from "@/server/ai/observer";
import { getLegalActions, type LegalActionInfo } from "@/server/engine/betting";
import { continueRunout, chooseRunIt, startHand, submitAction } from "@/server/engine/handEngine";
import { Deck, createOrderedDeck, shuffleDeck } from "@/server/engine/deck";
import { makeTable, playHand, seeded, totalChips } from "./harness";

/**
 * AI players get nothing a person in their seat wouldn't: not the cards, not
 * the deck, no better odds from the Regular they play, no move the rules
 * wouldn't take from anyone.
 */

vi.mock("@/server/engine/seats", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/engine/seats")>();
  return {
    ...actual,
    getStartHandError: (players: Parameters<typeof actual.getStartHandError>[0]) =>
      actual.getStartHandError(players.map((p) => ({ ...p, bot: undefined }))),
  };
});

const seven = REGULAR_IDS.slice(0, 7);
/** The smallest raise allowed, or all of a stack too short for it. */
const smallestRaise = (info: LegalActionInfo) => Math.min(info.minRaiseToAmount!, info.maxRaiseToAmount!);

describe("AI players know what a person in their seat would", () => {
  it("the code that thinks for them can't reach the table's secrets", () => {
    // It works from the view it's handed. The room, its deck and the store
    // that holds them stay out of reach.
    const solver = readdirSync("src/server/ai/solver").filter((f) => f.endsWith(".ts")).map((f) => `solver/${f.slice(0, -3)}`);
    expect(solver.length).toBeGreaterThan(8);
    for (const file of ["decide", "observer", "simulate", "preflop", "personalities", "fastEval", "tycoon", ...solver]) {
      const source = readFileSync(`src/server/ai/${file}.ts`, "utf8");
      expect(source, file).not.toMatch(/roomStore|engine\/deck|handEngine|\bRoomState\b|\bDeck\b/);
    }
  });

  it("the view one decides from has no one else's cards, no cards to come, and nothing of the deck", () => {
    const random = seeded(77);
    const { room } = makeTable({ bots: seven.map((character) => ({ character, difficulty: "hard" as const })) });
    let looked = 0;
    for (let h = 0; h < 12; h++) {
      playHand(room, random, undefined, (botId, view) => {
        // (Their own past hands aside: the same two cards can come up again
        // in a deck that's been shuffled since.)
        const text = JSON.stringify({ ...view, you: { ...view.you, handHistory: [] } });
        for (const p of room.players) {
          if (p.id === botId || p.holeCardsRevealed || !p.holeCards.length) continue;
          expect(view.players.find((x) => x.id === p.id)!.holeCards).toEqual([]);
          // Not tucked away somewhere else in it either (chat, results):
          // two particular cards side by side.
          expect(text.includes(JSON.stringify(p.holeCards))).toBe(false);
          looked++;
        }
        expect(Object.keys(view)).not.toContain("deck");
        expect(text).not.toMatch(/"deck"|"drawn"/);
      });
      if (room.players.filter((p) => p.chips > 0).length < 2) break;
    }
    expect(looked).toBeGreaterThan(100);
  });

  it("what they note about others is the same whatever cards were folded unseen", () => {
    // The same hands, action for action; only the cards nobody was shown differ.
    const run = (salt: number) => {
      const { room } = makeTable({ bots: seven.map((character) => ({ character, difficulty: "medium" as const })) });
      const names = new Map(room.players.map((p) => [p.id, p.displayName]));
      const random = seeded(4242);
      for (let h = 0; h < 25; h++) {
        startHand(room, Deck.fromOrderedDraws(shuffleDeck(createOrderedDeck(), seeded(salt * 1000 + h))));
        observeTable({ ...buildClientView(room, null), stateVersion: h * 1000 });
        // Everyone folds to one raiser sooner or later: never a showdown.
        for (let step = 1; room.hand.phase !== "hand-complete" && step < 60; step++) {
          const actor = room.players.find((p) => p.id === room.hand.activePlayerId)!;
          const info = getLegalActions(actor, room.hand, room.settings.bigBlind);
          const raises = step === 1 + Math.floor(random() * 3) && info.legalActions.includes("raise");
          const action: ActionRequest = raises
            ? { action: "raise", amount: smallestRaise(info) }
            : info.legalActions.includes("check") && random() < 0.3 ? { action: "check" } : { action: "fold" };
          expect(submitAction(room, new Deck(), actor.id, action).ok).toBe(true);
          observeTable({ ...buildClientView(room, null), stateVersion: h * 1000 + step });
        }
        expect(Object.keys(room.hand.result?.revealedHands ?? {})).toHaveLength(0);
      }
      return [...tableNotes(room.id)!.stats].map(([id, s]) => [names.get(id), s]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    };
    const first = run(1);
    expect(first.length).toBeGreaterThan(0);
    expect(run(2)).toEqual(first);
  });
});

describe("the Regulars are looks, not powers", () => {
  /** The same deal and the same moves, whoever's playing them. */
  function play(cast: CharacterId[], seed: number) {
    const { room } = makeTable({ bots: cast.map((character) => ({ character, difficulty: "easy" as const })), hostPlays: false });
    const seats = () => room.players.filter((p) => p.bot).sort((a, b) => a.seat! - b.seat!);
    const chips: number[][] = [];
    for (let h = 0; h < 8; h++) {
      const random = seeded(seed * 100 + h);
      const deck = Deck.fromOrderedDraws(shuffleDeck(createOrderedDeck(), random));
      startHand(room, deck);
      for (let step = 0; room.hand.phase !== "hand-complete" && step < 300; step++) {
        const decision = room.hand.runItDecision;
        if (decision) {
          const id = decision.eligiblePlayerIds.find((x) => !decision.choices[x])!;
          chooseRunIt(room, id, random() < 0.5 ? "twice" : "once");
        } else if (room.hand.runout) {
          continueRunout(room, deck);
        } else {
          const actor = room.players.find((p) => p.id === room.hand.activePlayerId)!;
          const info = getLegalActions(actor, room.hand, room.settings.bigBlind);
          const options: ActionRequest[] = info.legalActions.map((a) =>
            a === "raise" || a === "bet" ? { action: a, amount: smallestRaise(info) } : { action: a }
          );
          const weighted = options.filter((a) => a.action !== "all-in" || random() < 0.2);
          const res = submitAction(room, deck, actor.id, weighted[Math.floor(random() * weighted.length)] ?? options[0], { paced: true });
          expect(res.ok, res.error).toBe(true);
        }
      }
      expect(room.hand.phase).toBe("hand-complete");
      chips.push(seats().map((p) => p.chips));
      if (seats().filter((p) => p.chips > 0).length < 2) break;
    }
    return chips;
  }

  it("the same cards and moves end the same, whoever plays which Regular", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const cast = REGULAR_IDS.slice(0, 5);
      const asDealt = play(cast, seed);
      expect(play([...cast].reverse(), seed)).toEqual(asDealt);
      expect(play(REGULAR_IDS.slice(-5), seed)).toEqual(asDealt);
    }
  });
});

describe("the chips stay honest", () => {
  it("an AI player's move goes through the same rules: what isn't allowed changes nothing", () => {
    const { room, botIds } = makeTable({ bots: seven.slice(0, 3).map((character) => ({ character, difficulty: "hard" as const })), hostPlays: false });
    const deck = new Deck();
    startHand(room, deck);
    const active = room.hand.activePlayerId!;
    const other = botIds.find((id) => id !== active)!;
    const actor = room.players.find((p) => p.id === active)!;
    const before = structuredClone(room);
    const refuse = (id: string, action: unknown) => {
      expect(submitAction(room, deck, id, action as ActionRequest, { paced: true }).ok, JSON.stringify(action)).toBe(false);
      expect(room).toEqual(before);
    };
    refuse(other, { action: "call" }); // out of turn
    refuse(active, { action: "check" }); // owes the blind
    refuse(active, { action: "raise", amount: actor.chips + actor.currentBet + 1 }); // more than it has
    refuse(active, { action: "raise", amount: -500 });
    refuse(active, { action: "raise", amount: Number.NaN });
    refuse(active, { action: "raise", amount: 100.5 });
    refuse(active, { action: "raise", amount: 51 }); // under the minimum
  });

  it("no chips appear or vanish over long sessions of every mix of levels", () => {
    for (const [i, levels] of (["easy", "medium", "hard"] as const).entries()) {
      const { room } = makeTable({ bots: seven.map((character) => ({ character, difficulty: levels })), buyIn: 1000 });
      const random = seeded(900 + i);
      const all = totalChips(room);
      const check = (_id: string, view: ClientRoomView) => {
        expect(totalChips(room)).toBe(all);
        expect(view.players.every((p) => Number.isInteger(p.chips) && p.chips >= 0)).toBe(true);
      };
      for (let h = 0; h < 60; h++) {
        playHand(room as RoomState, random, undefined, check, false);
        expect(totalChips(room)).toBe(all);
        if (room.players.filter((p) => p.chips > 0).length < 2) break;
      }
    }
  });
});
