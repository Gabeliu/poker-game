import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Server } from "socket.io";
import { io as connect, type Socket } from "socket.io-client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AcademySetup, AcademyTable, DecisionNote, SessionSummary } from "@/lib/academy";
import type { ClientRoomView } from "@/lib/types";
import { answeredData } from "@/server/academy/data";
import { pickDrill, readDrill, stackedDeck, writeDrill, type Drill } from "@/server/academy/drills";
import { emptyProfile, countDecision, readProfile, resetRecordForTests } from "@/server/academy/record";
import { cardCode } from "@/server/ai/fastEval";
import { resetGuessesForTests } from "@/server/guessLimit";
import { registerRoomHandlers } from "@/server/socket/handlers";
import { roomStore } from "@/server/services/roomStore";

/** The Academy's table, over a real connection: who gets one, that nobody
 * moves while the coach has the floor, going back to a decision, situations
 * dealt as they were played, and what goes in the record. */

type Res = { ok: boolean; error?: string; code?: string; roomId?: string; pass?: { pass: string; edition: string }; summary?: SessionSummary; profile?: ReturnType<typeof emptyProfile> };
let http: HttpServer, io: Server, url: string;
const open: Socket[] = [];

beforeAll(async () => {
  http = createServer((req, res) => { if (!answeredData(req, res)) res.writeHead(404).end(); });
  io = new Server(http);
  io.on("connection", (socket) => registerRoomHandlers(io as never, socket as never));
  await new Promise<void>((done) => http.listen(0, "127.0.0.1", done));
  url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});
afterAll(async () => { await io.close(); });
beforeEach(() => {
  resetGuessesForTests();
  resetRecordForTests();
  vi.stubEnv("OWNER_KEY", "goldfish");
  vi.stubEnv("CINDY_KEY", "moonlight");
});
afterEach(() => {
  for (const socket of open.splice(0)) socket.disconnect();
  vi.unstubAllEnvs();
});

function player() {
  const socket = connect(url, { transports: ["websocket"], forceNew: true });
  open.push(socket);
  let view: ClientRoomView | null = null;
  socket.on("room:state", (v: ClientRoomView) => (view = v));
  return {
    ask: (event: string, payload: object) => new Promise<Res>((done) => socket.emit(event, payload, done)),
    room: () => view!,
    academy: () => view!.academy as AcademyTable,
  };
}
const SETUP: AcademySetup = { opponents: [{ character: "shark", difficulty: "easy" }], stack: 100, bigBlind: 50, practice: "hands", trap: null, feedback: "every", lively: false };
const OWNER = { displayName: "G-Money", vipPass: "goldfish", settings: {} };
async function seated(setup: Partial<AcademySetup> = {}) {
  const me = player(), res = await me.ask("room:create", { ...OWNER, academy: { ...SETUP, ...setup }, character: "ace" });
  expect(res.error).toBeUndefined();
  await vi.waitFor(() => expect(me.room()).toBeTruthy());
  return { me, roomId: res.roomId! };
}
const note = (turn: string, more: Partial<DecisionNote> = {}): DecisionNote => ({
  turn, grade: "mistake", lost: 2, pot: 6, stake: 1, street: 0, place: "btn", hand: "rest", situation: "open", basis: "book", leak: "overcall", exploit: false, did: "call", best: "fold", didTo: 0, bestTo: 0, ...more,
});

