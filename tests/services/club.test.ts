import { afterEach, describe, expect, it, vi } from "vitest";
import type { Card, Player, RoomState } from "@/lib/types";
import { DARES, THROW_REPEAT_MS, THROW_RUN_MS, chatBubbleLife, dareOutlook, holeCardDareMet, repProgress, repTitle, type DareId } from "@/lib/club";
import { vipOf } from "@/lib/vip";
import { grantVip } from "@/server/vipPass";
import { Deck } from "@/server/engine/deck";
import { startHand, submitAction } from "@/server/engine/handEngine";
import { canRabbitHunt, clubOf, makeCall, rabbitHunt, settleClub, showCards, throwAt } from "@/server/services/clubService";

function card(spec: string): Card {
  const suitMap: Record<string, Card["suit"]> = { c: "clubs", d: "diamonds", h: "hearts", s: "spades" };
  return { rank: spec.slice(0, -1) as Card["rank"], suit: suitMap[spec.slice(-1)] };
}
const cards = (...specs: string[]) => specs.map(card);

function makePlayer(id: string, seat: number | null, chips = 1000, opts: Partial<Player> = {}): Player {
  return {
    id, displayName: id, isHost: seat === 0, connectionStatus: "connected", chips, seat: seat as Player["seat"],
    hasBoughtIn: true, sittingOut: false, handStatus: "waiting", currentBet: 0, totalCommittedThisHand: 0,
    hasActedThisStreet: false, holeCards: [], holeCardsRevealed: false, handHistory: [], ...opts,
  };
}

function makeRoom(players: Player[]): RoomState {
  return {
    id: "CLUB01", createdAt: Date.now(), hostPlayerId: players[0].id,
    settings: {
      roomName: "Test", smallBlind: 5, bigBlind: 10, minBuyIn: null, maxBuyIn: null, allowAdditionalBuyIns: true,
      allowJoinDuringHand: true, turnTimeLimitSeconds: 30, runItTwiceEnabled: true,
    },
    status: "lobby", players, buyInRequests: [], ledger: [], chatMessages: [],
    hand: {
      phase: "waiting", handNumber: 0, dealerSeat: 0, smallBlindSeat: null, bigBlindSeat: null, communityCards: [],
      pots: [], currentBetAmount: 0, minRaiseAmount: 0, activePlayerId: null, turnDeadline: null, lastAggressorId: null,
      result: null,
    },
  };
}

/** Three players, dealer a, so a acts first preflop. Seat order deals
 * a, b, c two cards each, then burn + flop, burn + turn, burn + river. */
function threeHanded(hole: [string, string, string, string, string, string], board: string[]) {
  const [b1, f1, f2, f3, b2, t, b3, r] = ["2s", ...board.slice(0, 3), "3s", board[3], "4s", board[4]];
  const deck = Deck.fromOrderedDraws(cards(...hole, b1, f1, f2, f3, b2, t, b3, r, "5s", "6s", "7s", "8s"));
  const room = makeRoom([makePlayer("a", 0), makePlayer("b", 1), makePlayer("c", 2)]);
  startHand(room, deck);
  settleClub(room);
  return { room, deck };
}

const act = (room: RoomState, deck: Deck, id: string, action: "fold" | "call" | "check") => {
  expect(room.hand.activePlayerId).toBe(id);
  expect(submitAction(room, deck, id, { action }).ok).toBe(true);
  settleClub(room);
};

function forceDare(room: RoomState, id: DareId) {
  clubOf(room).dare = { id, handNumber: room.hand.handNumber, doneBy: [] };
}

afterEach(() => vi.useRealTimers());

