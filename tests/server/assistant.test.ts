import { afterEach, describe, expect, it, vi } from "vitest";
import { assistOn, bestMove, turnKey, waitingOn, type AssistMove } from "@/lib/assist";
import type { RoomState } from "@/lib/types";
import { addBot } from "@/server/ai/botService";
import { observeTable } from "@/server/ai/observer";
import { startHand } from "@/server/engine/handEngine";
import { Deck, createOrderedDeck, shuffleDeck } from "@/server/engine/deck";
import { advise, answerAssist, confidenceIn, startAssist, stopAssist, syncAssist } from "@/server/services/assistant";
import { requestBuyIn, resolveBuyInRequest } from "@/server/services/buyInService";
import { buildClientView, createRoom, dropPlayer, joinRoom, takeSeat } from "@/server/services/roomService";
import { roomStore } from "@/server/services/roomStore";
import { seeded } from "../ai/harness";

/**
 * G-Money's strategist: nobody else can use it, nobody plays against it
 * without having said yes, and it never knows more than G-Money does.
 */

vi.spyOn(console, "error").mockImplementation(() => {});

function table(people: string[], bots = 0): { room: RoomState; money: string; ids: string[] } {
  const { room, playerId } = createRoom("G-Money", { smallBlind: 25, bigBlind: 50 });
  room.players[0].vip = "gmoney";
  room.players[0].unlocks = ["character:tycoon", "feature:assistant"];
  const ids = people.map((name, i) => {
    const { playerId: id } = joinRoom(room.id, name);
    takeSeat(room, id, (i + 2) as 2);
    return id;
  });
  room.settings.minBuyIn = room.settings.maxBuyIn = 5000;
  for (const id of [playerId, ...ids]) {
    requestBuyIn(room, id, 5000, "initial");
    resolveBuyInRequest(room, room.buyInRequests.at(-1)!.id, true);
  }
  for (let i = 0; i < bots; i++) addBot(room, { difficulty: "hard" });
  return { room, money: playerId, ids };
}

const see = (room: RoomState) => {
  roomStore.bumpVersion(room.id);
  observeTable(buildClientView(room, null));
};
/** Deals until it's their turn first. */
function dealTo(room: RoomState, id: string): void {
  see(room);
  for (let i = 0; i < 12; i++) {
    startHand(room, Deck.fromOrderedDraws(shuffleDeck(createOrderedDeck(), seeded(i + 40))));
    see(room);
    if (room.hand.activePlayerId === id) return;
    room.status = "waiting";
    room.hand.phase = "hand-complete";
    for (const p of room.players) Object.assign(p, { chips: 5000, currentBet: 0, totalCommittedThisHand: 0, holeCards: [], handStatus: "active" });
  }
  throw new Error("never their turn");
}

afterEach(() => vi.useRealTimers());

describe("who can use it", () => {
  it("only someone it's unlocked for, whatever they're called", () => {
    const { room, money, ids } = table(["Ben"]);
    expect(() => startAssist(room, ids[0])).toThrow("The strategist is for G-Money only.");
    // The name and the look aren't enough: the passcode puts the unlock there.
    room.players[0].unlocks = [];
    expect(() => startAssist(room, money)).toThrow("The strategist is for G-Money only.");
    room.players[0].unlocks = ["character:tycoon"];
    expect(() => startAssist(room, money)).toThrow();
    expect(room.assist).toBeUndefined();
  });

  it("nobody else gets an answer out of it, or one when it's not their turn", async () => {
    const { room, money, ids } = table(["Ben"]);
    startAssist(room, money);
    answerAssist(room, ids[0], true);
    dealTo(room, ids[0]);
    await expect(advise(room, ids[0], true)).rejects.toThrow("The strategist is for G-Money only.");
    await expect(advise(room, money, true)).rejects.toThrow("It's not your turn.");
  });

  it("loses it the moment it isn't theirs", async () => {
    const { room, money } = table([], 1);
    startAssist(room, money);
    dealTo(room, money);
    room.players.find((p) => p.id === money)!.unlocks = [];
    await expect(advise(room, money, true)).rejects.toThrow("The strategist is for G-Money only.");
    syncAssist(room);
    expect(room.assist).toBeUndefined();
  });
});