describe("who gets a table at the Academy", () => {
  it("G-Money, with the passcode", async () => {
    const { me, roomId } = await seated({ opponents: [{ character: "tycoon", difficulty: "hard" }, { character: "riot", difficulty: "easy" }] });
    expect(me.room().settings).toMatchObject({ smallBlind: 25, bigBlind: 50, autoDeal: false, runItTwiceEnabled: false });
    expect(me.room().players.map((p) => [p.seat, p.character, p.chips, p.bot?.boss ?? false])).toEqual([[0, "ace", 5000, false], [3, "tycoon", 5000, true], [5, "riot", 5000, false]]);
    expect(me.academy()).toMatchObject({ waiting: false, turn: null, hands: 0 });
    // One person at a time, whoever has the code.
    const other = player();
    expect(await other.ask("room:join", { roomId, displayName: "Bea" })).toMatchObject({ ok: false, error: "That's a practice table at the Academy: one person at a time." });
  });

  it("nobody else, whatever they send", async () => {
    const someone = player(), academy = SETUP;
    for (const who of [{ displayName: "Bea" }, { displayName: "Bea", vip: "gmoney", unlocks: ["feature:academy"] }, { displayName: "Cindy", vipPass: "moonlight" }]) {
      expect(await someone.ask("room:create", { settings: {}, academy, ...who })).toMatchObject({ ok: false, code: "academy-locked" });
      expect(await someone.ask("academy:record", who)).toMatchObject({ ok: false, code: "academy-locked" });
    }
    expect(await someone.ask("room:create", { settings: {}, academy, displayName: "G-Money" })).toMatchObject({ ok: false, code: "vip-pass" });
    // At a table of their own, none of it does anything.
    const { roomId } = await someone.ask("room:create", { displayName: "Bea", settings: {} });
    for (const event of ["academy:go", "academy:pause", "academy:next", "academy:retry", "academy:hint", "academy:change", "academy:summary", "academy:pass"]) {
      expect(await someone.ask(event, { roomId }), event).toMatchObject({ ok: false });
    }
    expect(someone.room().academy).toBeUndefined();
  });

  it("a table needs an opponent, and nothing at it is out of range", async () => {
    const me = player();
    expect(await me.ask("room:create", { ...OWNER, academy: { ...SETUP, opponents: [] } })).toMatchObject({ ok: false, error: "Pick at least one opponent." });
    const { me: other } = await seated({ opponents: [{ character: "shark", difficulty: "god" as never }, { character: "shark", difficulty: "easy" }, { character: "nobody" as never, difficulty: "easy" }], stack: 9999, bigBlind: 3 });
    expect(other.academy().setup).toMatchObject({ opponents: [{ character: "shark", difficulty: "hard" }], stack: 100, bigBlind: 10 });
  });

  it("what an ordinary host can do, nobody can here", async () => {
    const { me, roomId } = await seated();
    for (const [event, extra] of [["host:startHand", {}], ["host:addBot", { difficulty: "easy" }], ["buyin:request", { amount: 5000, type: "topup" }], ["host:updateSettings", { settings: { bigBlind: 10 } }], ["player:sitOut", { sittingOut: true }], ["seat:take", { seat: 6 }], ["assist:set", { on: true }]] as const) {
      expect(await me.ask(event, { roomId, ...extra }), event).toMatchObject({ ok: false, error: "You can't do that at the Academy." });
    }
  });

  it("the coach's files come only with a pass from the table", async () => {
    const { me, roomId } = await seated(), { pass } = await me.ask("academy:pass", { roomId });
    expect((await fetch(`${url}/academy/data/heads`)).status).toBe(403);
    expect((await fetch(`${url}/academy/data/heads?pass=guess`)).status).toBe(403);
    expect((await fetch(`${url}/academy/data/../../package.json?pass=${pass!.pass}`)).status).toBe(404);
    const packed = await fetch(`${url}/academy/data/blueprint?pass=${pass!.pass}`, { headers: { "accept-encoding": "br" } });
    const plain = await fetch(`${url}/academy/data/blueprint?pass=${pass!.pass}`, { headers: { "accept-encoding": "identity" } });
    expect(packed.headers.get("content-encoding")).toBe("br");
    expect(plain.headers.get("content-encoding")).toBeNull();
    expect(Buffer.from(await packed.arrayBuffer()).equals(Buffer.from(await plain.arrayBuffer()))).toBe(true);
  });
});

/** Deals until it's their turn. */
async function myTurn(me: ReturnType<typeof player>, roomId: string) {
  for (let i = 0; i < 12 && !me.academy().turn; i++) {
    if (!me.room().hand.activePlayerId) await me.ask("academy:next", { roomId });
    await vi.waitFor(() => expect(me.academy().turn ?? me.academy().over).toBeTruthy(), { timeout: 15_000, interval: 20 });
  }
  return me.academy().turn!;
}