describe("dares", () => {
  it("sets one dare per hand, never the same one twice running", () => {
    const room = makeRoom([makePlayer("a", 0), makePlayer("b", 1)]);
    let previous: string | undefined;
    for (let i = 0; i < 12; i++) {
      startHand(room, new Deck());
      settleClub(room);
      const dare = clubOf(room).dare!;
      expect(dare.handNumber).toBe(room.hand.handNumber);
      expect(DARES.some((d) => d.id === dare.id)).toBe(true);
      expect(dare.id).not.toBe(previous);
      previous = dare.id;
      settleClub(room);
      expect(clubOf(room).dare!.id).toBe(previous);
      while (room.hand.phase !== "hand-complete") submitAction(room, new Deck(), room.hand.activePlayerId!, { action: "fold" });
      settleClub(room);
    }
  });

  it("a hole-card dare won uncontested counts only once the winner shows, and never touches chips", () => {
    // a: 7-2, b and c fold to a's raise... a is first to act, so b and c fold after a calls.
    const { room, deck } = threeHanded(["7h", "2c", "Ks", "Qs", "9d", "8d"], ["3h", "4h", "5c", "Jd", "Th"]);
    forceDare(room, "seven-deuce");
    act(room, deck, "a", "call");
    act(room, deck, "b", "fold");
    act(room, deck, "c", "fold");
    expect(room.hand.phase).toBe("hand-complete");
    const chips = room.players.map((p) => p.chips);
    expect(clubOf(room).rep.a ?? 0).toBe(0);
    expect(clubOf(room).dare!.doneBy).toEqual([]);

    expect(() => showCards(room, "b")).toThrow();
    showCards(room, "a");
    expect(room.players[0].holeCardsRevealed).toBe(true);
    expect(clubOf(room).rep.a).toBe(5);
    expect(clubOf(room).dare!.doneBy).toEqual(["a"]);
    expect(room.chatMessages.at(-1)?.text).toMatch(/a cleared the mission/);
    // Showing again, or settling again, gives nothing more.
    showCards(room, "a");
    settleClub(room);
    expect(clubOf(room).rep.a).toBe(5);
    expect(room.players.map((p) => p.chips)).toEqual(chips);
  });

  it("showing cards that don't fit the dare gives nothing", () => {
    const { room, deck } = threeHanded(["Kh", "2c", "Ks", "Qs", "9d", "8d"], ["3h", "4h", "5c", "Jd", "Th"]);
    forceDare(room, "seven-deuce");
    act(room, deck, "a", "call");
    act(room, deck, "b", "fold");
    act(room, deck, "c", "fold");
    showCards(room, "a");
    expect(clubOf(room).rep.a ?? 0).toBe(0);
  });

  it("taking the pot before the flop does the steal dare", () => {
    const { room, deck } = threeHanded(["Kh", "2c", "Ks", "Qs", "9d", "8d"], ["3h", "4h", "5c", "Jd", "Th"]);
    forceDare(room, "steal");
    act(room, deck, "a", "call");
    act(room, deck, "b", "fold");
    act(room, deck, "c", "fold");
    expect(clubOf(room).rep.a).toBe(DARES.find((d) => d.id === "steal")!.rep);
  });

  it("a flush at showdown does Monarch's dare; the loser's flush doesn't", () => {
    // a: two hearts (flush), b: two spades (no flush), c folds.
    const { room, deck } = threeHanded(["Ah", "Kh", "As", "Ks", "9d", "8c"], ["2h", "5h", "9h", "Jd", "3c"]);
    forceDare(room, "flush-plus");
    act(room, deck, "a", "call");
    act(room, deck, "b", "call");
    act(room, deck, "c", "fold");
    for (const street of ["flop", "turn", "river"]) {
      expect(room.hand.phase).toBe(street);
      act(room, deck, "b", "check");
      act(room, deck, "a", "check");
    }
    expect(room.hand.phase).toBe("hand-complete");
    expect(clubOf(room).dare!.doneBy).toEqual(["a"]);
    expect(clubOf(room).rep.a).toBe(3);
    expect(clubOf(room).rep.b ?? 0).toBe(0);
  });

  const bets = (room: RoomState, deck: Deck, id: string, amount: number) => {
    expect(room.hand.activePlayerId).toBe(id);
    expect(submitAction(room, deck, id, { action: room.hand.phase === "preflop" ? "raise" : "bet", amount })).toEqual({ ok: true });
    settleClub(room);
  };
  const HANDS: [string, string, string, string, string, string] = ["Kh", "2c", "Ks", "Qs", "9d", "8d"], BOARD = ["3h", "4h", "5c", "Jd", "10h"];

  it("a bet on the river that nobody calls clears the river mission, and folding earlier doesn't", () => {
    for (const early of [false, true]) {
      const { room, deck } = threeHanded(HANDS, BOARD);
      forceDare(room, "river-fold");
      act(room, deck, "a", "call");
      act(room, deck, "b", "call");
      act(room, deck, "c", "check");
      for (const street of early ? [] : ["flop", "turn"]) {
        expect(room.hand.phase).toBe(street);
        for (const id of ["b", "c", "a"]) act(room, deck, id, "check");
      }
      bets(room, deck, "b", 20);
      act(room, deck, "c", "fold");
      act(room, deck, "a", "fold");
      expect(room.hand.phase).toBe("hand-complete");
      expect(clubOf(room).dare!.doneBy).toEqual(early ? [] : ["b"]);
    }
  });

  it("a big pot is what was really played for: a shove nobody calls isn't one", () => {
    const alone = threeHanded(HANDS, BOARD);
    forceDare(alone.room, "big-pot");
    bets(alone.room, alone.deck, "a", 1000);
    act(alone.room, alone.deck, "b", "fold");
    act(alone.room, alone.deck, "c", "fold");
    expect(clubOf(alone.room).dare!.doneBy).toEqual([]);

    // 150 each and a blind: 31 big blinds.
    const { room, deck } = threeHanded(HANDS, BOARD);
    forceDare(room, "big-pot");
    bets(room, deck, "a", 150);
    act(room, deck, "b", "call");
    act(room, deck, "c", "fold");
    bets(room, deck, "b", 100);
    act(room, deck, "a", "fold");
    expect(clubOf(room).dare!.doneBy).toEqual(["b"]);
    expect(clubOf(room).rep.b).toBe(3);
  });

  it("winning from a blind is for the blinds, and only set where somebody isn't in one", () => {
    for (const winner of ["a", "c"]) {
      const { room, deck } = threeHanded(HANDS, BOARD);
      forceDare(room, "blinds");
      act(room, deck, "a", winner === "a" ? "call" : "fold");
      act(room, deck, "b", "fold");
      if (winner === "a") act(room, deck, "c", "fold");
      expect(clubOf(room).dare!.doneBy).toEqual(winner === "a" ? [] : ["c"]);
    }
    const two = makeRoom([makePlayer("a", 0), makePlayer("b", 1)]);
    for (let i = 0; i < 150; i++) {
      startHand(two, new Deck());
      settleClub(two);
      expect(clubOf(two).dare!.id).not.toBe("blinds");
      submitAction(two, new Deck(), two.hand.activePlayerId!, { action: "fold" });
    }
  });

  it("tells you where you stand from your own cards and the board", () => {
    const at = { done: false, playing: true, over: false, hole: cards("7d", "2c"), boardCount: 0, inBlind: false, potBlinds: 3 };
    expect(dareOutlook("seven-deuce", at)).toBe("fits");
    expect(dareOutlook("seven-deuce", { ...at, playing: false })).toBe("off");
    expect(dareOutlook("seven-deuce", { ...at, over: true })).toBe("off");
    expect(dareOutlook("seven-deuce", { ...at, over: true, done: true })).toBe("done");
    expect(dareOutlook("pocket-pair", at)).toBe("off");
    expect(dareOutlook("red-cards", { ...at, hole: cards("7d", "2h") })).toBe("fits");
    expect(dareOutlook("red-cards", at)).toBe("off");
    expect(dareOutlook("steal", at)).toBe("open");
    expect(dareOutlook("steal", { ...at, boardCount: 3 })).toBe("off");
    expect(dareOutlook("blinds", { ...at, inBlind: true })).toBe("fits");
    expect(dareOutlook("river-fold", { ...at, boardCount: 5 })).toBe("fits");
    expect(dareOutlook("big-pot", { ...at, potBlinds: 30 })).toBe("fits");
    expect(dareOutlook("flush-plus", at)).toBe("open");
  });
});

