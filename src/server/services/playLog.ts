import type { RoomState } from "@/lib/types";
import { BOT_DIFFICULTIES, type BotDifficulty } from "@/lib/bots";
import { summarizeHandResult } from "@/lib/handResultSummary";
import type { Connection } from "@/server/connection";

/**
 * Who has played: a record for the owner's page (/owner), never shown in
 * the game. Players have no accounts, so a "player" here is a display name
 * (case and spacing ignored); two people who both called themselves "Sam"
 * are counted as one. Where they connected from (address, country, device:
 * see connection.ts) is kept for the last few places, and dropped 30 days
 * after they last play.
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
  /** Seconds connected to a table. */
  seconds: number;
  /** Where they've played from, latest first; the same place counts once. */
  places: Place[];
}

export interface Place extends Connection {
  at: number;
}

/** Someone connected to a table right now. */
export interface PlayingNow {
  name: string;
  table: string;
  /** Since their time was last added to their record. */
  seconds: number;
}

export interface ActivityEntry {
  at: number;
  name: string;
  what: "opened" | "joined";
  table: string;
}

/** What AI players did at one level, Easy, Medium or Hard. */
export interface AiLevelStats {
  /** Times one was seated. */
  seated: number;
  /** Hands they were dealt into, counting each AI player. */
  hands: number;
  /** Their chips won minus chips put in. */
  net: number;
  rebuys: number;
  /** Times one ran out of chips and left. */
  busted: number;
}

/**
 * AI players, kept apart from the people: nothing here adds to the player
 * list, anyone's hands or net, or the counts above it.
 */
export interface AiActivity {
  /** When this started counting. */
  since: number;
  levels: Record<BotDifficulty, AiLevelStats>;
  /** Tables that seated an AI player. */
  tables: number;
  /** Hands dealt at a table with AI players in them. */
  hands: number;
  /** The people's net over those hands. */
  peopleNet: number;
  /** Right now: tables with AI players, and AI players seated. */
  now: { tables: number; players: number };
}

export interface PlayLogView {
  storage: "upstash" | "memory";
  players: PlayerRecord[];
  recent: ActivityEntry[];
  now: PlayingNow[];
  ai: AiActivity;
}

type StoredLog = Omit<PlayLogView, "now" | "ai"> & { ai: Omit<AiActivity, "now"> };

/** AI counters as stored: "tables", "hands", "peopleNet", and per level
 * "easy:seated", "hard:net" and so on. */
type AiCounts = Record<string, number>;

const AI_FIELDS = ["seated", "hands", "net", "rebuys", "busted"] as const;

function readAi(counts: AiCounts, since: number): Omit<AiActivity, "now"> {
  const n = (k: string) => Number(counts[k]) || 0;
  const levels = Object.fromEntries(
    BOT_DIFFICULTIES.map((d) => [d, Object.fromEntries(AI_FIELDS.map((f) => [f, n(`${d}:${f}`)])) as unknown as AiLevelStats])
  ) as Record<BotDifficulty, AiLevelStats>;
  return { since, levels, tables: n("tables"), hands: n("hands"), peopleNet: n("peopleNet") };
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
  seconds: number;
}

interface Store {
  readonly kind: PlayLogView["storage"];
  visit(v: Visit, at: number): Promise<void>;
  /** A finished hand: the people's lines, and what it adds to the AI counters. */
  hand(lines: HandLine[], at: number, ai?: AiCounts): Promise<void>;
  ai(counts: AiCounts, at: number): Promise<void>;
  arrived(name: string, from: Connection, at: number): Promise<void>;
  played(name: string, seconds: number, at: number): Promise<void>;
  view(now: number): Promise<StoredLog>;
}

const MAX_PLAYERS = 1000;
const MAX_ACTIVITY = 200;
const MAX_PLACES = 5;
/** Addresses are personal, so they aren't kept for good. */
const KEEP_PLACES_MS = 30 * 24 * 60 * 60 * 1000;

export const playerKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
const tableLabel = (v: { roomName: string; roomId: string }) => `${v.roomName} (${v.roomId})`;

// ---------------------------------------------------------------- memory

class MemoryStore implements Store {
  readonly kind = "memory" as const;
  private players = new Map<string, Omit<PlayerRecord, "places">>();
  private places = new Map<string, Place[]>();
  private activity: ActivityEntry[] = [];
  private aiCounts: AiCounts = {};
  private aiSince = 0;

