import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Server } from "socket.io";
import { io as connect, type Socket } from "socket.io-client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { BOSS, STAGES } from "@/lib/backRoom";
import { CHARACTERS, PREMIUM_IDS, REGULARS, isRegular } from "@/lib/characters";
import { ENTITLEMENTS, canPlay, isLocked } from "@/lib/entitlements";
import type { ClientRoomView } from "@/lib/types";
import { addBot } from "@/server/ai/botService";
import { unlocksFor } from "@/server/entitlements";
import { resetGuessesForTests } from "@/server/guessLimit";
import { createRoom, setPlayerCharacter } from "@/server/services/roomService";
import { roomStore } from "@/server/services/roomStore";
import { registerRoomHandlers } from "@/server/socket/handlers";

/**
 * Tycoon is G-Money's alone, and it's the server that says so. These talk to
 * it over a real connection and send what someone trying their luck would:
 * the page and its lock are out of the way here.
 */

type Res = { ok: boolean; error?: string; code?: string; roomId?: string; playerId?: string; unlocks?: string[] };

let http: HttpServer;
let io: Server;
let url: string;
const open: Socket[] = [];

beforeAll(async () => {
  http = createServer();
  io = new Server(http);
  io.on("connection", (socket) => registerRoomHandlers(io as never, socket as never));
  await new Promise<void>((done) => http.listen(0, "127.0.0.1", done));
  url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await io.close();
});
beforeEach(() => {
  resetGuessesForTests();
  vi.stubEnv("OWNER_KEY", "goldfish");
  vi.stubEnv("CINDY_KEY", "moonlight");
});
afterEach(() => {
  for (const socket of open.splice(0)) socket.disconnect();
  vi.unstubAllEnvs();
});

/** A player's connection: `ask` sends an event, `room` is what they last saw. */
function player() {
  const socket = connect(url, { transports: ["websocket"], forceNew: true });
  open.push(socket);
  let view: ClientRoomView | null = null;
  socket.on("room:state", (v: ClientRoomView) => (view = v));
  return {
    socket,
    ask: (event: string, payload: object) => new Promise<Res>((done) => socket.emit(event, payload, done)),
    room: () => view,
    me: () => view?.players.find((p) => p.id === view?.you.playerId),
  };
}
type Someone = ReturnType<typeof player>;
const opened = async (who: Someone, extra: object) => (await who.ask("room:create", { displayName: "Bea", settings: {}, ...extra })) as Required<Res>;

