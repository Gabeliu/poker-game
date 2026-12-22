import { describe, expect, it, vi } from "vitest";
import type { Card, RoomState } from "@/lib/types";
import { BOT_DIFFICULTIES, type BotDifficulty } from "@/lib/bots";
import { CHARACTER_IDS, type CharacterId } from "@/lib/characters";
import { buildClientView } from "@/server/services/roomService";
import { decideAction } from "@/server/ai/decide";
import { PERSONALITIES, SKILL } from "@/server/ai/personalities";
import { readsOf, tableNotes } from "@/server/ai/observer";
import { getLegalActions } from "@/server/engine/betting";
import { startHand } from "@/server/engine/handEngine";
import { Deck, createOrderedDeck, shuffleDeck } from "@/server/engine/deck";
import { makeTable, playHand, seeded, totalChips, type HandStats } from "./harness";

// These play AI players against each other for hundreds of hands, which a
// real table never deals (a person has to be playing: see "never play on
// their own" in botService.test.ts). Here that one rule is lifted.
vi.mock("@/server/engine/seats", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/engine/seats")>();
  return {
    ...actual,
    getStartHandError: (players: Parameters<typeof actual.getStartHandError>[0]) =>
      actual.getStartHandError(players.map((p) => ({ ...p, bot: undefined }))),
  };
});

const everyone = (difficulty: BotDifficulty | ((i: number) => BotDifficulty)) =>
  CHARACTER_IDS.slice(0, 7).map((character, i) => ({
    character,
    difficulty: typeof difficulty === "function" ? difficulty(i) : difficulty,
  }));

function sum(stats: HandStats[]) {
  return stats.reduce(
    (t, s) => ({
      botActions: t.botActions + s.botActions,
      allIns: t.allIns + s.allIns,
      sidePots: t.sidePots + s.sidePots,
      runIt: t.runIt + (s.runItDecisions > 0 ? 1 : 0),
      ranTwice: t.ranTwice + (s.ranTwice ? 1 : 0),
      showdowns: t.showdowns + (s.showdown ? 1 : 0),
    }),
    { botActions: 0, allIns: 0, sidePots: 0, runIt: 0, ranTwice: 0, showdowns: 0 }
  );
}

