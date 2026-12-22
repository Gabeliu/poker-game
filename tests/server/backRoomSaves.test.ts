import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NO_PROGRESS, cleanProgress, mergeProgress, withResult, type Progress } from "@/lib/backRoom";
import { cleanTicket } from "@/lib/backRoomTicket";
import { handInTicket, printTicket, resetBackRoomSavesForTests } from "@/server/services/backRoomSaves";

const HERE = "203.0.113.7";
const phone: Progress = { best: { zip: 9, gremlin: 14 }, losses: { riot: 2 } };
const laptop: Progress = { best: { zip: 6, riot: 20 }, losses: { riot: 1, zip: 3 } };
const both: Progress = { best: { zip: 6, gremlin: 14, riot: 20 }, losses: { zip: 3, riot: 2 } };

beforeEach(resetBackRoomSavesForTests);
afterEach(() => {
  resetBackRoomSavesForTests();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("two devices' progress", () => {
  it("adds up to every win, the quickest of each, and the most losses", () => {
    expect(mergeProgress(phone, laptop)).toEqual(both);
    expect(mergeProgress(laptop, phone)).toEqual(both);
    expect(mergeProgress(both, phone)).toEqual(both); // again changes nothing
    expect(mergeProgress(phone, NO_PROGRESS)).toEqual(phone);
  });

  it("drops whatever isn't ours", () => {
    expect(cleanProgress({ best: { zip: 4.7, nobody: 1, riot: -2, ace: "3", jinx: 1e12, ghost: Infinity }, losses: [1, 2], extra: "x".repeat(9) }))
      .toEqual({ best: { zip: 4, jinx: 99_999 }, losses: {} });
    for (const junk of [null, undefined, 7, "x", []]) expect(cleanProgress(junk)).toEqual(NO_PROGRESS);
  });
});

describe("tickets", () => {
  it("read however they're typed", () => {
    for (const typed of ["FOX-4821", "fox-4821", " fox 4821 ", "Fox4821", "ＦＯＸ４８２１", "fox–4821"]) expect(cleanTicket(typed)).toBe("FOX-4821");
    for (const typed of ["", "FOX", "4821", "FOX-482", "FOX-48211", "TOOLONG-1234", null, 7, {}, "FOX-4821".padEnd(50)]) expect(cleanTicket(typed)).toBeNull();
  });

  it("bring progress to another device, and both ways after that", async () => {
    const ticket = await printTicket(phone, HERE);
    expect(ticket).toMatch(/^[A-Z]{3,6}-\d{4}$/);
    expect(cleanTicket(ticket)).toBe(ticket);
    expect(await handInTicket(ticket.toLowerCase(), laptop, HERE)).toEqual({ ticket, progress: both });
    // The phone, next time it looks in, and then with something new.
    expect((await handInTicket(ticket, phone, HERE, true)).progress).toEqual(both);
    const won = withResult(both, "ace", true, 11);
    await handInTicket(ticket, won, HERE, true);
    expect((await handInTicket(ticket, laptop, HERE, true)).progress).toEqual(won);
  });

  it("that don't exist are turned away, except a device's own, which is kept again", async () => {
    await expect(handInTicket("FOX-0000", phone, HERE)).rejects.toMatchObject({ code: "unknown" });
    await expect(handInTicket("hello", phone, HERE, true)).rejects.toMatchObject({ code: "unknown" });
    expect(await handInTicket("FOX-0000", phone, HERE, true)).toEqual({ ticket: "FOX-0000", progress: phone });
    expect((await handInTicket("FOX-0000", NO_PROGRESS, HERE)).progress).toEqual(phone);
  });

  it("can't be guessed by the hundred, or printed by the hundred", async () => {
    const ticket = await printTicket(phone, HERE);
    for (let i = 0; i < 15; i++) await expect(handInTicket(`ZZZ-${1000 + i}`, NO_PROGRESS, HERE)).rejects.toMatchObject({ code: "unknown" });
    await expect(handInTicket(ticket, NO_PROGRESS, HERE)).rejects.toMatchObject({ code: "slow" });
    expect((await handInTicket(ticket, NO_PROGRESS, "198.51.100.4")).progress).toEqual(phone); // someone else is fine
    for (let i = 0; i < 9; i++) await printTicket(phone, HERE);
    await expect(printTicket(phone, HERE)).rejects.toMatchObject({ code: "slow" });
  });
});

describe("with Upstash", () => {
  function redis() {
    const kept = new Map<string, string>();
    const sent: (string | number)[][] = [];
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://example.upstash.io");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "secret");
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as (string | number)[][];
      sent.push(...body);
      return new Response(JSON.stringify(body.map(([command, key, value, ...rest]) => {
        if (command === "GET") return { result: kept.get(String(key)) ?? null };
        if (command === "SET" && rest.includes("NX") && kept.has(String(key))) return { result: null };
        if (command === "SET") kept.set(String(key), String(value));
        return { result: command === "SET" ? "OK" : 1 };
      })));
    }));
    return { kept, sent };
  }

  it("outlasts the server, for a year from the last visit", async () => {
    const { kept, sent } = redis();
    const ticket = await printTicket(phone, HERE);
    expect(kept.get(`felt:back-room:${ticket}`)).toBe(JSON.stringify(phone));
    resetBackRoomSavesForTests(); // a restart
    expect((await handInTicket(ticket, laptop, HERE)).progress).toEqual(both);
    const year = 365 * 24 * 60 * 60;
    expect(sent).toContainEqual(["EXPIRE", `felt:back-room:${ticket}`, year]);
    expect(sent).toContainEqual(["SET", `felt:back-room:${ticket}`, JSON.stringify(both), "EX", year]);
    // Nothing new: nothing written.
    const writes = () => sent.filter((c) => c[0] === "SET").length;
    const before = writes();
    await handInTicket(ticket, phone, HERE, true);
    expect(writes()).toBe(before);
  });

  it("being down is an error to show, never a lost ticket", async () => {
    redis();
    const ticket = await printTicket(phone, HERE);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("down", { status: 500 })));
    await expect(handInTicket(ticket, laptop, HERE)).rejects.toThrow("Upstash answered 500");
    await expect(printTicket(phone, HERE)).rejects.toThrow("Upstash answered 500");
  });
});
