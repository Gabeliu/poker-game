import type { RoomState } from "@/lib/types";
import { summarizeHandResult } from "@/lib/handResultSummary";

/**
 * Who has played: a record for the owner's page (/owner), never shown in
 * the game. Players have no accounts, so a "player" here is a display name
 * (case and spacing ignored); two people who both called themselves "Sam"
 * are counted as one. Nothing else about them is kept: no IP addresses, no
 * devices.
 *
 * Kept in Upstash Redis when UPSTASH_REDIS_REST_URL and
 * UPSTASH_REDIS_REST_TOKEN are set (a free host wipes its own disk and
 * memory whenever it sleeps), otherwise in memory until the server stops.
 * Every write is fire-and-forget: the log can be slow or down and the game
 * never waits on it or notices.
 */

export interface PlayerRecord {
  /** As they last typed it. */
  name: string;
  firstSeen: number;
  lastSeen: number;
  /** Times they sat down at a table (opening one or joining; reconnecting
   * doesn't count). */
  tables: number;
  hands: number;
  /** Chips won minus chips put in, over every hand. Play money. */
  net: number;
  lastTable: string;
  character: string;
}

export interface ActivityEntry {
  at: number;
  name: string;
  what: "opened" | "joined";
  table: string;
}

export interface PlayLogView {
  storage: "upstash" | "memory";
  players: PlayerRecord[];
  recent: ActivityEntry[];
}

interface Visit {
  name: string;
  roomId: string;
  roomName: string;
  character?: string | null;
  opened: boolean;
}

interface HandLine {
  name: string;
  net: number;
}

interface Store {
  readonly kind: PlayLogView["storage"];
  visit(v: Visit, at: number): Promise<void>;
  hand(lines: HandLine[], at: number): Promise<void>;
  view(): Promise<PlayLogView>;
}

const MAX_PLAYERS = 1000;
const MAX_ACTIVITY = 200;

export const playerKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
const tableLabel = (v: Visit) => `${v.roomName} (${v.roomId})`;

// ---------------------------------------------------------------- memory

class MemoryStore implements Store {
  readonly kind = "memory" as const;
  private players = new Map<string, PlayerRecord>();
  private activity: ActivityEntry[] = [];

  private touch(name: string, at: number): PlayerRecord {
    const key = playerKey(name);
    let p = this.players.get(key);
    if (!p) {
      p = { name, firstSeen: at, lastSeen: at, tables: 0, hands: 0, net: 0, lastTable: "", character: "" };
      this.players.set(key, p);
      if (this.players.size > MAX_PLAYERS) {
        const oldest = [...this.players.entries()].sort((a, b) => a[1].lastSeen - b[1].lastSeen)[0];
        this.players.delete(oldest[0]);
      }
    }
    p.name = name;
    p.lastSeen = at;
    return p;
  }

  async visit(v: Visit, at: number) {
    const p = this.touch(v.name, at);
    p.tables++;
    p.lastTable = tableLabel(v);
    if (v.character) p.character = v.character;
    this.activity.unshift({ at, name: v.name, what: v.opened ? "opened" : "joined", table: tableLabel(v) });
    this.activity.length = Math.min(this.activity.length, MAX_ACTIVITY);
  }

  async hand(lines: HandLine[], at: number) {
    for (const line of lines) {
      const p = this.touch(line.name, at);
      p.hands++;
      p.net += line.net;
    }
  }

  async view(): Promise<PlayLogView> {
    const players = [...this.players.values()].sort((a, b) => b.lastSeen - a.lastSeen).map((p) => ({ ...p }));
    return { storage: this.kind, players, recent: this.activity.slice(0, 100) };
  }
}

// ---------------------------------------------------------------- upstash

type Command = (string | number)[];
const P = "felt:player:";
const INDEX = "felt:players";
const ACTIVITY = "felt:activity";

/** Upstash's REST API: one HTTP request per batch of Redis commands. */
class UpstashStore implements Store {
  readonly kind = "upstash" as const;
  constructor(private url: string, private token: string) {}