describe("fire", () => {
  /** One hand taken before the flop by whoever's named. */
  function takes(room: RoomState, winner: string) {
    const deck = new Deck();
    startHand(room, deck);
    settleClub(room);
    forceDare(room, "flush-plus");
    while (room.hand.phase !== "hand-complete") {
      const id = room.hand.activePlayerId!;
      submitAction(room, deck, id, { action: id === winner ? "call" : "fold" });
      // The big blind has nothing to call once it's round to them.
      if (room.hand.activePlayerId === id) submitAction(room, deck, id, { action: "check" });
    }
    settleClub(room);
    settleClub(room);
    expect(room.hand.result!.winners.map((w) => w.playerId)).toEqual([winner]);
  }
  const room3 = (opts: Partial<Player> = {}) => makeRoom([makePlayer("a", 0, 1000, opts), makePlayer("b", 1), makePlayer("c", 2)]);

  it("three pots in a row, and the next to win puts it out", () => {
    const room = room3();
    for (const n of [1, 2, 3, 4]) {
      takes(room, "a");
      expect(clubOf(room).hot).toEqual({ playerId: "a", wins: n });
    }
    expect(room.chatMessages.filter((m) => /a is on fire: 3 pots/.test(m.text))).toHaveLength(1);
    expect(clubOf(room).rep.a ?? 0).toBe(0);
    takes(room, "b");
    expect(clubOf(room).hot).toEqual({ playerId: "b", wins: 1 });
    expect(clubOf(room).rep.b).toBe(2);
    expect(clubOf(room).awards.at(-1)).toMatchObject({ playerId: "b", reason: "Fire out", amount: 2 });
    expect(room.chatMessages.at(-1)?.text).toBe("b put out a's fire");
  });

  it("two in a row isn't a fire, and an AI player earns nothing for ending one", () => {
    const room = room3({ bot: { difficulty: "easy" } as Player["bot"] });
    takes(room, "b");
    takes(room, "b");
    takes(room, "c");
    expect(clubOf(room).rep.c ?? 0).toBe(0);
    takes(room, "c");
    takes(room, "c");
    takes(room, "a");
    expect(clubOf(room).rep.a ?? 0).toBe(0);
    expect(room.chatMessages.at(-1)?.text).toBe("a put out c's fire");
  });

  it("never in the Back Room or at the Academy", () => {
    const room = room3();
    room.run = {} as RoomState["run"];
    takes(room, "a");
    expect(clubOf(room).hot ?? null).toBeNull();
  });
});

