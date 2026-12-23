import type { Server } from "socket.io";
import type { ClientToServerEvents, InterServerEvents, ServerToClientEvents, SocketData } from "@/lib/events";
import { banterCount, type BanterKind } from "@/lib/banter";
import { whoPlays, type HouseId } from "@/lib/characters";
import type { TableThrow, ThrowItem } from "@/lib/club";
import type { Player, RoomState } from "@/lib/types";
import { feelResult, feelShown, feelThrow, forgetMoods, moodOf, newHandMoods } from "@/server/ai/moods";
import { throwAt } from "@/server/services/clubService";
import { roomStore } from "@/server/services/roomStore";
import { generateRequestId } from "@/server/utils/ids";
import { broadcastRoomState, broadcastThrow } from "./broadcast";

type AppServer = Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;

/**
 * The table manners of the Regulars the server plays: they say something
 * about what just happened, take what's thrown at them personally, and
 * throw things back. All of it is about what everyone saw (a pot won, an
 * all-in, a tomato), never about cards nobody has turned over: a line for
 * an all-in is picked without looking at the hand, and a pot taken without
 * a showdown is only ever gloated about, never explained.
 *
 * Lines travel on their own ("club:banter"), like throws, so a chatty table
 * doesn't redraw itself or fill the chat. The host can turn it all off
 * (RoomSettings.botTalk).
 */

interface Manners {
  /** How ready it is to say something (0..1). */
  talk: number;
  /** How ready it is to throw something back. */
  back: number;
  /** What it throws, most likely first. */
  arsenal: readonly ThrowItem[];
  /** How fast it answers, times an ordinary beat. */
  quick: number;
  /** Throws in handfuls. */
  volley: boolean;
}

const MANNERS: Record<HouseId, Manners> = {
  ace: { talk: 0.7, back: 0.5, arsenal: ["rose", "tomato"], quick: 1.1, volley: false },
  shark: { talk: 0.35, back: 0.4, arsenal: ["fish"], quick: 1.7, volley: false },
  jinx: { talk: 0.7, back: 0.75, arsenal: ["fish", "ice", "tomato", "rose", "drink"], quick: 0.9, volley: false },
  ghost: { talk: 0.3, back: 0.3, arsenal: ["ice"], quick: 1.6, volley: false },
  riot: { talk: 0.95, back: 1, arsenal: ["tomato", "tomato", "drink"], quick: 0.7, volley: true },
  monarch: { talk: 0.55, back: 0.45, arsenal: ["ice", "drink"], quick: 1.4, volley: false },
  zip: { talk: 0.8, back: 0.85, arsenal: ["tomato", "fish"], quick: 0.5, volley: false },
  gremlin: { talk: 0.9, back: 1, arsenal: ["fish", "tomato", "ice"], quick: 0.75, volley: true },
  tycoon: { talk: 0.6, back: 0.5, arsenal: ["drink", "rose"], quick: 1.8, volley: false },
};

const UNKIND: ReadonlySet<ThrowItem> = new Set(["tomato", "fish"]);

/** One voice at a time: this long between lines at a table, and from the
 * same Regular. Being hit gets an answer sooner. */
const TABLE_GAP_MS = 5_500;
const SELF_GAP_MS = 9_000;
const HIT_GAP_MS = 3_200;
/** Between one Regular's throwings-back. */
const BACK_GAP_MS = 1_400;

interface Table {
  hand: number;
  /** The last hand whose end has been talked about. */
  ended: number;
  shown: number;
  allIn: Set<string>;
  chips: Map<string, number>;
  spokeAt: number;
  spoke: Map<string, number>;
  threwAt: Map<string, number>;
  timers: Set<ReturnType<typeof setTimeout>>;
}

const tables = new Map<string, Table>();
const chance = (p: number) => Math.random() < p;
const pick = <T>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)];

const seatedBots = (room: RoomState) => room.players.filter((p) => p.bot && p.seat !== null);
const talking = (room: RoomState) => room.settings.botTalk !== false;
const mannersOf = (p: Player) => MANNERS[whoPlays(p)];

function later(roomId: string, ms: number, run: (room: RoomState) => void): void {
  const table = tables.get(roomId);
  if (!table) return;
  const timer = setTimeout(() => {
    table.timers.delete(timer);
    const room = roomStore.get(roomId);
    if (room && talking(room)) run(room);
  }, ms);
  table.timers.add(timer);
}