  private async pipeline(commands: Command[]): Promise<unknown[]> {
    const res = await fetch(`${this.url}/pipeline`, {
      method: "POST",
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: JSON.stringify(commands),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`Upstash answered ${res.status}`);
    const out = (await res.json()) as { result?: unknown; error?: string }[];
    const failed = out.find((r) => r.error);
    if (failed) throw new Error(`Upstash: ${failed.error}`);
    return out.map((r) => r.result);
  }

  private touch(name: string, at: number): Command[] {
    const key = P + playerKey(name);
    return [
      ["HSETNX", key, "firstSeen", at],
      ["HSET", key, "name", name, "lastSeen", at],
      ["ZADD", INDEX, at, playerKey(name)],
    ];
  }

  async visit(v: Visit, at: number) {
    const key = P + playerKey(v.name);
    const entry: ActivityEntry = { at, name: v.name, what: v.opened ? "opened" : "joined", table: tableLabel(v) };
    await this.pipeline([
      ...this.touch(v.name, at),
      ["HINCRBY", key, "tables", 1],
      ["HSET", key, "lastTable", tableLabel(v), ...(v.character ? ["character", v.character] : [])],
      ["LPUSH", ACTIVITY, JSON.stringify(entry)],
      ["LTRIM", ACTIVITY, 0, MAX_ACTIVITY - 1],
      // The index stays bounded: the least recently seen fall off.
      ["ZREMRANGEBYRANK", INDEX, 0, -(MAX_PLAYERS + 1)],
    ]);
  }

  async hand(lines: HandLine[], at: number) {
    if (!lines.length) return;
    await this.pipeline(lines.flatMap((line) => {
      const key = P + playerKey(line.name);
      return [...this.touch(line.name, at), ["HINCRBY", key, "hands", 1], ["HINCRBY", key, "net", Math.round(line.net)]];
    }));
  }

  async view(): Promise<PlayLogView> {
    const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
    const [rawKeys, rawActivity] = await this.pipeline([
      ["ZREVRANGE", INDEX, 0, 499],
      ["LRANGE", ACTIVITY, 0, 99],
    ]);
    const keys = list(rawKeys);
    const hashes = keys.length ? (await this.pipeline(keys.map((k) => ["HGETALL", P + k]))).map(list) : [];
    const players = hashes.map((flat): PlayerRecord => {
      const h: Record<string, string> = {};
      for (let i = 0; i + 1 < flat.length; i += 2) h[flat[i]] = flat[i + 1];
      return {
        name: h.name ?? "?",
        firstSeen: Number(h.firstSeen) || 0,
        lastSeen: Number(h.lastSeen) || 0,
        tables: Number(h.tables) || 0,
        hands: Number(h.hands) || 0,
        net: Number(h.net) || 0,
        lastTable: h.lastTable ?? "",
        character: h.character ?? "",
      };
    });
    const recent = list(rawActivity).flatMap((s) => {
      try {
        return [JSON.parse(s) as ActivityEntry];
      } catch {
        return [];
      }
    });
    return { storage: this.kind, players, recent };
  }
}

// ---------------------------------------------------------------- the log

function makeStore(): Store {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, "");
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  return url && token ? new UpstashStore(url, token) : new MemoryStore();
}

let store: Store | null = null;
const getStore = () => (store ??= makeStore());

let warned = false;
function quietly(work: Promise<void>) {
  work.catch((err) => {
    // Once per run: a log that's down shouldn't flood the server's output.
    if (!warned) console.warn("[play log] not recorded:", err instanceof Error ? err.message : err);
    warned = true;
  });
}

/** Someone opened a table, or joined one (not a reconnect). */
export function logVisit(room: RoomState, playerId: string, opened: boolean): void {
  const player = room.players.find((p) => p.id === playerId);
  if (!player) return;
  quietly(getStore().visit({
    name: player.displayName, roomId: room.id, roomName: room.settings.roomName, character: player.character, opened,
  }, Date.now()));
}

/** Rooms whose latest finished hand is already in the log. */
const loggedHands = new Map<string, number>();

/** Counts a finished hand for everyone dealt into it, once. Safe to call on
 * every broadcast. */
export function logFinishedHand(room: RoomState): void {
  const { hand } = room;
  if (hand.phase !== "hand-complete" || !hand.result) return;
  // Run twice: only once the second board has its result too.
  if (hand.secondBoard && !hand.secondBoard.result) return;
  if (loggedHands.get(room.id) === hand.handNumber) return;
  loggedHands.set(room.id, hand.handNumber);
  const dealt = room.players.filter((p) => p.handStatus !== "waiting" || p.totalCommittedThisHand > 0);
  const summary = summarizeHandResult(dealt, hand.result, hand.secondBoard?.result ?? null);
  const lines = dealt.map((p) => ({ name: p.displayName, net: summary.find((s) => s.playerId === p.id)?.netChange ?? 0 }));
  quietly(getStore().hand(lines, Date.now()));
}

/** A room is gone: forget which of its hands were logged. */
export function forgetRoom(roomId: string): void {
  loggedHands.delete(roomId);
}

export function readPlayLog(): Promise<PlayLogView> {
  return getStore().view();
}

/** Tests only: start over (an empty log, storage chosen afresh from the
 * environment on next use). */
export function resetPlayLogForTests(): void {
  store = null;
  warned = false;
  loggedHands.clear();
}
