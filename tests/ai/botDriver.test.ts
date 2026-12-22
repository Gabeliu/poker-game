import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Server } from "socket.io";
import type { ActionRequest, RoomState } from "@/lib/types";
import { createRoom, joinRoom } from "@/server/services/roomService";
import { requestBuyIn, resolveBuyInRequest } from "@/server/services/buyInService";
import { roomStore } from "@/server/services/roomStore";
import { addBot, removeBot } from "@/server/ai/botService";
import { tableNotes } from "@/server/ai/observer";
import { chooseRunIt, forceTimeoutAction, startHand, submitAction } from "@/server/engine/handEngine";
import { getStartHandError } from "@/server/engine/seats";
import { broadcastRoomState, scheduleHandFlowTimer, scheduleTurnTimer } from "@/server/socket/broadcast";
import { forgetBots, startBotDriver } from "@/server/socket/botDriver";

// Every move anyone outside the engine submits is counted, so a duplicate
// or out-of-turn move by an AI player would show up as a refused one.
vi.mock("@/server/engine/handEngine", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/engine/handEngine")>();
  return { ...actual, submitAction: vi.fn(actual.submitAction), chooseRunIt: vi.fn(actual.chooseRunIt) };
});

/** Enough of socket.io for broadcasts to run: nobody's connected. */
const io = {
  in: () => ({ fetchSockets: async () => [] }),
  to: () => ({ emit: () => {} }),
} as unknown as Server;

const submitted = () => vi.mocked(submitAction).mock;
function movesBy(room: RoomState) {
  const bots = new Set(room.players.filter((p) => p.bot).map((p) => p.id));
  const m = submitted();
  return m.calls
    .map((args, i) => ({ playerId: args[2] as string, result: m.results[i]?.value as { ok: boolean; error?: string } }))
    .filter((c) => bots.has(c.playerId));
}

function table(opts: { bots: number; turnSeconds?: number; autoDeal?: boolean }) {
  const { room, playerId: hostId } = createRoom("Host", {
    smallBlind: 25, bigBlind: 50, turnTimeLimitSeconds: opts.turnSeconds ?? 30, autoDeal: opts.autoDeal ?? false,
  });
  requestBuyIn(room, hostId, 5000, "initial");
  resolveBuyInRequest(room, room.buyInRequests[0].id, true);
  const difficulties = ["easy", "medium", "hard"] as const;
  for (let i = 0; i < opts.bots; i++) addBot(room, { difficulty: difficulties[i % 3] });
  return { room, hostId };
}

/** What host:startHand does. */
function deal(room: RoomState) {
  roomStore.clearRevealTimer(room.id);
  startHand(room, roomStore.replaceDeck(room.id));
  void broadcastRoomState(io, room.id);
  scheduleTurnTimer(io, room.id);
}

/** What action:submit does after a person's click. */
function act(room: RoomState, playerId: string, action: ActionRequest) {
  const res = submitAction(room, roomStore.getOrCreateDeck(room.id), playerId, action, { paced: true });
  expect(res.ok, res.error).toBe(true);
  void broadcastRoomState(io, room.id);
  scheduleTurnTimer(io, room.id);
  scheduleHandFlowTimer(io, room.id);
}