describe("AI players at the table", () => {
  it("only ever take legal actions, over hundreds of hands, keeping every chip accounted for", () => {
    const random = seeded(101);
    const { room } = makeTable({ bots: everyone((i) => BOT_DIFFICULTIES[i % 3]) });
    const chips = totalChips(room);
    const stats: HandStats[] = [];
    for (let h = 0; h < 400 && room.players.filter((p) => p.chips > 0).length >= 2; h++) {
      stats.push(playHand(room, random));
      expect(totalChips(room)).toBe(chips);
    }
    const t = sum(stats);
    // The run covered the hard parts, not just folds.
    expect(stats.length).toBeGreaterThan(40);
    expect(t.botActions).toBeGreaterThan(400);
    expect(t.allIns).toBeGreaterThan(5);
    expect(t.showdowns).toBeGreaterThan(10);
    expect(t.runIt).toBeGreaterThan(0);
  });

  it("get side pots right when short stacks go all in against each other", () => {
    const random = seeded(77);
    const { room } = makeTable({ bots: everyone((i) => BOT_DIFFICULTIES[i % 3]) });
    // Stacks from 4 to 100 big blinds, so all-ins come in all sizes.
    const stacks = [200, 450, 700, 1200, 2500, 5000, 900];
    room.players.filter((p) => p.bot).forEach((p, i) => (p.chips = stacks[i]));
    const chips = totalChips(room);
    let sidePots = 0;
    let multiwayAllIns = 0;
    for (let h = 0; h < 300 && room.players.filter((p) => p.chips > 0).length >= 2; h++) {
      const s = playHand(room, random);
      sidePots += s.sidePots;
      if (room.players.filter((p) => room.hand.result?.revealedHands[p.id]).length >= 3) multiwayAllIns++;
      // Every pot paid out in full: nothing made or lost.
      expect(totalChips(room)).toBe(chips);
      const paid = [room.hand.result, room.hand.secondBoard?.result].flatMap((r) => r?.winners ?? []).reduce((n, w) => n + w.amount, 0);
      const potTotal = room.hand.pots.reduce((n, p) => n + p.amount, 0);
      if (room.hand.pots.length) expect(paid).toBe(potTotal);
    }
    expect(sidePots).toBeGreaterThan(0);
    expect(multiwayAllIns).toBeGreaterThan(0);
  });

  it("play a whole session down to the last player, busted AI players leaving the table", () => {
    const random = seeded(7);
    const { room } = makeTable({ bots: everyone("medium"), hostPlays: false, buyIn: 2000 });
    const chips = totalChips(room);
    let hands = 0;
    while (room.players.filter((p) => p.bot).length > 1 && hands < 3000) {
      playHand(room, random);
      hands++;
    }
    const left = room.players.filter((p) => p.bot);
    expect(left).toHaveLength(1);
    // Every chip ended up with the winner (the host never bought in).
    expect(left[0].chips).toBe(chips);
    expect(room.chatMessages.some((m) => m.text.endsWith("is out of chips and left the table"))).toBe(true);
  });

  it("never fold when checking is free", () => {
    const random = seeded(5);
    const { room } = makeTable({ bots: everyone("easy") });
    let checked = 0;
    for (let h = 0; h < 60; h++) {
      playHand(room, random, undefined, (botId, view, action) => {
        const me = view.players.find((p) => p.id === botId)!;
        if (getLegalActions(me, view.hand, view.settings.bigBlind).legalActions.includes("check")) {
          expect(action.action).not.toBe("fold");
          checked++;
        }
      });
      if (room.players.filter((p) => p.chips > 0).length < 2) break;
    }
    expect(checked).toBeGreaterThan(20);
  });

  it("only see their own cards", () => {
    const random = seeded(9);
    const { room, botIds } = makeTable({ bots: everyone("hard") });
    playHand(room, random, undefined, (botId, view) => {
      for (const p of view.players) {
        if (p.id !== botId && !p.holeCardsRevealed) expect(p.holeCards).toEqual([]);
      }
      expect(view.you.playerId).toBe(botId);
    });
    expect(botIds.length).toBe(7);
  });

  it("decide the same way whatever the hidden cards and the deck really are", () => {
    const key = (c: Card) => c.rank + c.suit;
    for (let trial = 0; trial < 40; trial++) {
      const random = seeded(1000 + trial);
      const { room } = makeTable({ bots: everyone("hard") });
      startHand(room, Deck.fromOrderedDraws(shuffleDeck(createOrderedDeck(), random)));
      const botId = room.hand.activePlayerId!;
      const actor = room.players.find((p) => p.id === botId)!;
      const decide = (r: RoomState) =>
        decideAction(buildClientView(r, botId), botId, PERSONALITIES[actor.character!], SKILL.hard, tableNotes(r.id), seeded(trial));

      const before = decide(room);
      // Give everyone else different hidden cards (none the bot holds).
      const mine = new Set(actor.holeCards.map(key));
      const spare = shuffleDeck(createOrderedDeck(), random).filter((c) => !mine.has(key(c)));
      for (const p of room.players) if (p.id !== botId && p.holeCards.length) p.holeCards = spare.splice(0, 2);
      const after = decide(room);
      expect(after).toEqual(before);
    }
  });

  it("are harder to beat on Hard than on Easy", () => {
    // The same deals played both ways round, so the cards even out.
    let hardNet = 0;
    for (let deal = 0; deal < 300; deal++) {
      const order = shuffleDeck(createOrderedDeck(), seeded(5000 + deal));
      for (const swap of [false, true]) {
        const seats: { character: CharacterId; difficulty: BotDifficulty }[] = [
          { character: "monarch", difficulty: swap ? "easy" : "hard" },
          { character: "shark", difficulty: swap ? "hard" : "easy" },
        ];
        const { room } = makeTable({ bots: seats, hostPlays: false });
        const hard = room.players.find((p) => p.bot?.difficulty === "hard")!;
        const start = hard.chips;
        playHandWithDeck(room, order, seeded(deal * 2 + (swap ? 1 : 0)));
        hardNet += hard.chips - start;
      }
    }
    expect(hardNet).toBeGreaterThan(0);
  });
});

/** playHand shuffles its own deck from `random`; to replay a fixed deal,
 * it's given a random source whose first draws produce `order`. */
function playHandWithDeck(room: RoomState, order: Card[], random: () => number) {
  return playHand(room, fixedShuffle(order, random));
}

/** A random source that makes shuffleDeck(createOrderedDeck()) come out as
 * `order` on its first use, then carries on as `random`. */
function fixedShuffle(order: Card[], random: () => number): () => number {
  const deck = createOrderedDeck();
  const key = (c: Card) => c.rank + c.suit;
  const target = order.map(key);
  // shuffleDeck walks i from 51 down, swapping i with floor(r * (i + 1)).
  const draws: number[] = [];
  const work = deck.map(key);
  for (let i = work.length - 1; i > 0; i--) {
    const want = target[i];
    const j = work.indexOf(want);
    draws.push((j + 0.5) / (i + 1));
    [work[i], work[j]] = [work[j], work[i]];
  }
  let n = 0;
  return () => (n < draws.length ? draws[n++] : random());
}