describe("calls from the rail", () => {
  // a acts first preflop and folds, so a is on the rail; b and c play on.
  // After the flop b acts first, then c.
  const HOLE: [string, string, string, string, string, string] = ["9d", "8c", "Ah", "Ad", "Ks", "Qs"];

  it("only someone not playing the hand can call, once a street, and only on what's possible", () => {
    const { room, deck } = threeHanded(HOLE, ["2h", "5h", "9c", "Jd", "3c"]);
    expect(() => makeCall(room, "b", "color", "red")).toThrow(/playing this hand/);
    act(room, deck, "a", "fold");
    expect(() => makeCall(room, "a", "color", "green")).toThrow();
    makeCall(room, "a", "color", "red");
    expect(() => makeCall(room, "a", "color", "black")).toThrow(/already/);
    expect(() => makeCall(room, "a", "winner", "a")).toThrow(/still in/);
    makeCall(room, "a", "winner", "b");
    expect(() => makeCall(room, "a", "winner", "c")).toThrow(/already/);
  });

  it("settles the flop by its majority colour, the turn and river by their card, and the pot at the end", () => {
    // Flop 2h 5h 9c: red. Turn Jd: red. River 3c: black. b wins with aces.
    const { room, deck } = threeHanded(HOLE, ["2h", "5h", "9c", "Jd", "3c"]);
    act(room, deck, "a", "fold");
    makeCall(room, "a", "color", "red");
    makeCall(room, "a", "winner", "b");
    settleClub(room);
    expect(clubOf(room).calls).toHaveLength(2);

    act(room, deck, "b", "call");
    act(room, deck, "c", "check");
    expect(room.hand.phase).toBe("flop");
    expect(clubOf(room).rep.a).toBe(1);
    makeCall(room, "a", "color", "red");
    act(room, deck, "b", "check");
    act(room, deck, "c", "check");
    expect(clubOf(room).rep.a).toBe(2);
    makeCall(room, "a", "color", "red");
    act(room, deck, "b", "check");
    act(room, deck, "c", "check");
    expect(clubOf(room).rep.a).toBe(2);
    expect(clubOf(room).streak.a).toBe(0);
    act(room, deck, "b", "check");
    act(room, deck, "c", "check");
    expect(room.hand.phase).toBe("hand-complete");
    // The pot call was right: +2, and a new streak of one.
    expect(clubOf(room).rep.a).toBe(4);
    expect(clubOf(room).streak.a).toBe(1);
    expect(clubOf(room).calls).toEqual([]);
    expect(clubOf(room).awards.filter((w) => w.playerId === "a").map((w) => w.amount)).toEqual([1, 1, 2]);
  });

  it("three right in a row earns the streak bonus", () => {
    const { room, deck } = threeHanded(HOLE, ["2h", "5h", "9c", "Jd", "3h"]);
    act(room, deck, "a", "fold");
    makeCall(room, "a", "color", "red");
    act(room, deck, "b", "call");
    act(room, deck, "c", "check");
    makeCall(room, "a", "color", "red");
    act(room, deck, "b", "check");
    act(room, deck, "c", "check");
    makeCall(room, "a", "color", "red");
    act(room, deck, "b", "check");
    act(room, deck, "c", "check");
    expect(clubOf(room).streak.a).toBe(3);
    expect(clubOf(room).rep.a).toBe(3 + 2);
    expect(clubOf(room).awards.map((w) => w.reason)).toContain("On a roll");
  });

  it("a call on a street that never comes is void, not wrong", () => {
    const { room, deck } = threeHanded(HOLE, ["2h", "5h", "9c", "Jd", "3c"]);
    act(room, deck, "a", "fold");
    clubOf(room).streak.a = 2;
    makeCall(room, "a", "color", "black");
    act(room, deck, "b", "fold");
    expect(room.hand.phase).toBe("hand-complete");
    expect(clubOf(room).calls).toEqual([]);
    expect(clubOf(room).streak.a).toBe(2);
    expect(clubOf(room).rep.a ?? 0).toBe(0);
  });

  it("pot calls close once the cards are face up for a runout", () => {
    const { room, deck } = threeHanded(HOLE, ["2h", "5h", "9c", "Jd", "3c"]);
    act(room, deck, "a", "fold");
    room.hand.runout = { runs: 1, streetsRemaining: 3, nextRevealAt: null };
    expect(() => makeCall(room, "a", "winner", "b")).toThrow(/closed/);
    makeCall(room, "a", "color", "red");
  });
});

