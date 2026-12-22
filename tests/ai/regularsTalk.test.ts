import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Server } from "socket.io";
import { BANTER_KINDS, banterCount, banterText, type Banter } from "@/lib/banter";
import { CHARACTER_IDS, type CharacterId } from "@/lib/characters";
import type { TableThrow, ThrowItem } from "@/lib/club";
import type { RoomState } from "@/lib/types";
import { createRoom, updateSettings } from "@/server/services/roomService";
import { requestBuyIn, resolveBuyInRequest } from "@/server/services/buyInService";
import { throwAt } from "@/server/services/clubService";
import { roomStore } from "@/server/services/roomStore";
import { addBot } from "@/server/ai/botService";
import { feelResult, feelThrow, moodOf, moodedPersonality } from "@/server/ai/moods";
import { PERSONALITIES } from "@/server/ai/personalities";
import { broadcastRoomState } from "@/server/socket/broadcast";
import { forgetBots, startBotDriver } from "@/server/socket/botDriver";
import { onThrown } from "@/server/socket/regularsTalk";

/** What the table was sent on its own, outside the room's state. */
let lines: Banter[] = [];
let throws: TableThrow[] = [];
const io = {
  in: () => ({ fetchSockets: async () => [] }),
  to: () => ({
    emit: (event: string, payload: { line?: Banter; throws?: TableThrow[] }) => {
      if (event === "club:banter") lines.push(payload.line!);
      if (event === "club:thrown") throws.push(...payload.throws!);
    },
  }),
} as unknown as Server;

const rooms: RoomState[] = [];
function table(...cast: CharacterId[]) {
  const { room, playerId: hostId } = createRoom("Host", { smallBlind: 25, bigBlind: 50 });
  requestBuyIn(room, hostId, 5000, "initial");
  resolveBuyInRequest(room, room.buyInRequests[0].id, true);
  const bots = cast.map((character) => addBot(room, { difficulty: "medium", character }).id);
  rooms.push(room);
  return { room, hostId, bots };
}
/** What the club:throw handler does. */
function hit(room: RoomState, from: string, to: string, item: ThrowItem) {
  const thrown = throwAt(room, from, to, item);
  if (thrown) onThrown(io, room, thrown);
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-22T20:00:00Z") });
  lines = [];
  throws = [];
  startBotDriver();
});
afterEach(() => {
  for (const room of rooms.splice(0)) {
    forgetBots(room.id);
    roomStore.delete(room.id);
  }
  vi.useRealTimers();
});

describe("what the Regulars say", () => {
  it("has a line for every Regular and every occasion, in both languages, short enough for a bubble", () => {
    for (const character of CHARACTER_IDS) for (const kind of BANTER_KINDS) {
      expect(banterCount(character, kind), `${character} ${kind}`).toBeGreaterThanOrEqual(2);
      for (let n = 0; n < banterCount(character, kind); n++) {
        const en = banterText({ character, kind, n }, "en");
        const zh = banterText({ character, kind, n }, "zh");
        expect(en.length, en).toBeGreaterThan(1);
        expect(en.length, en).toBeLessThanOrEqual(48);
        expect(zh, en).toMatch(/[\u4e00-\u9fff]/);
        expect(zh.length, zh).toBeLessThanOrEqual(24);
      }
    }
  });

  it("greets the table as it sits down, once", async () => {
    const { room, bots } = table("riot");
    void broadcastRoomState(io, room.id);
    await vi.advanceTimersByTimeAsync(3000);
    expect(lines.map((l) => [l.from, l.character, l.kind])).toEqual([[bots[0], "riot", "sit"]]);
    void broadcastRoomState(io, room.id);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(lines).toHaveLength(1);
  });

  it("answers what's thrown at it, and throws something back at whoever threw it", async () => {
    const { room, hostId, bots } = table("riot");
    void broadcastRoomState(io, room.id);
    await vi.advanceTimersByTimeAsync(8000);
    lines = [];
    for (let i = 0; i < 6; i++) {
      hit(room, hostId, bots[0], "tomato");
      await vi.advanceTimersByTimeAsync(2500);
    }
    await vi.advanceTimersByTimeAsync(6000);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.every((l) => l.from === bots[0])).toBe(true);
    const back = throws.filter((t) => t.from === bots[0]);
    expect(back.length).toBeGreaterThan(0);
    expect(back.every((t) => t.to === hostId)).toBe(true);
  });

  it("two of them never get stuck throwing at each other", async () => {
    const { room, hostId, bots } = table("riot", "gremlin");
    void broadcastRoomState(io, room.id);
    for (let i = 0; i < 4; i++) hit(room, hostId, bots[i % 2], "fish");
    await vi.advanceTimersByTimeAsync(10_000);
    const settled = throws.length;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(throws.length).toBe(settled);
  });

  it("the host can have them keep it to themselves", async () => {
    const { room, hostId, bots } = table("riot");
    expect(room.settings.botTalk).toBe(true);
    updateSettings(room, { botTalk: false });
    void broadcastRoomState(io, room.id);
    for (let i = 0; i < 5; i++) hit(room, hostId, bots[0], "tomato");
    await vi.advanceTimersByTimeAsync(20_000);
    expect(lines).toEqual([]);
    expect(throws).toEqual([]);
  });

  it("stays out of the chat and the room's state", async () => {
    const { room, hostId, bots } = table("gremlin");
    void broadcastRoomState(io, room.id);
    await vi.advanceTimersByTimeAsync(3000);
    const chat = room.chatMessages.length;
    hit(room, hostId, bots[0], "rose");
    await vi.advanceTimersByTimeAsync(5000);
    expect(lines.length).toBeGreaterThan(0);
    expect(room.chatMessages.length).toBe(chat);
    expect(JSON.stringify(room)).not.toContain(banterText(lines[0], "en"));
  });
});