describe("who it's used against", () => {
  it("AI players: straight away", () => {
    const { room, money } = table([], 3);
    expect(startAssist(room, money)).toBe("on");
    expect(assistOn(room.players, room.assist)).toBe(true);
    // Nothing to announce to anyone.
    expect(room.chatMessages.some((m) => /strategist/i.test(m.text))).toBe(false);
  });

  it("people: only once every one of them has said yes", async () => {
    const { room, money, ids } = table(["Ben", "Cho"], 1);
    expect(startAssist(room, money)).toBe("asked");
    dealTo(room, money);
    await expect(advise(room, money, true)).rejects.toThrow("Not everyone at the table has agreed");
    expect(answerAssist(room, ids[0], true)).toBe("waiting");
    await expect(advise(room, money, true)).rejects.toThrow("Not everyone at the table has agreed");
    expect(waitingOn(room.players, room.assist!).map((p) => p.displayName)).toEqual(["Cho"]);
    expect(answerAssist(room, ids[1], true)).toBe("on");
    await expect(advise(room, money, true)).resolves.toMatchObject({ turn: turnKey(room.hand) });
    // Everyone can see it's on, in the view and in the chat.
    expect(buildClientView(room, ids[0]).assist).toEqual({ by: money, agreed: ids });
    expect(room.chatMessages.at(-1)!.text).toMatch(/^Practice table: G-Money has the strategist/);
  });

  it("G-Money can't answer for them", () => {
    const { room, money, ids } = table(["Ben"]);
    startAssist(room, money);
    answerAssist(room, money, true);
    expect(room.assist!.agreed).toEqual([]);
    expect(() => answerAssist(room, "nobody", true)).toThrow();
    expect(assistOn(room.players, room.assist)).toBe(false);
    expect(ids).toHaveLength(1);
  });

  it("someone new at the table stops it until they've agreed too", async () => {
    const { room, money } = table([], 1);
    startAssist(room, money);
    dealTo(room, money);
    await expect(advise(room, money, true)).resolves.toBeTruthy();
    const { playerId: late } = joinRoom(room.id, "Dee");
    syncAssist(room);
    await expect(advise(room, money, true)).rejects.toThrow("Not everyone at the table has agreed");
    answerAssist(room, late, true);
    await expect(advise(room, money, true)).resolves.toBeTruthy();
  });

  it("a no, now or later, ends it, and they're not asked again straight away", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { room, money, ids } = table(["Ben"]);
    startAssist(room, money);
    answerAssist(room, ids[0], true);
    dealTo(room, money);
    expect(answerAssist(room, ids[0], false)).toBe("off");
    expect(room.assist).toBeUndefined();
    await expect(advise(room, money, true)).rejects.toThrow("The strategist isn't on.");
    expect(() => startAssist(room, money)).toThrow("Someone just said no to that.");
    vi.setSystemTime(Date.now() + 121_000);
    expect(startAssist(room, money)).toBe("asked");
    // Agreeing before doesn't count for this time.
    expect(room.assist!.agreed).toEqual([]);
  });

  it("an answer that was being worked out when someone said no is never handed over", async () => {
    const { room, money, ids } = table(["Ben"]);
    startAssist(room, money);
    answerAssist(room, ids[0], true);
    dealTo(room, money);
    const asked = advise(room, money, true);
    answerAssist(room, ids[0], false);
    await expect(asked).rejects.toThrow();
  });

  it("goes when G-Money does, and forgets people who've gone", () => {
    const { room, money, ids } = table(["Ben", "Cho"]);
    startAssist(room, money);
    answerAssist(room, ids[0], true);
    dropPlayer(room, room.players.find((p) => p.id === ids[0])!);
    syncAssist(room);
    expect(room.assist!.agreed).toEqual([]);
    stopAssist(room, ids[1]);
    expect(room.assist).toBeDefined();
    dropPlayer(room, room.players.find((p) => p.id === money)!);
    syncAssist(room);
    expect(room.assist).toBeUndefined();
  });
});

describe("what it says", () => {
  it("a full answer has moves the table would take, the odds, and a range for everyone still in", async () => {
    const { room, money } = table([], 1);
    startAssist(room, money);
    dealTo(room, money);
    for (const glance of [true, false]) {
      const a = await advise(room, money, glance);
      expect(a.moves.reduce((sum, m) => sum + m.share, 0)).toBeCloseTo(1, 3);
      expect(a.moves[0].share).toBeGreaterThanOrEqual(a.moves.at(-1)!.share);
      expect(a.equity).toBeGreaterThan(0);
      expect(a.need).toBeCloseTo(a.toCall / (a.pot + a.toCall), 5);
      expect(a.versus).toHaveLength(1);
      expect(a.versus[0].grid).toHaveLength(169);
      // Nothing to say about someone it's only just met.
      expect(a.versus[0].reads).toBeNull();
      expect(a.confidence).not.toBe("checked");
      expect(a.deep).toBeGreaterThan(90);
    }
  });

  it("has nothing in it about what anyone holds", async () => {
    const { room, money } = table([], 2);
    startAssist(room, money);
    dealTo(room, money);
    const text = JSON.stringify(await advise(room, money, true));
    expect(text).not.toMatch(/holeCards|"rank"|"suit"|deck/);
  });

  it("sits out a hand it didn't see the start of", async () => {
    const { room, money } = table([], 1);
    startHand(room, Deck.fromOrderedDraws(shuffleDeck(createOrderedDeck(), seeded(3))));
    see(room);
    startAssist(room, money);
    room.hand.activePlayerId = money;
    await expect(advise(room, money, true)).rejects.toThrow("The strategist joins in from the next hand.");
  });

  it("is never surer than it can be", () => {
    const of = (o: Partial<Parameters<typeof confidenceIn>[0]>) => confidenceIn({ method: "solved", accuracy: null, iterations: 1000, street: 2, ...o });
    expect(of({})).toBe("good"); // a turn, however long it's looked at
    expect(of({ iterations: 5 })).toBe("rough");
    expect(of({ street: 3, accuracy: 0.004 })).toBe("checked");
    expect(of({ street: 3, accuracy: 0.03 })).toBe("good");
    expect(of({ street: 3, accuracy: 0.2 })).toBe("fair");
    expect(of({ method: "estimated" })).toBe("rough");
    expect(of({ method: "studied", street: 0 })).toBe("good");
  });

  it("picks the kind of move first, then the size", () => {
    const m = (kind: AssistMove["kind"], to: number, share: number): AssistMove => ({ kind, to, share, allIn: false, ev: null });
    expect(bestMove([m("check", 0, 0.4), m("raise", 100, 0.25), m("raise", 300, 0.35)])).toMatchObject({ kind: "raise", to: 300 });
    expect(bestMove([m("fold", 0, 0.2), m("call", 0, 0.8)]).kind).toBe("call");
  });
});