describe("rabbit hunt", () => {
  it("shows the board that would have come, burns and all, once, only after the hand", () => {
    const { room, deck } = threeHanded(["Ah", "Ad", "Ks", "Qs", "9d", "8c"], ["2h", "5h", "9c", "Jd", "3c"]);
    expect(() => rabbitHunt(room, "a", deck)).toThrow(/Nothing to hunt/);
    act(room, deck, "a", "fold");
    act(room, deck, "b", "fold");
    expect(room.hand.phase).toBe("hand-complete");
    expect(canRabbitHunt(room)).toBe(true);
    const left = deck.remaining();
    rabbitHunt(room, "a", deck);
    expect(clubOf(room).rabbit).toEqual({ handNumber: room.hand.handNumber, cards: cards("2h", "5h", "9c", "Jd", "3c"), by: "a" });
    // Nothing was taken from the deck, and nothing about the hand changed.
    expect(deck.remaining()).toBe(left);
    expect(room.hand.communityCards).toEqual([]);
    expect(canRabbitHunt(room)).toBe(false);
    expect(() => rabbitHunt(room, "b", deck)).toThrow();
  });

  it("from the turn, only the river is left to hunt", () => {
    const { room, deck } = threeHanded(["9d", "8c", "Ah", "Ad", "Ks", "Qs"], ["2h", "5h", "9c", "Jd", "3c"]);
    act(room, deck, "a", "fold");
    act(room, deck, "b", "call");
    act(room, deck, "c", "check");
    act(room, deck, "b", "check");
    act(room, deck, "c", "check");
    expect(room.hand.phase).toBe("turn");
    expect(submitAction(room, deck, "b", { action: "bet", amount: 20 }).ok).toBe(true);
    act(room, deck, "c", "fold");
    expect(room.hand.phase).toBe("hand-complete");
    rabbitHunt(room, "a", deck);
    expect(clubOf(room).rabbit!.cards).toEqual(cards("3c"));
  });
});

