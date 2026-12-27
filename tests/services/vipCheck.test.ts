import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetGuessesForTests } from "@/server/guessLimit";
import { roomStore } from "@/server/services/roomStore";
import { registerRoomHandlers } from "@/server/socket/handlers";

type Answer = { ok: boolean; error?: string; unlocks?: string[] };

/** The handlers, as one connection sees them. */
function connect() {
  const on = new Map<string, (payload: unknown, ack: (res: Answer) => void) => void>();
  const socket = {
    id: "s1", data: {}, use: () => {}, handshake: { headers: { "cf-connecting-ip": "203.0.113.7" }, address: "10.0.0.1", auth: {} },
    on: (event: string, handler: (payload: unknown, ack: (res: Answer) => void) => void) => on.set(event, handler),
  };
  registerRoomHandlers({} as Parameters<typeof registerRoomHandlers>[0], socket as unknown as Parameters<typeof registerRoomHandlers>[1]);
  return (payload: unknown) => new Promise<Answer>((resolve) => on.get("vip:check")!(payload, resolve));
}

describe("vip:check", () => {
  beforeEach(() => {
    resetGuessesForTests();
    vi.stubEnv("OWNER_KEY", "goldfish");
    vi.stubEnv("CINDY_KEY", "moonlight");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    resetGuessesForTests();
  });

  it("answers for a name and passcode without opening anything", async () => {
    const check = connect();
    const tables = roomStore.size();
    expect(await check({ displayName: "Bea" })).toEqual({ ok: true, unlocks: [] });
    expect(await check({ displayName: "cindy", vipPass: "moonlight" })).toEqual({ ok: true, unlocks: [] });
    // Tycoon, the strategist and an open Back Room are G-Money's, and only on the strength of the passcode.
    expect(await check({ displayName: "g-money", vipPass: "goldfish" })).toEqual({ ok: true, unlocks: ["character:tycoon", "feature:assistant", "feature:back-room", "feature:academy"] });
    expect(await check({ displayName: "CINDY", vipPass: "" })).toEqual({ ok: false, error: "That name is Cindy's. Enter the passcode, or pick another name." });
    expect(await check({ displayName: "Cindy", vipPass: "goldfish" })).toEqual({ ok: false, error: "That's not Cindy's passcode." });
    expect(await check({ displayName: "G Money" })).toEqual({ ok: false, error: "That name is G-Money's. Enter the passcode, or pick another name." });
    expect(await check({})).toEqual({ ok: true, unlocks: [] });
    expect(roomStore.size()).toBe(tables);
  });

  it("with no passcode on the server, the name lets a developer in but unlocks nothing", async () => {
    vi.stubEnv("OWNER_KEY", "");
    const res = await connect()({ displayName: "G-Money", vipPass: "anything" });
    expect(res).toMatchObject({ ok: true, unlocks: [], note: expect.stringContaining("OWNER_KEY") });
    vi.stubEnv("NODE_ENV", "production");
    expect((await connect()({ displayName: "G-Money", vipPass: "anything" })).ok).toBe(false);
  });

  it("is no way around the limit on guesses", async () => {
    const check = connect();
    for (let i = 0; i < 10; i++) await check({ displayName: "Cindy", vipPass: `guess ${i}` });
    expect((await check({ displayName: "Cindy", vipPass: "moonlight" })).error).toMatch(/Too many wrong tries/);
  });
});