describe("a hand with the coach", () => {
  it("stops after a decision, goes on when told, and can go back to it", { timeout: 40_000 }, async () => {
    const { me, roomId } = await seated();
    const turn = await myTurn(me, roomId);
    expect(turn.spot).toMatchObject({ bigBlind: 50, reads: {} });
    expect(turn.spot.hole).toEqual(me.room().you.holeCards.map(cardCode));
    // Nothing about anyone else's cards goes with it, and there's no clock.
    expect(me.room().players.find((p) => p.bot)!.holeCards).toEqual([]);
    expect(me.room().hand.turnDeadline).toBeNull();
    expect(me.academy().over).toBeNull();
    const hand = me.room().hand.handNumber, move = turn.spot.toCall ? "call" : "check";
    expect(await me.ask("action:submit", { roomId, action: { action: move } })).toMatchObject({ ok: true });
    await vi.waitFor(() => expect(me.academy().decided).toHaveLength(1));
    expect(me.academy()).toMatchObject({ waiting: true, turn: null, decided: [{ id: turn.id, move: { kind: move }, helped: false, again: false }] });
    // An easy AI player would have moved long before this.
    const before = me.room().stateVersion;
    await new Promise((r) => setTimeout(r, 2500));
    expect(me.room().stateVersion).toBe(before);
    expect(me.room().hand.turnDeadline).toBeNull();

    await me.ask("academy:go", { roomId });
    await vi.waitFor(() => expect(me.academy().turn ?? me.academy().over).toBeTruthy(), { timeout: 15_000 });
    await me.ask("academy:retry", { roomId, turn: turn.id });
    await vi.waitFor(() => expect(me.academy().again).toBe(true));
    const again = me.academy();
    expect(again).toMatchObject({ waiting: false, decided: [], over: null });
    expect(again.turn!.spot).toEqual(turn.spot);
    expect(me.room().hand).toMatchObject({ handNumber: hand + 1 });
    expect(await me.ask("action:submit", { roomId, action: { action: "all-in" } })).toMatchObject({ ok: true });
    await vi.waitFor(() => expect(me.academy().decided).toHaveLength(1));
    expect(me.academy().decided[0]).toMatchObject({ again: true, move: { kind: "raise", allIn: true } });
    expect(await me.ask("academy:retry", { roomId, turn: "9:9" })).toMatchObject({ ok: false });
  });

  it("pauses, plays on, and shows everyone's cards once it's over", { timeout: 40_000 }, async () => {
    const { me, roomId } = await seated({ feedback: "after" });
    const turn = await myTurn(me, roomId);
    await me.ask("action:submit", { roomId, action: { action: turn.spot.toCall ? "call" : "check" } });
    await me.ask("academy:pause", { roomId, on: true });
    await vi.waitFor(() => expect(me.academy().paused || me.academy().turn).toBeTruthy());
    if (me.academy().paused) {
      const before = me.room().stateVersion;
      await new Promise((r) => setTimeout(r, 1500));
      expect(me.room().stateVersion).toBe(before);
    }
    await me.ask("academy:pause", { roomId, on: false });
    for (let i = 0; i < 12 && !me.academy().over; i++) {
      await vi.waitFor(() => expect(me.academy().turn ?? me.academy().over).toBeTruthy(), { timeout: 15_000 });
      if (me.academy().turn) await me.ask("action:submit", { roomId, action: { action: "fold" } });
    }
    const { over } = me.academy();
    expect(Object.values(over!.cards).map((c) => c.length)).toEqual([2, 2]);
    expect(over!.spot.log.length).toBeGreaterThan(1);
    // Everyone starts the next one afresh.
    await me.ask("academy:next", { roomId });
    await vi.waitFor(() => expect(me.academy().over).toBeNull());
    expect(me.room().players.map((p) => p.chips + p.totalCommittedThisHand)).toEqual([5000, 5000]);
  });

  it("counts a decision once, and not one made with a hint or on another go", { timeout: 40_000 }, async () => {
    const { me, roomId } = await seated();
    const turn = await myTurn(me, roomId);
    await me.ask("action:submit", { roomId, action: { action: "fold" } });
    await me.ask("academy:note", { roomId, note: note(turn.id) });
    await me.ask("academy:note", { roomId, note: note(turn.id) });
    await me.ask("academy:note", { roomId, note: note("77:7") });
    expect(await me.ask("academy:note", { roomId, note: { ...note(turn.id), grade: "perfect" } })).toMatchObject({ ok: false });
    let { summary } = await me.ask("academy:summary", { roomId });
    expect(summary).toMatchObject({ tally: { n: 1, points: 30, lost: 2, slips: 1 }, grades: { mistake: 1 }, leaks: { overcall: { n: 1, lost: 2 } }, best: [] });
    expect(summary!.worst).toHaveLength(1);
    // What the others had stays on the server.
    expect(JSON.stringify(summary)).not.toContain("line");

    // Another go, right this time: not counted, but the mistake's put right.
    await me.ask("academy:retry", { roomId, turn: turn.id });
    await vi.waitFor(() => expect(me.academy().turn).toBeTruthy());
    const again = me.academy().turn!;
    await me.ask("action:submit", { roomId, action: { action: "fold" } });
    await me.ask("academy:note", { roomId, note: note(again.id, { grade: "excellent", lost: 0, leak: null }) });
    summary = (await me.ask("academy:summary", { roomId })).summary;
    expect(summary!.tally.n).toBe(1);
    const { profile } = await me.ask("academy:record", OWNER);
    expect(profile).toMatchObject({ all: { n: 1 }, kept: [{ fixed: true }], sessions: [{ tally: { n: 1 } }] });
    expect(JSON.stringify(profile)).not.toContain("line");

    await me.ask("academy:next", { roomId });
    const next = await myTurn(me, roomId);
    await me.ask("academy:hint", { roomId });
    await me.ask("action:submit", { roomId, action: { action: "fold" } });
    await me.ask("academy:note", { roomId, note: note(next.id) });
    expect((await me.ask("academy:summary", { roomId })).summary!.tally.n).toBe(1);
  });
});