/** Has a Regular say something, a moment from now, if nobody's talking. */
function say(io: AppServer, roomId: string, botId: string, kind: BanterKind, delayMs: number, answer = false): void {
  later(roomId, delayMs, (room) => {
    const table = tables.get(roomId);
    const bot = room.players.find((p) => p.id === botId);
    if (!table || !bot?.bot || bot.seat === null) return;
    const now = Date.now();
    if (now - (table.spoke.get(botId) ?? 0) < (answer ? HIT_GAP_MS : SELF_GAP_MS)) return;
    if (!answer && now - table.spokeAt < TABLE_GAP_MS) return;
    table.spokeAt = now;
    table.spoke.set(botId, now);
    const character = whoPlays(bot);
    io.to(roomId).emit("club:banter", {
      roomId,
      line: { id: generateRequestId(), from: botId, character, kind, n: Math.floor(Math.random() * banterCount(character, kind)), at: now },
    });
  });
}

function toss(io: AppServer, roomId: string, botId: string, targetId: string, item: ThrowItem, delayMs: number): void {
  later(roomId, delayMs, (room) => {
    const thrower = room.players.find((p) => p.id === botId);
    if (!thrower?.bot || thrower.seat === null) return;
    try {
      const thrown = throwAt(room, botId, targetId, item);
      if (!thrown) return;
      broadcastThrow(io, roomId, thrown);
      // Another Regular minds it too, but doesn't answer: two of them would
      // never stop.
      if (feelThrow(room, targetId, item)) void broadcastRoomState(io, roomId);
    } catch {
      // Whoever it was for has gone.
    }
  });
}

/** Something a person threw at someone. If that's a Regular the server
 * plays, it feels it, says so, and quite possibly returns it. */
export function onThrown(io: AppServer, room: RoomState, thrown: TableThrow): void {
  const bot = room.players.find((p) => p.id === thrown.to);
  if (!bot?.bot) return;
  const wasSteaming = moodOf(room, bot.id) === "steaming";
  const wasMerry = moodOf(room, bot.id) === "merry";
  if (feelThrow(room, bot.id, thrown.item)) void broadcastRoomState(io, room.id);
  const table = tables.get(room.id);
  if (!table || !talking(room)) return;
  const m = mannersOf(bot);
  const mood = moodOf(room, bot.id);
  const unkind = UNKIND.has(thrown.item);
  const beat = (650 + Math.random() * 700) * m.quick;
  // Said once it's landed (THROW_FLIGHT_MS), not before.
  const landed = 700;

  if (mood === "steaming" && !wasSteaming) say(io, room.id, bot.id, "steaming", landed + 250, true);
  else if (mood === "merry" && !wasMerry) say(io, room.id, bot.id, "merry", landed + 250, true);
  else if (chance(0.45 + m.talk * 0.55)) say(io, room.id, bot.id, unkind ? "hit" : thrown.item === "ice" ? "ice" : "gift", landed + beat * 0.3, true);

  const now = Date.now();
  if (now - (table.threwAt.get(bot.id) ?? 0) < BACK_GAP_MS) return;
  const heat = mood === "steaming" ? 0.35 : mood === "needled" ? 0.2 : 0;
  if (unkind && chance(m.back * 0.8 + heat)) {
    table.threwAt.set(bot.id, now);
    // The more it's been hit, the more comes back.
    const count = m.volley ? Math.min(4, 1 + Math.floor(thrown.n / 2)) : thrown.n >= 5 ? 2 : 1;
    for (let i = 0; i < count; i++) toss(io, room.id, bot.id, thrown.from, pick(m.arsenal), landed + beat + i * 190);
    say(io, room.id, bot.id, "back", landed + beat - 100, false);
  } else if (!unkind && thrown.item !== "ice" && chance(0.3)) {
    // Good manners go both ways.
    table.threwAt.set(bot.id, now);
    toss(io, room.id, bot.id, thrown.from, thrown.item === "drink" ? "drink" : "rose", landed + beat + 500);
  }
}

/** Runs on every broadcast of a table with AI players, before it's sent
 * (see botDriver): what's new, and whether anyone has something to say. */
