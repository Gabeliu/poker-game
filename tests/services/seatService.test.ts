import { beforeEach, describe, expect, it } from "vitest";
import type { Player, RoomState } from "@/lib/types";
import { addBot, removeBot } from "@/server/ai/botService";
import { startHand, submitAction } from "@/server/engine/handEngine";
import { buildClientView, createRoom, joinRoom, takeSeat } from "@/server/services/roomService";
import { roomStore } from "@/server/services/roomStore";
import { SEATS_SETTLE_MS, answerSeatAsk, cancelMove, keepPlayer, moveSeat, nextSeatChange, seeOff, settleSeats } from "@/server/services/seatService";

/** The host moving people round the table and seeing them off: never while
 * it would touch the hand being played. */

let room: RoomState;
let host: string;
let bob: string;
let cat: string;
const p = (id: string): Player => room.players.find((x) => x.id === id)!;
const deal = () => startHand(room, roomStore.replaceDeck(room.id));
const foldRound = () => {
  while (room.status === "in-hand") {
    const res = submitAction(room, roomStore.getOrCreateDeck(room.id), room.hand.activePlayerId!, { action: "fold" });
    if (!res.ok) throw new Error(res.error);
  }
};

beforeEach(() => {
  const made = createRoom("Host", {});
  room = made.room;
  host = made.playerId;
  bob = joinRoom(room.id, "Bob").playerId;
  cat = joinRoom(room.id, "Cat").playerId;
  takeSeat(room, bob, 2);
  takeSeat(room, cat, 5);
  for (const x of room.players) Object.assign(x, { chips: 1000, hasBoughtIn: true });
});

describe("the host moves people", () => {
  it("an AI player goes where it's put, between hands or once its hand is over", () => {
    const bot = addBot(room, { difficulty: "easy", seat: 7 });
    expect(moveSeat(room, host, bot.id, 6)).toBe("moved");
    expect(p(bot.id).seat).toBe(6);
    deal();
    const { dealerSeat, smallBlindSeat, bigBlindSeat, activePlayerId } = room.hand;
    expect(moveSeat(room, host, bot.id, 1)).toBe("queued");
    expect(p(bot.id)).toMatchObject({ seat: 6, movingTo: 1 });
    expect(settleSeats(room, Date.now() + 60_000)).toEqual([]);
    expect(p(bot.id).seat).toBe(6); // still, while the hand's on
    expect(room.hand).toMatchObject({ dealerSeat, smallBlindSeat, bigBlindSeat, activePlayerId });
    // The seat's kept for it.
    expect(() => takeSeat(room, joinRoom(room.id, "Dee").playerId, 1)).toThrow("being kept");
    expect(() => addBot(room, { difficulty: "easy", seat: 1 })).toThrow("being kept");
    expect(addBot(room, { difficulty: "easy" }).seat).toBe(3);

    foldRound();
    const now = Date.now();
    settleSeats(room, now);
    expect(p(bot.id).seat).toBe(6); // the result is still on screen
    expect(nextSeatChange(room)).toBe(now + SEATS_SETTLE_MS);
    settleSeats(room, now + SEATS_SETTLE_MS);
    expect(p(bot.id)).toMatchObject({ seat: 1 });
    expect(p(bot.id).movingTo).toBeUndefined();
    expect(nextSeatChange(room)).toBeNull();
  });

  it("a person is asked, and only moves on a yes", () => {
    expect(moveSeat(room, host, bob, 3)).toBe("asked");
    expect(p(bob)).toMatchObject({ seat: 2, seatAsk: 3 });
    // Between the two of them.
    const seen = (viewer: string) => buildClientView(room, viewer).players.find((x) => x.id === bob)!.seatAsk;
    expect([seen(host), seen(bob), seen(cat)]).toEqual([3, 3, undefined]);
    expect(answerSeatAsk(room, bob, false)).toBe("declined");
    expect(p(bob).seat).toBe(2);
    expect(p(bob).seatAsk).toBeUndefined();
    expect(() => answerSeatAsk(room, bob, true)).toThrow("isn't asking");

    moveSeat(room, host, bob, 3);
    expect(answerSeatAsk(room, bob, true)).toBe("moved");
    expect(p(bob).seat).toBe(3);
  });

  it("a yes during a hand waits for it to end, can be taken back, and is in place before the next deal", () => {
    deal();
    moveSeat(room, host, bob, 3);
    expect(answerSeatAsk(room, bob, true)).toBe("queued");
    answerSeatAsk(room, bob, false); // changed their mind
    expect(p(bob).movingTo).toBeUndefined();
    moveSeat(room, host, bob, 3);
    answerSeatAsk(room, bob, true);
    cancelMove(room, bob); // the host did
    moveSeat(room, host, bob, 3);
    answerSeatAsk(room, bob, true);
    foldRound();
    settleSeats(room, Date.now(), true); // dealt straight away
    expect(p(bob).seat).toBe(3);
    const was = room.hand.dealerSeat;
    deal();
    // The button goes to the next player round from where it was.
    const next = [0, 3, 5].find((s) => s > was) ?? 0;
    expect(room.hand.dealerSeat).toBe(next);
    expect(new Set([room.hand.dealerSeat, room.hand.smallBlindSeat, room.hand.bigBlindSeat])).toEqual(new Set([0, 3, 5]));
  });

  it("only to a real, free seat, and the answer is checked again", () => {
    for (const seat of [-1, 8, 1.5, "3", NaN]) expect(() => moveSeat(room, host, bob, seat)).toThrow("doesn't exist");
    expect(() => moveSeat(room, host, bob, 5)).toThrow("already taken");
    expect(() => moveSeat(room, host, bob, 2)).toThrow("already in that seat");
    expect(() => moveSeat(room, host, "nobody", 3)).toThrow("not found");
    moveSeat(room, host, bob, 3);
    takeSeat(room, cat, 3); // meanwhile
    expect(() => answerSeatAsk(room, bob, true)).toThrow("already taken");
    expect(p(bob)).toMatchObject({ seat: 2 });
    expect(p(bob).seatAsk).toBeUndefined();
  });

  it("someone who sits down elsewhere themselves isn't moved after all", () => {
    moveSeat(room, host, bob, 3);
    takeSeat(room, bob, 7);
    expect(p(bob).seatAsk).toBeUndefined();
  });
});