describe("who can play Tycoon", () => {
  it("G-Money can, once the passcode's been checked: opening, joining, or changing at the table", async () => {
    const boss = player();
    const { roomId } = await opened(boss, { displayName: "g-money", vipPass: "goldfish", character: "tycoon" });
    await vi.waitFor(() => expect(boss.me()?.character).toBe("tycoon"));
    expect(boss.room()?.you.unlocks).toEqual(["character:tycoon", "character:kraken", "feature:assistant", "feature:back-room", "feature:academy"]);

    const host = player();
    const theirs = await opened(host, {});
    const guest = player();
    expect(await guest.ask("room:join", { roomId: theirs.roomId, displayName: "G-Money", vipPass: "goldfish", character: "tycoon" })).toMatchObject({ ok: true });
    await vi.waitFor(() => expect(guest.me()?.character).toBe("tycoon"));
    expect(await guest.ask("player:setCharacter", { roomId: theirs.roomId, character: "ace" })).toMatchObject({ ok: true });
    await new Promise((r) => setTimeout(r, 450)); // changes are spaced out
    expect(await guest.ask("player:setCharacter", { roomId: theirs.roomId, character: "tycoon" })).toMatchObject({ ok: true });

    // Everyone sees who they are; only they see what they've unlocked.
    await vi.waitFor(() => expect(host.room()?.players.find((p) => p.vip)?.character).toBe("tycoon"));
    expect(host.room()?.you.unlocks ?? []).toEqual([]);
    expect(JSON.stringify(host.room())).not.toMatch(/character:tycoon|feature:/);
    expect(roomId).not.toBe(theirs.roomId);
  });

  it("nobody else can, whatever they send", async () => {
    const host = player();
    const { roomId } = await opened(host, { character: "tycoon", unlocks: ["character:tycoon"], vip: "gmoney" });
    await vi.waitFor(() => expect(host.me()).toBeTruthy());
    expect(host.me()?.character ?? null).toBeNull(); // in, without one
    expect(await host.ask("player:setCharacter", { roomId, character: "tycoon", unlocks: ["character:tycoon"], vip: "gmoney", vipPass: "goldfish" }))
      .toEqual({ ok: false, error: "Tycoon is a limited edition, and it isn't yours to play." });

    const joiner = player();
    await joiner.ask("room:join", { roomId, displayName: "G-Money 2", character: "tycoon" });
    await vi.waitFor(() => expect(joiner.me()).toBeTruthy());
    expect(joiner.me()?.character ?? null).toBeNull();

    // Cindy is special too, but it isn't hers.
    const cindy = player();
    await cindy.ask("room:join", { roomId, displayName: "Cindy", vipPass: "moonlight", character: "tycoon" });
    await vi.waitFor(() => expect(cindy.me()?.vip).toBe("cindy"));
    expect(cindy.me()?.character ?? null).toBeNull();
    expect(cindy.room()?.you.unlocks ?? []).toEqual([]);
  });

  it("the name alone gets nobody in, let alone Tycoon", async () => {
    for (const vipPass of [undefined, "", "wrong", "moonlight"]) {
      const who = player();
      expect(await who.ask("room:create", { displayName: "G-Money", settings: {}, character: "tycoon", vipPass })).toMatchObject({ ok: false, code: "vip-pass" });
    }
    const host = player();
    const { roomId } = await opened(host, {});
    const who = player();
    expect(await who.ask("room:join", { roomId, displayName: "G - MONEY", character: "tycoon" })).toMatchObject({ ok: false, code: "vip-pass" });
    // Nor by saying you're the G-Money who's already sitting there.
    const boss = player();
    await boss.ask("room:join", { roomId, displayName: "G-Money", vipPass: "goldfish", character: "tycoon" });
    expect((await who.ask("seatClaim:request", { roomId, displayName: "G-Money" })).ok).toBe(false);
    expect(await who.ask("seatClaim:request", { roomId, displayName: "G-Money", vipPass: "goldfish" })).toEqual({ ok: true });
  });

  it("with no passcode set, G-Money has it by name on a developer's own machine, and nobody on a live server", async () => {
    vi.stubEnv("OWNER_KEY", "");
    const who = player();
    const { roomId } = await opened(who, { displayName: "G-Money", character: "tycoon" });
    await vi.waitFor(() => expect(who.me()).toMatchObject({ vip: "gmoney", character: "tycoon" }));
    // It's still only G-Money's.
    const other = player();
    await other.ask("room:join", { roomId, displayName: "Bea", character: "tycoon" });
    await vi.waitFor(() => expect(other.me()).toBeTruthy());
    expect(other.me()?.character ?? null).toBeNull();
    expect((await other.ask("player:setCharacter", { roomId, character: "tycoon" })).ok).toBe(false);
    vi.stubEnv("NODE_ENV", "production");
    expect(await player().ask("room:create", { displayName: "G-Money", settings: {}, vipPass: "goldfish", character: "tycoon" })).toMatchObject({ ok: false, code: "vip-pass" });
  });

  it("the Back Room holds to it too, and has a full table for someone playing as Tycoon", async () => {
    const run = STAGES.findIndex((s) => s.id === "house");
    const boss = player();
    await boss.ask("room:create", { displayName: "G-Money", vipPass: "goldfish", settings: {}, run, character: "tycoon" });
    await vi.waitFor(() => expect(boss.me()?.character).toBe("tycoon"));
    expect(boss.room()!.players).toHaveLength(8);
    expect(new Set(boss.room()!.players.map((p) => p.seat)).size).toBe(8);

    // In the owner's own game there's one Tycoon at the table, and it's the owner.
    const across = player();
    await across.ask("room:create", { displayName: "G-Money", vipPass: "goldfish", settings: {}, run: STAGES.indexOf(BOSS), character: "tycoon" });
    await vi.waitFor(() => expect(across.room()?.players).toHaveLength(2));
    expect(across.me()?.character ?? null).toBeNull();
    expect(across.room()!.players.filter((p) => p.character === "tycoon").map((p) => Boolean(p.bot))).toEqual([true]);

    const bea = player();
    await bea.ask("room:create", { displayName: "Bea", settings: {}, run: 0, character: "tycoon" });
    await vi.waitFor(() => expect(bea.me()).toBeTruthy());
    expect(bea.me()?.character ?? null).toBeNull();
  });

  it("coming back to the seat keeps it, and takes the passcode again", async () => {
    const boss = player();
    const made = (await opened(boss, { displayName: "G-Money", vipPass: "goldfish", character: "tycoon" })) as Res & { playerToken: string };
    boss.socket.disconnect();
    const back = player();
    expect(await back.ask("room:join", { roomId: made.roomId, displayName: "G-Money", vipPass: "goldfish", playerToken: made.playerToken })).toMatchObject({ ok: true, playerId: made.playerId });
    await vi.waitFor(() => expect(back.me()?.character).toBe("tycoon"));
    expect(back.room()?.you.unlocks).toEqual(["character:tycoon", "character:kraken", "feature:assistant", "feature:back-room", "feature:academy"]);
  });
});