export function syncTalk(io: AppServer, room: RoomState): void {
  const bots = seatedBots(room);
  let table = tables.get(room.id);
  if (!table) {
    table = {
      hand: room.hand.handNumber, ended: room.hand.handNumber, shown: 0, allIn: new Set(), chips: new Map(),
      spokeAt: 0, spoke: new Map(), threwAt: new Map(), timers: new Set(),
    };
    tables.set(room.id, table);
  }
  const { hand } = room;

  if (hand.handNumber !== table.hand) {
    table.hand = hand.handNumber;
    table.allIn.clear();
    newHandMoods(room);
  }

  for (const bot of bots) {
    const had = table.chips.get(bot.id);
    if (had === undefined) say(io, room.id, bot.id, "sit", 900 + Math.random() * 500);
    else if (had === 0 && bot.chips > 0 && room.status !== "in-hand") say(io, room.id, bot.id, "rebuy", 900, true);
    // Mid-hand a stack is only nought because it's all in.
    if (room.status !== "in-hand") table.chips.set(bot.id, bot.chips);
    else if (had === undefined) table.chips.set(bot.id, Math.max(1, bot.chips));
  }
  for (const id of table.chips.keys()) if (!bots.some((p) => p.id === id)) table.chips.delete(id);

  if (room.status === "in-hand") {
    for (const bot of bots) {
      if (bot.handStatus !== "all-in" || table.allIn.has(bot.id)) continue;
      table.allIn.add(bot.id);
      if (chance(mannersOf(bot).talk * 0.75)) say(io, room.id, bot.id, "allin", 700);
    }
  }

  if (hand.phase === "hand-complete" && hand.result && table.ended !== hand.handNumber) {
    table.ended = hand.handNumber;
    settle(io, room);
  }
  if (hand.phase === "hand-complete" && table.shown !== hand.handNumber) shown(io, room, table);
}

/** The hand's over: how it went for each of them. */
function settle(io: AppServer, room: RoomState): void {
  const { hand } = room;
  const bb = Math.max(1, room.settings.bigBlind);
  const won = new Map<string, number>();
  for (const board of [hand.result, hand.secondBoard?.result]) {
    for (const w of board?.winners ?? []) won.set(w.playerId, (won.get(w.playerId) ?? 0) + w.amount);
  }
  const contested = Object.keys(hand.result?.revealedHands ?? {}).length >= 2;
  const net = (p: Player) => ((won.get(p.id) ?? 0) - p.totalCommittedThisHand) / bb;
  const bots = seatedBots(room).filter((p) => p.totalCommittedThisHand > 0);
  for (const bot of bots) feelResult(room, bot.id, net(bot));

  // The winner first, once its celebration is under way; then whoever it hurt.
  const winner = bots.filter((p) => net(p) > 0).sort((a, b) => net(b) - net(a))[0];
  if (winner) {
    const talk = mannersOf(winner).talk;
    if (contested && net(winner) >= 15 && chance(0.35 + talk * 0.6)) say(io, room.id, winner.id, "win", 1_700);
    else if (!contested && net(winner) >= 3 && chance(talk * 0.4)) say(io, room.id, winner.id, "steal", 1_100);
  }
  const loser = bots.filter((p) => net(p) <= -20).sort((a, b) => net(a) - net(b))[0];
  if (!loser) return;
  const gone = loser.chips <= 0 && !loser.pendingChipTopUp;
  const m = mannersOf(loser);
  if (gone && !room.settings.botRebuy && !room.run?.cases) say(io, room.id, loser.id, "bust", 2_400, true);
  else if (!gone && chance(0.25 + m.talk * 0.6)) say(io, room.id, loser.id, "lose", winner ? 2_600 : 1_900, true);

  // Sore loser: something flies at whoever took it.
  const taker = [...won].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (taker && taker !== loser.id && moodOf(room, loser.id) && chance(m.back * 0.6)) {
    toss(io, room.id, loser.id, taker, pick(m.arsenal), 2_900);
  }
}

/** Someone took the pot when everyone folded, then turned their cards
 * over: whoever had chips in it takes it to heart. */
function shown(io: AppServer, room: RoomState, table: Table): void {
  const { hand } = room;
  if (!hand.result || Object.keys(hand.result.revealedHands).length > 0) return;
  const winner = room.players.find((p) => p.holeCardsRevealed && hand.result!.winners.some((w) => w.playerId === p.id));
  if (!winner || winner.bot) return;
  table.shown = hand.handNumber;
  const stung = seatedBots(room).filter((p) => p.totalCommittedThisHand >= room.settings.bigBlind);
  for (const bot of stung) feelShown(room, bot.id);
  const speaker = stung.sort((a, b) => b.totalCommittedThisHand - a.totalCommittedThisHand)[0];
  if (speaker) say(io, room.id, speaker.id, "shown", 900, true);
}

/** Everything kept about a table's talk, dropped. */
export function forgetTalk(roomId: string): void {
  for (const timer of tables.get(roomId)?.timers ?? []) clearTimeout(timer);
  tables.delete(roomId);
  forgetMoods(roomId);
}