describe("the host sees people off", () => {
  it("at once if they're not in the hand, or when it's over if they are", () => {
    p(cat).sittingOut = true;
    deal();
    expect(seeOff(room, cat)).toBe("removed");
    expect(room.players.some((x) => x.id === cat)).toBe(false);
    const pot = room.players.reduce((s, x) => s + x.totalCommittedThisHand, 0);
    expect(seeOff(room, bob)).toBe("leaving");
    expect(seeOff(room, bob)).toBe("leaving");
    expect(p(bob).leaving).toBe(true);
    expect(room.players.reduce((s, x) => s + x.totalCommittedThisHand, 0)).toBe(pot);
    expect(room.chatMessages.filter((m) => m.text === "Bob will leave after this hand")).toHaveLength(1);
    expect(() => moveSeat(room, host, bob, 3)).toThrow("leaving after this hand");

    foldRound();
    const now = Date.now();
    expect(settleSeats(room, now)).toEqual([]);
    expect(p(bob).sittingOut).toBe(true); // not dealt in again
    expect(settleSeats(room, now + SEATS_SETTLE_MS).map((x) => x.id)).toEqual([bob]);
    expect(room.players.map((x) => x.id)).toEqual([host]);
    expect(room.chatMessages.at(-1)?.text).toBe("The host removed Bob");
  });

  it("can be taken back until then, for people and AI players", () => {
    const bot = addBot(room, { difficulty: "easy" });
    deal();
    seeOff(room, bob);
    removeBot(room, bot.id);
    keepPlayer(room, bob);
    keepPlayer(room, bot.id);
    foldRound();
    expect(settleSeats(room, Date.now() + 60_000)).toEqual([]);
    expect(room.players).toHaveLength(4);
    expect(p(bob).leaving).toBeUndefined();
    expect(p(bot.id).bot?.leaving).toBeUndefined();
    expect(room.chatMessages.filter((m) => m.text.endsWith("is staying"))).toHaveLength(2);
  });

  it("a move that was waiting goes with them", () => {
    deal();
    moveSeat(room, host, bob, 3);
    answerSeatAsk(room, bob, true);
    seeOff(room, bob);
    expect(p(bob).movingTo).toBeUndefined();
  });
});