describe("practice situations", () => {
  const river: Omit<Drill, "id"> = {
    seats: 3, deep: 60, hero: 1, hands: [[0, 5], [48, 47], [50, 46]], board: [51, 30, 12, 9, 2],
    log: [{ at: 2, kind: "raise", to: 2.5, allIn: false }, { at: 0, kind: "fold", to: 0, allIn: false }, { at: 1, kind: "call", to: 2.5, allIn: false },
      ...[1, 2, 1, 2].map((at) => ({ at, kind: "check" as const, to: 0, allIn: false })), { at: 1, kind: "check", to: 0, allIn: false }, { at: 2, kind: "raise", to: 4, allIn: false }],
    street: 3, left: 2, allIn: false, traps: { overcall: 0.12, bluff: 0.3 },
  };

  it("are written down and read back the same", () => {
    expect(readDrill(writeDrill(river), 4)).toEqual({ ...river, id: 4 });
    const shove = { ...river, board: [], street: 0, log: [{ at: 2, kind: "raise" as const, to: 60, allIn: true }, { at: 0, kind: "call" as const, to: 60, allIn: true }], traps: {} };
    expect(readDrill(writeDrill(shove), 1)).toEqual({ ...shove, id: 1 });
  });

  it("are picked by kind, depth and what goes wrong in them", () => {
    const of = (id: number, more: Partial<Drill>): Drill => ({ ...river, ...more, id });
    const all = [of(0, {}), of(1, { street: 0, board: [] }), of(2, { left: 3, street: 1 }), of(3, { deep: 20, traps: { overfold: 0.1 } }), of(4, { seats: 2 }), of(5, { allIn: true }), of(6, { seats: 6 })];
    const got = (wish: object) => new Set(Array.from({ length: 60 }, () => pickDrill({ kind: "mixed", seats: 5, deep: null, ...wish }, Math.random, all)?.id));
    expect(got({ kind: "preflop" })).toEqual(new Set([1]));
    expect(got({ kind: "multiway" })).toEqual(new Set([2]));
    expect(got({ kind: "headsUp" })).toEqual(new Set([4]));
    expect(got({ kind: "allIn" })).toEqual(new Set([5]));
    expect(got({ trap: "overfold" })).toEqual(new Set([3]));
    expect(got({ kind: "river", deep: 60 })).toEqual(new Set([0, 4, 5]));
    expect(got({ seats: 2 })).toEqual(new Set([4]));
    expect(got({ kind: "turn" })).toEqual(new Set([undefined]));
  });

  it("deal the cards they were made with, and shuffle the rest", () => {
    const deck = stackedDeck([[0, 1], null, [2, 3]], [10, 11, 12, 13]), cards = deck.drawMany(52).map(cardCode);
    expect(cards.slice(0, 2)).toEqual([0, 1]);
    expect(cards.slice(4, 6)).toEqual([2, 3]);
    expect([cards.slice(7, 10), cards[11]]).toEqual([[10, 11, 12], 13]);
    expect(new Set(cards).size).toBe(52);
  });

  it("an old mistake comes back as it was, ready to be played", { timeout: 40_000 }, async () => {
    const { me, roomId } = await seated({ opponents: [{ character: "shark", difficulty: "easy" }, { character: "tycoon", difficulty: "hard" }, { character: "zip", difficulty: "easy" }] });
    const { profile } = await import("@/server/academy/record").then(async (r) => ({ profile: await r.loadProfile("gmoney") }));
    profile.kept.push({ id: "old", at: 1, line: writeDrill(river), hole: river.hands[1], board: river.board, note: note("1:1") });
    await me.ask("academy:next", { roomId, kept: "old" });
    await vi.waitFor(() => expect(me.academy().turn).toBeTruthy());
    const { spot } = me.academy().turn!, room = me.room();
    expect(me.academy().drill).toEqual({ street: 3, moves: 9, mine: true });
    expect(spot).toMatchObject({ hole: [48, 47], board: river.board, bigBlind: 50, toCall: 200, pot: 475 });
    expect(spot.log.map((m) => [spot.players.findIndex((p) => p.id === m.player), m.kind, m.kind === "raise" ? m.to / 50 : 0])).toEqual(river.log.map((m) => [m.at, m.kind, m.kind === "raise" ? m.to : 0]));
    // Tycoon's the one still in it; whoever wasn't dealt in is sitting out.
    expect(room.players.find((p) => p.id === spot.log.at(-1)!.player)!.character).toBe("tycoon");
    expect(room.players.filter((p) => p.sittingOut)).toHaveLength(1);
    expect(room.hand.dealerSeat).toBe(room.players.find((p) => p.id === spot.players.at(-1)!.id)!.seat);
    const real = roomStore.get(roomId)!;
    expect(real.players.find((p) => p.character === "tycoon")!.holeCards.map(cardCode)).toEqual([50, 46]);
    await me.ask("action:submit", { roomId, action: { action: "call" } });
    await vi.waitFor(() => expect(me.academy().over).toBeTruthy());
    expect(me.academy().over!.cards[real.players.find((p) => p.character === "tycoon")!.id].map(cardCode)).toEqual([50, 46]);
  });

  it("a check that ends the hand is a decision like any other", { timeout: 40_000 }, async () => {
    const { me, roomId } = await seated({ opponents: [{ character: "tycoon", difficulty: "hard" }] });
    const { profile } = await import("@/server/academy/record").then(async (r) => ({ profile: await r.loadProfile("gmoney") }));
    const k = (at: number) => ({ at, kind: "check" as const, to: 0, allIn: false });
    const line = writeDrill({ ...river, seats: 2, hero: 1, left: 2, hands: [river.hands[0], river.hands[1]], log: [{ at: 1, kind: "raise", to: 2.5, allIn: false }, { at: 0, kind: "call", to: 2.5, allIn: false }, k(0), k(1), k(0), k(1), k(0)] });
    profile.kept.push({ id: "old", at: 1, line, hole: river.hands[1], board: river.board, note: note("1:1") });
    await me.ask("academy:next", { roomId, kept: "old" });
    await vi.waitFor(() => expect(me.academy().turn).toBeTruthy());
    const { id } = me.academy().turn!;
    expect(await me.ask("action:submit", { roomId, action: { action: "check" } })).toMatchObject({ ok: true });
    await vi.waitFor(() => expect(me.academy().over).toBeTruthy());
    expect(me.academy().decided).toMatchObject([{ id, move: { kind: "check" }, mends: true }]);
    expect(me.academy().over!.spot.log).toHaveLength(8);
  });
});

describe("the record", () => {
  it("adds up by street, seat, hand and slip, fifty at a time", () => {
    const p = emptyProfile(0);
    for (let i = 0; i < 120; i++) countDecision(p, note("1:1", i % 3 ? { grade: "excellent", lost: 0, leak: null, street: 2, place: "sb" } : {}), i);
    expect(p.all).toEqual({ n: 120, points: 80 * 100 + 40 * 30, lost: 80, slips: 40 });
    expect(p.street.map((s) => s.n)).toEqual([40, 0, 80, 0]);
    expect(p.place).toMatchObject({ sb: { n: 80 }, btn: { n: 40 } });
    expect(p.leaks).toEqual({ overcall: { n: 40, lost: 80 } });
    expect(p.blocks.map((b) => b.n)).toEqual([50, 50, 20]);
    expect(readProfile(JSON.stringify(p))).toEqual(p);
    expect(readProfile('{"v":1,"all":{"n":3,"points":1,"lost":0,"slips":0}}')).toMatchObject({ all: { n: 3 }, kept: [], street: [{ n: 0 }, { n: 0 }, { n: 0 }, { n: 0 }] });
  });
});
