import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Player, RoomState } from "@/lib/types";
import { Deck } from "@/server/engine/deck";
import { startHand, submitAction } from "@/server/engine/handEngine";
import { forgetRoom, logArrived, logFinishedHand, logLeft, logVisit, readPlayLog, resetPlayLogForTests } from "@/server/services/playLog";
import type { Connection } from "@/server/connection";

const HOME: Connection = { ip: "203.0.113.7", country: "CA", timeZone: "America/Toronto", device: "iPhone", browser: "Safari", language: "en-CA", from: "" };
const DAY = 24 * 60 * 60 * 1000;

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
    vi.useRealTimers();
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

  it("keeps where someone played from, the same place once, and forgets it after 30 days", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const room = makeRoom([makePlayer("p1", 0, { displayName: "Bea" })]);
    logArrived(room, "p1", HOME);
    vi.advanceTimersByTime(DAY);
    logArrived(room, "p1", { ...HOME, ip: "198.51.100.4" });
    vi.advanceTimersByTime(DAY);
    logArrived(room, "p1", { ...HOME });
    const places = async () => (await readPlayLog()).players[0].places.map((p) => [p.ip, p.at]);
    expect(await places()).toEqual([["203.0.113.7", 1_000_000 + 2 * DAY], ["198.51.100.4", 1_000_000 + DAY]]);
    vi.advanceTimersByTime(29 * DAY);
    expect(await places()).toEqual([["203.0.113.7", 1_000_000 + 2 * DAY]]);
    vi.advanceTimersByTime(DAY);
    expect(await places()).toEqual([]);
    // Moving around a lot only keeps the latest few.
    for (let i = 0; i < 9; i++) logArrived(room, "p1", { ...HOME, ip: `198.51.100.${i}` });
    expect((await places()).map(([ip]) => ip)).toEqual([8, 7, 6, 5, 4].map((i) => `198.51.100.${i}`));
  });

  it("says who's at a table now and adds up their time, whether or not a hand finishes", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const room = makeRoom([makePlayer("a", 0), makePlayer("b", 1)]);
    logArrived(room, "a", HOME);
    logArrived(room, "b", HOME);
    expect((await readPlayLog()).now).toEqual([{ name: "a", table: "Friday (LOG001)", seconds: 0 }, { name: "b", table: "Friday (LOG001)", seconds: 0 }]);
    vi.advanceTimersByTime(60_000);
    const deck = new Deck();
    startHand(room, deck);
    submitAction(room, deck, room.hand.activePlayerId!, { action: "fold" });
    logFinishedHand(room);
    const seconds = async () => Object.fromEntries((await readPlayLog()).players.map((p) => [p.name, p.seconds]));
    expect(await seconds()).toEqual({ a: 60, b: 60 });
    vi.advanceTimersByTime(30_000);
    logLeft(room.id, "a");
    logLeft(room.id, "a"); // a second goodbye adds nothing
    vi.advanceTimersByTime(30_000);
    expect(await seconds()).toEqual({ a: 90, b: 60 });
    expect((await readPlayLog()).now.map((n) => [n.name, n.seconds])).toEqual([["b", 60]]);
    // A second tab, or a blip, doesn't start the clock again.
    logArrived(room, "b", HOME);
    logLeft(room.id, "b");
    expect(await seconds()).toEqual({ a: 90, b: 120 });
    logArrived(room, "b", HOME);
    forgetRoom(room.id);
    expect((await readPlayLog()).now).toEqual([]);
  });

  it("stores places in Upstash so they expire on their own, and reads them back", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://example.upstash.io");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "secret");
    const sent: (string | number)[][] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as (string | number)[][];
      sent.push(...body);
      const answer: Record<string, unknown> = {
        ZREVRANGE: ["bea", "old"], LRANGE: [],
        ZRANGE: [JSON.stringify(HOME), String(Date.now() - DAY), JSON.stringify({ ...HOME, ip: "198.51.100.4" }), String(Date.now() - 31 * DAY), "not json", "5"],
      };
      return new Response(JSON.stringify(body.map((c) => ({
        // Anyone logged before this was added has no seconds and no places.
        result: c[0] === "HGETALL" ? (c[1] === "felt:player:bea" ? ["name", "Bea", "seconds", "75"] : ["name", "Old"])
          : c[1] === "felt:places:old" ? [] : answer[String(c[0])] ?? 1,
      }))), { status: 200 });
    }));
    logArrived(makeRoom([makePlayer("p1", 0, { displayName: "Bea" })]), "p1", HOME);
    await settle();
    expect(sent).toContainEqual(["ZADD", "felt:places:bea", expect.any(Number), JSON.stringify(HOME)]);
    expect(sent).toContainEqual(["EXPIRE", "felt:places:bea", 30 * 24 * 60 * 60]);
    const { players } = await readPlayLog();
    expect(players.map((p) => [p.name, p.seconds, p.places.map((x) => x.ip)])).toEqual([["Bea", 75, ["203.0.113.7"]], ["Old", 0, []]]);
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