describe("throws", () => {
  it("only real items, at someone else who's seated", () => {
    const room = makeRoom([makePlayer("a", 0), makePlayer("b", 1), makePlayer("rail", null)]);
    expect(() => throwAt(room, "a", "b", "brick")).toThrow();
    expect(() => throwAt(room, "a", "a", "rose")).toThrow(/yourself/);
    expect(() => throwAt(room, "a", "rail", "rose")).toThrow(/not at the table/);
    expect(throwAt(room, "rail", "a", "tomato")).toMatchObject({ from: "rail", to: "a", item: "tomato", n: 1 });
    expect(throwAt(room, "a", "b", "rose")).toMatchObject({ from: "a", to: "b", item: "rose", n: 1 });
    expect(throwAt(room, "a", "b", "ice")).toMatchObject({ from: "a", to: "b", item: "ice", n: 2 });
  });

  it("can be kept up for as long as you hold the button, without an error", () => {
    vi.useFakeTimers();
    const room = makeRoom([makePlayer("a", 0), makePlayer("b", 1)]);
    room.id = "hold";
    // A minute of holding it down: every one lands.
    for (let i = 0; i < 60_000 / THROW_REPEAT_MS; i++) {
      expect(throwAt(room, "a", "b", "tomato")?.n).toBe(i + 1);
      vi.advanceTimersByTime(THROW_REPEAT_MS);
    }
    // None of it is kept in the room, which everyone is sent on every move.
    expect(JSON.stringify(room)).not.toContain("tomato");
  });

  it("quietly drops a flood no hand could throw, then carries on", () => {
    vi.useFakeTimers();
    const room = makeRoom([makePlayer("a", 0), makePlayer("b", 1)]);
    room.id = "flood";
    const landed = Array.from({ length: 50 }, () => throwAt(room, "a", "b", "fish")).filter(Boolean).length;
    expect(landed).toBe(5);
    vi.advanceTimersByTime(1_000);
    expect(throwAt(room, "a", "b", "fish")).not.toBeNull();
  });

  it("counts a pile-on: everyone's throws at one player, until there's a break", () => {
    vi.useFakeTimers();
    const room = makeRoom([makePlayer("a", 0), makePlayer("b", 1), makePlayer("c", 2)]);
    room.id = "pile-on";
    const start = Date.now();
    const toss = (from: string, to: string) => {
      const { n, since } = throwAt(room, from, to, "tomato")!;
      return [n, since - start];
    };
    expect(toss("a", "b")).toEqual([1, 0]);
    vi.advanceTimersByTime(400);
    expect(toss("c", "b")).toEqual([2, 0]);
    expect(toss("c", "a")).toEqual([1, 400]);
    vi.advanceTimersByTime(THROW_RUN_MS - 1);
    expect(toss("a", "b")).toEqual([3, 0]);
    vi.advanceTimersByTime(THROW_RUN_MS);
    expect(toss("a", "b")).toEqual([1, 400 + THROW_RUN_MS - 1 + THROW_RUN_MS]);
  });
});