describe("each Regular plays its own way", () => {
  it("shows in what the table sees them do", () => {
    const random = seeded(42);
    // Seven seats besides the host's: everyone but Ace, who's in the other runs.
    const cast = CHARACTER_IDS.filter((c) => c !== "ace");
    const { room } = makeTable({ bots: cast.map((character) => ({ character, difficulty: "medium" as const })), hostPlays: false, buyIn: 1_000_000 });
    for (let h = 0; h < 500; h++) {
      // Topped back up between hands: this is about how they play, not who busts.
      for (const p of room.players) if (p.bot) p.chips = Math.max(p.chips, 1_000_000);
      playHand(room, random, undefined, undefined, false);
    }
    expect(room.players.filter((p) => p.bot)).toHaveLength(7);
    const notes = tableNotes(room.id)!;
    const reads = (c: CharacterId) => readsOf(notes.stats.get(room.players.find((p) => p.character === c)!.id));
    const raw = (c: CharacterId) => notes.stats.get(room.players.find((p) => p.character === c)!.id)!;

    // Aggressive Riot plays and raises far more hands than careful Ghost.
    expect(reads("riot").vpip).toBeGreaterThan(reads("ghost").vpip * 2);
    expect(reads("riot").pfr).toBeGreaterThan(reads("ghost").pfr * 2);
    // Riot bets and raises more of the time after the flop than Ghost.
    expect(reads("riot").aggression).toBeGreaterThan(reads("ghost").aggression);
    // Zip, the fearless one, folds to a bet less than Ghost.
    expect(reads("zip").foldToBet).toBeLessThan(reads("ghost").foldToBet);
    // Gremlin bluffs: it gets caught with less far more often than Ghost.
    expect(raw("gremlin").bluffsShown).toBeGreaterThan(raw("ghost").bluffsShown);
    // Shark and Ghost are the tight ones; Riot and Zip the loose ones.
    const byVpip = [...cast].sort((a, b) => reads(a).vpip - reads(b).vpip);
    expect(byVpip.slice(0, 3)).toEqual(expect.arrayContaining(["ghost", "shark"]));
    expect(byVpip.slice(-3)).toEqual(expect.arrayContaining(["riot", "zip"]));
  });
});

describe("take their time like a person", () => {
  function decisions(hands: number, seed: number) {
    const random = seeded(seed);
    const { room } = makeTable({ bots: everyone((i) => BOT_DIFFICULTIES[i % 3]) });
    const seen: { action: string; effort: number; thinkMs: number; equity?: number; street: string }[] = [];
    for (let h = 0; h < hands; h++) {
      for (const p of room.players) p.chips = Math.max(p.chips, 5000);
      playHand(room, random, undefined, (_id, view, action, d) =>
        seen.push({ action: action.action, effort: d.effort, thinkMs: d.thinkMs, equity: d.equity, street: view.hand.phase }), false);
    }
    return seen;
  }
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

  it("are quick over the obvious and slower over close, costly calls", () => {
    const seen = decisions(250, 31);
    const obvious = seen.filter((d) => d.effort === 0);
    const hard = seen.filter((d) => d.effort >= 0.55);
    expect(obvious.length).toBeGreaterThan(200);
    expect(hard.length).toBeGreaterThan(20);
    // Junk folded in well under a second, on average.
    expect(mean(obvious.map((d) => d.thinkMs))).toBeLessThan(800);
    expect(Math.max(...obvious.map((d) => d.thinkMs))).toBeLessThan(1100);
    expect(mean(hard.map((d) => d.thinkMs))).toBeGreaterThan(mean(obvious.map((d) => d.thinkMs)) * 2);
    // Every effort is a share, and every think time is something a person could take.
    expect(seen.every((d) => d.effort >= 0 && d.effort <= 1 && d.thinkMs > 150 && d.thinkMs < 8000)).toBe(true);
  });

  it("check in the same time whatever they hold, so the speed gives nothing away", () => {
    const checks = decisions(300, 32).filter((d) => d.action === "check" && d.street !== "preflop" && d.equity !== undefined);
    const weak = checks.filter((d) => d.equity! < 0.3).map((d) => d.thinkMs);
    const strong = checks.filter((d) => d.equity! >= 0.6).map((d) => d.thinkMs);
    expect(weak.length).toBeGreaterThan(30);
    expect(strong.length).toBeGreaterThan(10);
    expect(Math.abs(mean(weak) - mean(strong)) / mean(weak)).toBeLessThan(0.2);
  });
});