const chips = (room: RoomState) =>
  room.players.reduce((n, p) => n + p.chips + (room.status === "in-hand" ? p.totalCommittedThisHand : 0), 0);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-21T12:00:00Z") });
  vi.mocked(submitAction).mockClear();
  vi.mocked(chooseRunIt).mockClear();
  startBotDriver();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the AI players' driver", () => {
  it("plays each turn once, however often the table is broadcast meanwhile", async () => {
    const { room, hostId } = table({ bots: 1 });
    deal(room);
    await vi.advanceTimersByTimeAsync(10);
    // Heads-up the host has the button and acts first.
    act(room, hostId, { action: "call" });
    const botId = room.players.find((p) => p.bot)!.id;
    expect(room.hand.activePlayerId).toBe(botId);
    // Chat, throws, someone's Regular changing: lots of broadcasts while it thinks.
    for (let i = 0; i < 30; i++) {
      void broadcastRoomState(io, room.id);
      await vi.advanceTimersByTimeAsync(50);
    }
    await vi.advanceTimersByTimeAsync(8000);
    const moves = movesBy(room);
    expect(moves.length).toBeGreaterThanOrEqual(1);
    expect(moves.every((m) => m.result.ok)).toBe(true);
    forgetBots(room.id);
  });

  it("acts in a person-like moment, well inside the turn clock", async () => {
    const { room, hostId } = table({ bots: 1, turnSeconds: 5 });
    deal(room);
    await vi.advanceTimersByTimeAsync(10);
    act(room, hostId, { action: "call" });
    const turnStarted = Date.now();
    const deadline = room.hand.turnDeadline!;
    while (movesBy(room).length === 0 && Date.now() < deadline + 1000) await vi.advanceTimersByTimeAsync(50);
    const tookMs = Date.now() - turnStarted;
    // Not instant, and with time on its clock to spare.
    expect(tookMs).toBeGreaterThanOrEqual(450);
    expect(turnStarted + tookMs).toBeLessThanOrEqual(deadline - 1000);
    forgetBots(room.id);
  });

  it("drops a move the game has already moved on from", async () => {
    const { room, hostId } = table({ bots: 1 });
    deal(room);
    await vi.advanceTimersByTimeAsync(10);
    act(room, hostId, { action: "call" });
    // The turn ends some other way before the AI player's pause is up (as the
    // turn timer would end it): its planned move must not land anywhere else.
    forceTimeoutAction(room, roomStore.getOrCreateDeck(room.id), { paced: true });
    void broadcastRoomState(io, room.id);
    scheduleTurnTimer(io, room.id);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(movesBy(room).every((m) => m.result.ok)).toBe(true);
    forgetBots(room.id);
  });

  it("keeps to the hand it's in when the host takes it off mid-thought", async () => {
    const { room, hostId } = table({ bots: 2 });
    deal(room);
    await vi.advanceTimersByTimeAsync(10);
    while (room.hand.activePlayerId === hostId) act(room, hostId, { action: "call" });
    const thinking = room.hand.activePlayerId!;
    const before = chips(room);
    expect(removeBot(room, thinking)).toBe("leaving");
    void broadcastRoomState(io, room.id);
    // Still answers for the chips it has in, once, and only then goes.
    for (let i = 0; i < 400 && room.status === "in-hand"; i++) {
      if (room.hand.activePlayerId === hostId) act(room, hostId, { action: "fold" });
      await vi.advanceTimersByTimeAsync(250);
      if (room.status === "in-hand") expect(chips(room)).toBe(before);
    }
    expect(room.status).toBe("lobby");
    await vi.advanceTimersByTimeAsync(8000);
    expect(room.players.some((p) => p.id === thinking)).toBe(false);
    expect(submitted().results.every((r) => (r.value as { ok: boolean }).ok)).toBe(true);
    forgetBots(room.id);
  });

  it("does nothing once its table is gone", async () => {
    const { room, hostId } = table({ bots: 1 });
    deal(room);
    await vi.advanceTimersByTimeAsync(10);
    act(room, hostId, { action: "call" });
    const calls = submitted().calls.length;
    roomStore.delete(room.id);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(submitted().calls.length).toBe(calls);
    expect(vi.getTimerCount()).toBe(0);
    forgetBots(room.id);
  });

  it("two tables play side by side without crossing over", async () => {
    const a = table({ bots: 2 });
    const b = table({ bots: 2 });
    deal(a.room);
    deal(b.room);
    const idsA = new Set(a.room.players.map((p) => p.id));
    for (let i = 0; i < 160; i++) {
      for (const t of [a, b]) if (t.room.hand.activePlayerId === t.hostId) act(t.room, t.hostId, { action: "fold" });
      await vi.advanceTimersByTimeAsync(250);
    }
    for (const args of submitted().calls) {
      const [room, , playerId] = args;
      expect((room as RoomState).id).toBe(idsA.has(playerId as string) ? a.room.id : b.room.id);
    }
    expect(submitted().results.every((r) => (r.value as { ok: boolean }).ok)).toBe(true);
    expect([a.room.hand.phase, b.room.hand.phase]).toEqual(["hand-complete", "hand-complete"]);
    expect([chips(a.room), chips(b.room)]).toEqual([15_000, 15_000]);
    forgetBots(a.room.id);
    forgetBots(b.room.id);
  });

  it("answers run it once or twice, and the runout plays out", async () => {
    const { room, hostId } = table({ bots: 1 });
    room.settings.runItTwiceEnabled = true;
    deal(room);
    await vi.advanceTimersByTimeAsync(10);
    const botId = room.players.find((p) => p.bot)!.id;
    act(room, hostId, { action: "all-in" });
    // Called for the bot here, before its own pause is up.
    act(room, botId, { action: "call" });
    expect(room.hand.runItDecision?.eligiblePlayerIds).toEqual(expect.arrayContaining([hostId, botId]));
    expect(chooseRunIt(room, hostId, "twice").ok).toBe(true);
    void broadcastRoomState(io, room.id);
    scheduleHandFlowTimer(io, room.id);
    // Answered well before the 10 seconds a person gets.
    await vi.advanceTimersByTimeAsync(5000);
    expect(room.hand.runItDecision).toBeNull();
    expect(vi.mocked(chooseRunIt).mock.calls.some((c) => c[1] === botId)).toBe(true);
    await vi.advanceTimersByTimeAsync(40_000);
    expect(room.hand.phase).toBe("hand-complete");
    expect(chips(room)).toBe(10_000);
    forgetBots(room.id);
  });

  it("keeps going round a person who drops, and deals no more until they're back", async () => {
    const { room, hostId } = table({ bots: 2, turnSeconds: 5, autoDeal: true });
    deal(room);
    await vi.advanceTimersByTimeAsync(10);
    const host = room.players.find((p) => p.id === hostId)!;
    host.connectionStatus = "disconnected";
    void broadcastRoomState(io, room.id);
    const hand = room.hand.handNumber;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(room.hand.phase).toBe("hand-complete");
    expect(room.hand.handNumber).toBe(hand);
    expect(getStartHandError(room.players)).toBe("Waiting for all seated players to reconnect.");
    expect(movesBy(room).every((m) => m.result.ok)).toBe(true);
    // Back again: auto-deal carries on.
    host.connectionStatus = "connected";
    void broadcastRoomState(io, room.id);
    await vi.advanceTimersByTimeAsync(8_000);
    expect(room.hand.handNumber).toBe(hand + 1);
    forgetBots(room.id);
  });

  it("plays a long auto-dealt session with a person and three AI players without a stall", async () => {
    const { room, hostId } = table({ bots: 3, turnSeconds: 15, autoDeal: true });
    let total = chips(room);
    deal(room);
    let shoves = 0;
    const started = room.hand.handNumber;
    for (let tick = 0; tick < 4 * 60 * 30 && room.hand.handNumber < started + 30; tick++) {
      await vi.advanceTimersByTimeAsync(250);
      const decision = room.hand.runItDecision;
      if (decision?.eligiblePlayerIds.includes(hostId) && !decision.choices[hostId]) {
        chooseRunIt(room, hostId, tick % 2 ? "twice" : "once");
        void broadcastRoomState(io, room.id);
        scheduleHandFlowTimer(io, room.id);
      }
      if (room.hand.activePlayerId === hostId) {
        const me = room.players.find((p) => p.id === hostId)!;
        const owed = room.hand.currentBetAmount - me.currentBet;
        // Mostly calls, now and then all in, to bring on all-ins and side pots.
        const action: ActionRequest = tick % 11 === 0 ? { action: "all-in" } : owed > 0 ? { action: "call" } : { action: "check" };
        if (action.action === "all-in") shoves++;
        act(room, hostId, action);
      }
      if (room.status !== "in-hand") expect(chips(room)).toBe(total);
      // Out of chips between hands: buy back in, as a person would (with
      // nobody playing, the AI players wouldn't deal on their own).
      const me = room.players.find((p) => p.id === hostId)!;
      if (room.status !== "in-hand" && me.chips === 0 && !room.buyInRequests.some((r) => r.status === "pending")) {
        requestBuyIn(room, hostId, 5000, "topup");
        resolveBuyInRequest(room, room.buyInRequests.at(-1)!.id, true);
        total += 5000;
        void broadcastRoomState(io, room.id);
      }
      if (room.status !== "in-hand" && getStartHandError(room.players)) break;
    }
    // Hands kept coming, nobody's move was refused, nothing made or lost.
    expect(room.hand.handNumber - started).toBeGreaterThanOrEqual(10);
    expect(movesBy(room).length).toBeGreaterThan(20);
    expect(movesBy(room).every((m) => m.result.ok)).toBe(true);
    expect(shoves).toBeGreaterThan(0);
    forgetBots(room.id);
  }, 120_000);

  it("leaves tables without AI players exactly as they were", async () => {
    const { room, playerId: hostId } = createRoom("Host", { smallBlind: 25, bigBlind: 50 });
    requestBuyIn(room, hostId, 5000, "initial");
    resolveBuyInRequest(room, room.buyInRequests[0].id, true);
    const { playerId: bea } = joinRoom(room.id, "Bea");
    room.players.find((p) => p.id === bea)!.seat = 1;
    requestBuyIn(room, bea, 5000, "initial");
    resolveBuyInRequest(room, room.buyInRequests.at(-1)!.id, true);
    deal(room);
    await vi.advanceTimersByTimeAsync(10);
    const turn = room.hand.activePlayerId;
    await vi.advanceTimersByTimeAsync(20_000);
    // Nobody moved for anyone: the same person is still to act.
    expect(room.hand.activePlayerId).toBe(turn);
    expect(submitted().calls).toHaveLength(0);
    expect(tableNotes(room.id)).toBeUndefined();
  });
});