describe("tonight's paper", () => {
  it("counts what everyone does, once a hand, folds without a chip in included", () => {
    const { room, deck } = threeHanded(["Ah", "Kh", "2c", "Ad", "Kd", "7d"], ["Kc", "9s", "4h", "8c", "3h"]);
    act(room, deck, "a", "fold"); // the dealer: nothing in, nothing in their history
    act(room, deck, "b", "fold");
    settleClub(room);
    settleClub(room);
    const { night } = clubOf(room);
    expect(night!.a).toEqual({ hands: 1, won: 0, best: 0, folds: 1, allIns: 0, throws: 0 });
    expect(night!.b).toEqual({ hands: 1, won: 0, best: 0, folds: 1, allIns: 0, throws: 0 });
    expect(night!.c).toEqual({ hands: 1, won: 1, best: 5, folds: 0, allIns: 0, throws: 0 });
  });

  it("counts an all-in for whoever's chips all went in, and what gets thrown", () => {
    const { room, deck } = threeHanded(["Ah", "Kh", "2c", "Ad", "Kd", "7d"], ["Kc", "9s", "4h", "8c", "3h"]);
    expect(submitAction(room, deck, "a", { action: "all-in" }).ok).toBe(true);
    settleClub(room);
    act(room, deck, "b", "fold");
    act(room, deck, "c", "fold");
    expect(clubOf(room).night!.a).toMatchObject({ hands: 1, won: 1, best: 15, allIns: 1 });
    expect(clubOf(room).night!.b.allIns).toBe(0);
    throwAt(room, "b", "a", "tomato");
    throwAt(room, "b", "a", "rose");
    expect(clubOf(room).night!.b.throws).toBe(2);
  });
});

