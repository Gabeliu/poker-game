import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Player, RoomState } from "@/lib/types";
import { Deck } from "@/server/engine/deck";
import { startHand, submitAction } from "@/server/engine/handEngine";
import { logFinishedHand, logVisit, readPlayLog, resetPlayLogForTests } from "@/server/services/playLog";

function makePlayer(id: string, seat: number | null, opts: Partial<Player> = {}): Player {
  return {
    id, displayName: id, isHost: seat === 0, connectionStatus: "connected", chips: 1000, seat: seat as Player["seat"],
    hasBoughtIn: true, sittingOut: false, handStatus: "waiting", currentBet: 0, totalCommittedThisHand: 0,
    hasActedThisStreet: false, holeCards: [], holeCardsRevealed: false, handHistory: [], ...opts,
  };
}

function makeRoom(players: Player[]): RoomState {
  return {
    id: "LOG001", createdAt: Date.now(), hostPlayerId: players[0].id,
    settings: {
      roomName: "Friday", smallBlind: 5, bigBlind: 10, minBuyIn: null, maxBuyIn: null, allowAdditionalBuyIns: true,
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

/** Lets the fire-and-forget writes land. */
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("the owner's player log", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    resetPlayLogForTests();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("records who opened and joined tables, by name, ignoring capitals and spacing", async () => {
    const room = makeRoom([makePlayer("p1", 0, { displayName: "G-Money", character: "ace" }), makePlayer("p2", 1, { displayName: "Bea" })]);
    logVisit(room, "p1", true);
    logVisit(room, "p2", false);
    room.players[0].displayName = "g-money ";
    logVisit(room, "p1", false);
    await settle();
    const log = await readPlayLog();
    expect(log.storage).toBe("memory");
    expect(log.players.map((p) => [p.name, p.tables])).toEqual([["g-money ", 2], ["Bea", 1]]);
    expect(log.players[0].character).toBe("ace");
    expect(log.players[0].lastTable).toBe("Friday (LOG001)");
    expect(log.recent.map((a) => [a.name, a.what])).toEqual([["g-money ", "joined"], ["Bea", "joined"], ["G-Money", "opened"]]);
  });

  it("counts a finished hand once for everyone dealt in, with what they won or lost", async () => {
    const room = makeRoom([makePlayer("a", 0), makePlayer("b", 1), makePlayer("c", null)]);
    const deck = new Deck();
    startHand(room, deck);
    const first = room.hand.activePlayerId!;
    expect(submitAction(room, deck, first, { action: "fold" }).ok).toBe(true);
    expect(room.hand.phase).toBe("hand-complete");
    logFinishedHand(room);
    logFinishedHand(room);
    await settle();
    const log = await readPlayLog();
    const byName = Object.fromEntries(log.players.map((p) => [p.name, p]));
    expect(byName.a.hands).toBe(1);
    expect(byName.b.hands).toBe(1);
    expect(byName.c).toBeUndefined();
    expect(byName.a.net + byName.b.net).toBe(0);
    expect(byName[first].net).toBeLessThan(0);
  });

  it("writes to Upstash when its keys are set, and never lets a failure reach the game", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://example.upstash.io/");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "secret");
    const calls: { url: string; auth: string; body: (string | number)[][] }[] = [];
    let fail = false;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as (string | number)[][];
      calls.push({ url, auth: String((init.headers as Record<string, string>).authorization), body });
      if (fail) return new Response("down", { status: 500 });
      const reads = ["ZREVRANGE", "LRANGE", "HGETALL"];
      return new Response(JSON.stringify(body.map((c) => ({ result: reads.includes(String(c[0])) ? [] : 1 }))), { status: 200 });
    }));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    logVisit(makeRoom([makePlayer("p1", 0, { displayName: "Bea" })]), "p1", true);
    await settle();
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://example.upstash.io/pipeline");
    expect(calls[0].auth).toBe("Bearer secret");
    expect(calls[0].body).toContainEqual(["HINCRBY", "felt:player:bea", "tables", 1]);
    expect(calls[0].body).toContainEqual(["ZADD", "felt:players", expect.any(Number), "bea"]);
    expect((await readPlayLog()).storage).toBe("upstash");
    // Down: nothing thrown, one warning however many writes fail.
    fail = true;
    expect(() => logVisit(makeRoom([makePlayer("p1", 0)]), "p1", false)).not.toThrow();
    logVisit(makeRoom([makePlayer("p1", 0)]), "p1", false);
    await new Promise((r) => setTimeout(r, 20));
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