describe("premium characters in general", () => {
  it("are apart from the Regulars: never an AI player at a table, and in the Back Room only as its owner", () => {
    expect(PREMIUM_IDS).toEqual(["tycoon"]);
    expect(REGULARS).toHaveLength(8);
    expect(CHARACTERS).toHaveLength(10);
    expect(PREMIUM_IDS.some(isRegular)).toBe(false);
    expect(STAGES.filter((s) => (PREMIUM_IDS as readonly string[]).includes(s.id))).toEqual([BOSS]);
    const { room } = createRoom("Host", { maxPlayers: 9 });
    expect(() => addBot(room, { difficulty: "easy", character: "tycoon" })).toThrow();
    for (let i = 0; i < 7; i++) expect(isRegular(addBot(room, { difficulty: "easy" }).character)).toBe(true);
    roomStore.delete(room.id);
  });

  it("are locked for anyone without them, and the Regulars for no one", () => {
    for (const c of REGULARS) expect([isLocked(c.id, []), canPlay(c.id, null)]).toEqual([false, true]);
    expect(isLocked("tycoon", undefined)).toBe(true);
    expect(isLocked("tycoon", ["character:tycoon"])).toBe(false);
    expect(canPlay("tycoon", ["character:tycoon"])).toBe(true);
    expect(canPlay("nobody", ["character:tycoon"])).toBe(false);
  });

  it("any way of owning one unlocks it, and one that fails unlocks nothing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const who = { vip: null };
    // A shop, one day: looked up somewhere, so it answers later.
    const bought = async () => ["character:tycoon"] as const;
    expect(await unlocksFor(who, [() => [], bought, bought])).toEqual(["character:tycoon"]);
    expect(await unlocksFor(who, [async () => { throw new Error("shop's shut"); }, bought])).toEqual(["character:tycoon"]);
    expect(await unlocksFor(who, [() => { throw new Error("shop's shut"); }])).toEqual([]);
    expect(await unlocksFor(who, [() => ["character:nobody"] as never])).toEqual([]);
    expect(await unlocksFor({ vip: "gmoney" })).toEqual(ENTITLEMENTS);
    expect(await unlocksFor({ vip: "cindy" })).toEqual([]);
    expect(await unlocksFor(who)).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it("changes nothing but the look: the seat's chips, cards and turn are the same", () => {
    const seat = (unlocks?: ["character:tycoon"]) => {
      const { room, playerId } = createRoom("Host", {});
      const p = room.players.find((x) => x.id === playerId)!;
      if (unlocks) p.unlocks = unlocks;
      const before = JSON.stringify({ ...p, character: null, pendingCharacter: undefined });
      setPlayerCharacter(room, playerId, unlocks ? "tycoon" : "ace");
      const after = JSON.stringify({ ...p, character: null, pendingCharacter: undefined });
      roomStore.delete(room.id);
      return before === after;
    };
    expect([seat(), seat(["character:tycoon"])]).toEqual([true, true]);
  });
});

describe("the Kraken, won by beating everyone in the Back Room", () => {
  const wins = (n: number) => ({ best: Object.fromEntries(STAGES.slice(0, n).map((s) => [s.id, 12])), losses: {} });

  it("comes with every game won, and not one sooner", async () => {
    expect(await unlocksFor({ vip: null, wins: wins(STAGES.length) })).toEqual(["character:kraken"]);
    expect(await unlocksFor({ vip: null, wins: wins(STAGES.length - 1) })).toEqual([]);
    for (const junk of [undefined, null, "all of them", 10, [], { best: "zip" }, { best: { nobody: 1 } }]) {
      expect(await unlocksFor({ vip: null, wins: junk })).toEqual([]);
    }
    expect([isLocked("kraken", []), isLocked("kraken", ["character:tycoon"]), isLocked("kraken", ["character:kraken"])]).toEqual([true, true, false]);
  });

  it("can be played at a table by whoever has won it, and only them", async () => {
    const host = player();
    const { roomId } = await opened(host, { character: "kraken", wins: wins(STAGES.length) });
    await vi.waitFor(() => expect(host.me()?.character).toBe("kraken"));
    expect(host.room()?.you.unlocks).toEqual(["character:kraken"]);

    const guest = player();
    await guest.ask("room:join", { roomId, displayName: "Ana", character: "kraken", wins: wins(3) });
    await vi.waitFor(() => expect(guest.me()).toBeTruthy());
    expect(guest.me()?.character ?? null).toBeNull();
    expect(await guest.ask("player:setCharacter", { roomId, character: "kraken" })).toMatchObject({ ok: false, error: expect.stringContaining("Back Room") });
  });

  it("is never dealt in as an AI player, or as somebody's opponent", () => {
    expect(REGULARS.map((c) => c.id)).not.toContain("kraken");
    expect(STAGES.map((s) => s.id)).not.toContain("kraken");
    const { room } = createRoom("Host", { maxPlayers: 9 });
    expect(() => addBot(room, { difficulty: "easy", character: "kraken" })).toThrow();
    roomStore.delete(room.id);
  });
});