describe("G-Money and Cindy", () => {
  it("are anyone who goes by that name, however it's typed", () => {
    for (const name of ["G-Money", "g-money", "GMONEY", "G Money", " g.money "]) expect(vipOf(name)).toBe("gmoney");
    for (const name of ["Cindy", "cindy", "CINDY", " Cin-dy ", "✨Cindy✨", "Ｃｉｎｄｙ", "Cindy\u200b"]) expect(vipOf(name)).toBe("cindy");
    for (const name of ["G-Mone", "Money", "G-Moneyy", "Cindy2", "Cindy L", "Cindy王", "Cind", "", null, undefined]) expect(vipOf(name)).toBe(null);
  });

  it("each take their own passcode, checked on the server", () => {
    vi.stubEnv("OWNER_KEY", "letmein");
    vi.stubEnv("CINDY_KEY", "moonlight");
    try {
      expect(grantVip("Bea", undefined)).toBe(null);
      expect(grantVip("Cindy", " moonlight ")).toBe("cindy");
      expect(() => grantVip("cindy", undefined)).toThrow(/Cindy's\. Enter the passcode/);
      // One name's passcode doesn't open the other.
      expect(() => grantVip("Cindy", "letmein")).toThrow(/not Cindy's passcode/);
      expect(() => grantVip("G-Money", "moonlight")).toThrow(/not the G-Money passcode/);
      expect(grantVip("g money", " letmein ")).toBe("gmoney");
      expect(() => grantVip("G-Money", undefined)).toThrow(/passcode/);
      expect(() => grantVip("GMONEY", "guess")).toThrow(/not the G-Money passcode/);
      // No key on a live server: nobody gets the name.
      vi.stubEnv("OWNER_KEY", "");
      vi.stubEnv("CINDY_KEY", "");
      vi.stubEnv("NODE_ENV", "production");
      expect(() => grantVip("G-Money", "anything")).toThrow(/reserved/);
      expect(() => grantVip("Cindy", "anything")).toThrow(/reserved/);
      // ...but on a developer's machine anyone can try it out.
      vi.stubEnv("NODE_ENV", "development");
      expect(grantVip("G-Money", undefined)).toBe("gmoney");
      expect(grantVip("Cindy", undefined)).toBe("cindy");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("each have one thing only they can throw, whatever anyone else calls themselves", () => {
    vi.useFakeTimers();
    const room = makeRoom([
      makePlayer("a", 0, 1000, { displayName: "G-Money" }), makePlayer("b", 1),
      makePlayer("g", 2, 1000, { displayName: "g-money", vip: "gmoney" }), makePlayer("c", 3, 1000, { displayName: "Cindy", vip: "cindy" }),
    ]);
    expect(() => throwAt(room, "a", "b", "cash")).toThrow(/Only G-Money/);
    expect(() => throwAt(room, "c", "b", "cash")).toThrow(/Only G-Money/);
    expect(() => throwAt(room, "g", "b", "petals")).toThrow(/Only Cindy/);
    expect(throwAt(room, "g", "b", "cash")).toMatchObject({ from: "g", to: "b", item: "cash" });
    expect(throwAt(room, "c", "b", "petals")).toMatchObject({ from: "c", to: "b", item: "petals" });
    expect(throwAt(room, "c", "b", "tomato")).toMatchObject({ item: "tomato" });
  });
});

describe("club helpers", () => {
  it("keeps a chat bubble up longer the more there is to read, within limits", () => {
    expect(chatBubbleLife("gg")).toBe(2800);
    expect(chatBubbleLife("nice hand, I really thought you had it")).toBeGreaterThan(chatBubbleLife("nice hand"));
    expect(chatBubbleLife("x".repeat(500))).toBe(8000);
  });

  it("knows which hole cards fit which dare", () => {
    expect(holeCardDareMet("seven-deuce", cards("2d", "7c"))).toBe(true);
    expect(holeCardDareMet("seven-deuce", cards("7d", "7c"))).toBe(false);
    expect(holeCardDareMet("pocket-pair", cards("7d", "7c"))).toBe(true);
    expect(holeCardDareMet("suited", cards("7d", "Kd"))).toBe(true);
    expect(holeCardDareMet("picture-cards", cards("Jd", "Kc"))).toBe(true);
    expect(holeCardDareMet("picture-cards", cards("Ad", "Kc"))).toBe(false);
    expect(holeCardDareMet("low-cards", cards("9d", "2c"))).toBe(true);
    expect(holeCardDareMet("low-cards", cards("10d", "2c"))).toBe(false);
    expect(holeCardDareMet("steal", cards("9d", "2c"))).toBe(false);
  });

  it("titles the night's Rep", () => {
    expect(repTitle(0)).toBe("New face");
    expect(repTitle(4)).toBe("Regular");
    expect(repTitle(12)).toBe("Card sharp");
    expect(repTitle(40)).toBe("Club royalty");
  });

  it("says how far the next title is", () => {
    expect(repProgress(0)).toEqual({ next: "regular", toGo: 4, share: 0 });
    expect(repProgress(7)).toEqual({ next: "sharp", toGo: 3, share: 0.5 });
    expect(repProgress(30)).toBeNull();
  });
});