  private touch(name: string, at: number) {
    const key = playerKey(name);
    let p = this.players.get(key);
    if (!p) {
      p = { name, firstSeen: at, lastSeen: at, tables: 0, hands: 0, net: 0, lastTable: "", character: "", seconds: 0 };
      this.players.set(key, p);
      if (this.players.size > MAX_PLAYERS) {
        const oldest = [...this.players.entries()].sort((a, b) => a[1].lastSeen - b[1].lastSeen)[0];
        this.players.delete(oldest[0]);
        this.places.delete(oldest[0]);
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

  async hand(lines: HandLine[], at: number, ai?: AiCounts) {
    for (const line of lines) {
      const p = this.touch(line.name, at);
      p.hands++;
      p.net += line.net;
      p.seconds += line.seconds;
    }
    if (ai) await this.ai(ai, at);
  }

  async ai(counts: AiCounts, at: number) {
    this.aiSince ||= at;
    for (const [k, v] of Object.entries(counts)) this.aiCounts[k] = (this.aiCounts[k] ?? 0) + v;
  }

  async arrived(name: string, from: Connection, at: number) {
    this.touch(name, at);
    const same = JSON.stringify(from);
    const others = (this.places.get(playerKey(name)) ?? []).filter(({ at: seen, ...place }) => JSON.stringify(place) !== same && at - seen < KEEP_PLACES_MS);
    this.places.set(playerKey(name), [{ ...from, at }, ...others].slice(0, MAX_PLACES));
  }

  async played(name: string, seconds: number, at: number) {
    this.touch(name, at).seconds += seconds;
  }

  async view(now: number): Promise<StoredLog> {
    const players = [...this.players.entries()]
      .sort(([, a], [, b]) => b.lastSeen - a.lastSeen)
      .map(([key, p]) => ({ ...p, places: (this.places.get(key) ?? []).filter((place) => now - place.at < KEEP_PLACES_MS) }));
    return { storage: this.kind, players, recent: this.activity.slice(0, 100), ai: readAi(this.aiCounts, this.aiSince) };
  }
}

// ---------------------------------------------------------------- upstash

type Command = (string | number)[];
const P = "felt:player:";
/** A sorted set per player: each place as JSON, scored by when it was last used. */
const PLACES = "felt:places:";
const INDEX = "felt:players";
const ACTIVITY = "felt:activity";
/** One hash of counters for AI players, apart from everyone's records. */
const AI = "felt:ai";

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

  private aiCommands(counts: AiCounts, at: number): Command[] {
    const changes = Object.entries(counts).filter(([, v]) => v);
    if (!changes.length) return [];
    return [["HSETNX", AI, "since", at], ...changes.map(([k, v]): Command => ["HINCRBY", AI, k, Math.round(v)])];
  }

  async hand(lines: HandLine[], at: number, ai?: AiCounts) {
    // One request for the hand, the AI counters included.
    const commands = [
      ...lines.flatMap((line): Command[] => {
        const key = P + playerKey(line.name);
        return [
          ...this.touch(line.name, at), ["HINCRBY", key, "hands", 1], ["HINCRBY", key, "net", Math.round(line.net)], ["HINCRBY", key, "seconds", line.seconds],
        ];
      }),
      ...(ai ? this.aiCommands(ai, at) : []),
    ];
    if (commands.length) await this.pipeline(commands);
  }

  async ai(counts: AiCounts, at: number) {
    const commands = this.aiCommands(counts, at);
    if (commands.length) await this.pipeline(commands);
  }

  async arrived(name: string, from: Connection, at: number) {
    const key = PLACES + playerKey(name);
    await this.pipeline([
      ...this.touch(name, at),
      ["ZADD", key, at, JSON.stringify(from)],
      ["ZREMRANGEBYSCORE", key, "-inf", at - KEEP_PLACES_MS],
      ["ZREMRANGEBYRANK", key, 0, -(MAX_PLACES + 1)],
      ["EXPIRE", key, KEEP_PLACES_MS / 1000],
    ]);
  }

  async played(name: string, seconds: number, at: number) {
    await this.pipeline([...this.touch(name, at), ["HINCRBY", P + playerKey(name), "seconds", seconds]]);
  }

  async view(now: number): Promise<StoredLog> {
    const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
    const [rawKeys, rawActivity, rawAi] = await this.pipeline([
      ["ZREVRANGE", INDEX, 0, 499],
      ["LRANGE", ACTIVITY, 0, 99],
      ["HGETALL", AI],
    ]);
    const aiFlat = list(rawAi);
    const aiCounts: AiCounts = {};
    for (let i = 0; i + 1 < aiFlat.length; i += 2) aiCounts[aiFlat[i]] = Number(aiFlat[i + 1]) || 0;
    const keys = list(rawKeys);
    const found = keys.length
      ? (await this.pipeline([...keys.map((k) => ["HGETALL", P + k]), ...keys.map((k) => ["ZRANGE", PLACES + k, 0, MAX_PLACES - 1, "REV", "WITHSCORES"])])).map(list)
      : [];
    const players = found.slice(0, keys.length).map((flat, n): PlayerRecord => {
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
        seconds: Number(h.seconds) || 0,
        places: readPlaces(found[keys.length + n]).filter((place) => now - place.at < KEEP_PLACES_MS),
      };
    });
    const recent = list(rawActivity).flatMap((s) => {
      try {
        return [JSON.parse(s) as ActivityEntry];
      } catch {
        return [];
      }
    });
    return { storage: this.kind, players, recent, ai: readAi(aiCounts, aiCounts.since ?? 0) };
  }
}

/** [json, score, json, score...] as Redis answers it. */
function readPlaces(flat: string[]): Place[] {
  const out: Place[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) {
    try {
      out.push({ ...(JSON.parse(flat[i]) as Connection), at: Number(flat[i + 1]) || 0 });
    } catch {
      // Not one of ours: leave it out.
    }
  }
  return out;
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

/** Everyone connected to a table, by room and player, and when their time was
 * last added to the log (at each finished hand, then as they go, so a
 * restart loses a hand's worth at most). */
const atTable = new Map<string, { name: string; table: string; roomId: string; since: number }>();
const seat = (roomId: string, playerId: string) => `${roomId}:${playerId}`;

/** A player's connection reached their table: joining, coming back, or
 * taking their seat over on another device. */
export function logArrived(room: RoomState, playerId: string, from: Connection): void {
  const player = room.players.find((p) => p.id === playerId);
  if (!player) return;
  const now = Date.now();
  if (!atTable.has(seat(room.id, playerId))) {
    atTable.set(seat(room.id, playerId), {
      name: player.displayName, table: tableLabel({ roomName: room.settings.roomName, roomId: room.id }), roomId: room.id, since: now,
    });
  }
  quietly(getStore().arrived(player.displayName, from, now));
}

/** The seconds since this was last asked about someone (0 if they're away). */
function takeSeconds(roomId: string, playerId: string, now: number): number {
  const here = atTable.get(seat(roomId, playerId));
  if (!here) return 0;
  const seconds = Math.max(0, Math.round((now - here.since) / 1000));
  here.since = now;
  return seconds;
}

/** Their last connection to the table is gone. */
export function logLeft(roomId: string, playerId: string): void {
  const now = Date.now();
  const here = atTable.get(seat(roomId, playerId));
  const seconds = takeSeconds(roomId, playerId, now);
  atTable.delete(seat(roomId, playerId));
  if (here && seconds) quietly(getStore().played(here.name, seconds, now));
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
  const now = Date.now();
  const netOf = (id: string) => summary.find((s) => s.playerId === id)?.netChange ?? 0;
  // The owner's log is about people: AI players' hands go to their own
  // counters, never into anyone's record.
  const people = dealt.filter((p) => !p.bot);
  const bots = dealt.filter((p) => p.bot);
  if (!people.length && !bots.length) return;
  const lines = people.map((p) => ({ name: p.displayName, net: netOf(p.id), seconds: takeSeconds(room.id, p.id, now) }));
  let ai: AiCounts | undefined;
  if (bots.length) {
    ai = { hands: 1, peopleNet: people.reduce((n, p) => n + netOf(p.id), 0) };
    for (const b of bots) {
      const level = b.bot!.difficulty;
      ai[`${level}:hands`] = (ai[`${level}:hands`] ?? 0) + 1;
      ai[`${level}:net`] = (ai[`${level}:net`] ?? 0) + netOf(b.id);
    }
  }
  quietly(getStore().hand(lines, now, ai));
}

/** Rooms that have had an AI player, so each is counted once. */
const aiTables = new Set<string>();

/** Something an AI player did off the felt: sat down, bought back in, or ran
 * out of chips and went. Counted apart from the people. */
export function logAiEvent(room: RoomState, difficulty: BotDifficulty, what: "seated" | "rebuys" | "busted"): void {
  const counts: AiCounts = { [`${difficulty}:${what}`]: 1 };
  if (what === "seated" && !aiTables.has(room.id)) {
    aiTables.add(room.id);
    counts.tables = 1;
  }
  quietly(getStore().ai(counts, Date.now()));
}

/** A room is gone: forget which of its hands were logged. */
export function forgetRoom(roomId: string): void {
  loggedHands.delete(roomId);
  aiTables.delete(roomId);
  for (const [key, here] of atTable) if (here.roomId === roomId) atTable.delete(key);
}

export async function readPlayLog(aiNow: AiActivity["now"] = { tables: 0, players: 0 }): Promise<PlayLogView> {
  const now = Date.now();
  const stored = await getStore().view(now);
  return {
    ...stored,
    now: [...atTable.values()].map(({ name, table, since }) => ({ name, table, seconds: Math.max(0, Math.round((now - since) / 1000)) })),
    ai: { ...stored.ai, now: aiNow },
  };
}

/** Tests only: start over (an empty log, storage chosen afresh from the
 * environment on next use). */
export function resetPlayLogForTests(): void {
  store = null;
  warned = false;
  loggedHands.clear();
  atTable.clear();
  aiTables.clear();
}