describe("how the evening gets to them", () => {
  const nextHand = (room: RoomState) => (room.hand.handNumber += 1);

  it("a pile-on winds a hothead up over a couple of hands, not in one; a quiet one hardly minds", () => {
    const { room, bots } = table("riot", "ghost");
    const pelt = (id: string) => { for (let i = 0; i < 30; i++) feelThrow(room, id, "tomato"); };
    pelt(bots[0]);
    pelt(bots[1]);
    expect(moodOf(room, bots[0])).toBe("needled");
    expect(moodOf(room, bots[1])).toBeNull();
    nextHand(room);
    pelt(bots[0]);
    expect(moodOf(room, bots[0])).toBe("steaming");
    // Everyone sees it.
    expect(room.players.find((p) => p.id === bots[0])!.bot!.mood).toBe("steaming");
  });

  it("ice, winning and time settle it; drinks make it merry", () => {
    const { room, bots } = table("riot", "zip");
    for (let h = 0; h < 2; h++) { for (let i = 0; i < 20; i++) feelThrow(room, bots[0], "fish"); nextHand(room); }
    expect(moodOf(room, bots[0])).toBe("steaming");
    feelResult(room, bots[0], 60);
    expect(moodOf(room, bots[0])).not.toBe("steaming");
    for (let i = 0; i < 4; i++) feelThrow(room, bots[0], "ice");
    expect(moodOf(room, bots[0])).toBeNull();
    for (let i = 0; i < 3; i++) feelThrow(room, bots[1], "drink");
    expect(moodOf(room, bots[1])).toBe("merry");
    room.hand.handNumber += 12;
    feelResult(room, bots[1], 0);
    expect(moodOf(room, bots[1])).toBeNull();
    expect(room.players.find((p) => p.id === bots[1])!.bot!.mood).toBeUndefined();
  });

  it("losing a big pot stings, a small one doesn't", () => {
    const { room, bots } = table("riot");
    feelResult(room, bots[0], -5);
    expect(moodOf(room, bots[0])).toBeNull();
    feelResult(room, bots[0], -100);
    feelResult(room, bots[0], -100);
    expect(moodOf(room, bots[0])).not.toBeNull();
  });

  it("changes how it plays only when it shows, and always within bounds", () => {
    const { room, bots } = table("riot", "zip");
    const riot = PERSONALITIES.riot;
    feelThrow(room, bots[0], "tomato");
    expect(moodOf(room, bots[0])).toBeNull();
    expect(moodedPersonality(room, bots[0], riot)).toEqual(riot);
    for (let h = 0; h < 3; h++) { for (let i = 0; i < 20; i++) feelThrow(room, bots[0], "tomato"); nextHand(room); }
    const hot = moodedPersonality(room, bots[0], riot);
    expect(hot.vpip).toBeGreaterThan(riot.vpip);
    expect(hot.bluff).toBeGreaterThan(riot.bluff);
    for (const key of ["vpip", "pfr", "aggression", "bluff", "stickiness", "trap", "shove"] as const) {
      expect(hot[key]).toBeGreaterThanOrEqual(0);
      expect(hot[key]).toBeLessThanOrEqual(1);
    }
    for (let i = 0; i < 4; i++) feelThrow(room, bots[1], "drink");
    expect(moodedPersonality(room, bots[1], PERSONALITIES.zip).stickiness).toBeGreaterThan(PERSONALITIES.zip.stickiness);
  });

  it("people have no mood", () => {
    const { room, hostId } = table("riot");
    for (let i = 0; i < 20; i++) feelThrow(room, hostId, "tomato");
    expect(moodOf(room, hostId)).toBeNull();
    expect(room.players.find((p) => p.id === hostId)!.bot).toBeUndefined();
  });
});
