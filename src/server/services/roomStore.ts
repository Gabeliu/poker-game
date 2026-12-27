import type { RoomState } from "@/lib/types";
import { Deck } from "@/server/engine/deck";

/**
 * In-memory, single-process authoritative store for all room state.
 *
 * This is intentionally not backed by an external database: rooms are
 * ephemeral private tables (home-game style), chips are virtual, and there
 * is no requirement for state to survive a server restart. If this ever
 * needs to run across multiple server instances, the pieces that would
 * need to move to a shared store (e.g. Redis) are exactly what's isolated
 * here: `rooms`, `decks`, and the socket.io adapter.
 */

/** How long a Back Room game, or a table at the Academy, waits for its one
 * player. */
const SOLO_IDLE_MS = 45 * 60 * 1000;

const rooms = new Map<string, RoomState>();
const decks = new Map<string, Deck>();
/** roomId -> playerToken -> playerId, used to reattach a reconnecting client to their existing seat. */
const playerTokensByRoom = new Map<string, Map<string, string>>();
/** socket.id -> current room/player, used to clean up on disconnect. */
const socketLocations = new Map<string, { roomId: string; playerId: string }>();
/** Seat-claim id -> the connection that asked (not a player, so it has no
 * socketLocation), and back again — to answer them, and to drop the claim if
 * they go away before it's answered. */
const claimSockets = new Map<string, { socketId: string; roomId: string }>();
const claimBySocket = new Map<string, string>();
/** roomId -> active turn timer, so we can clear it when the turn changes. */
const turnTimers = new Map<string, ReturnType<typeof setTimeout>>();
/** roomId -> active reveal/runout timer (all-in staged reveal, run-it decision) — a
 * separate slot from turnTimers so the two systems can never clobber each other. */
const revealTimers = new Map<string, ReturnType<typeof setTimeout>>();
/** roomId -> the pending automatic deal of the next hand. */
const autoDealTimers = new Map<string, ReturnType<typeof setTimeout>>();
/** roomId -> monotonic broadcast counter, so a client can tell a stale snapshot
 * (e.g. a slow resync ack landing after a newer push) from the current one. */
const stateVersions = new Map<string, number>();
/** roomId -> when every player in it went offline; cleared as soon as anyone
 * comes back. Lets idle rooms be reaped instead of living in memory forever. */
const emptySince = new Map<string, number>();

export const roomStore = {
  get(roomId: string): RoomState | undefined {
    return rooms.get(roomId);
  },
  set(roomId: string, room: RoomState): void {
    rooms.set(roomId, room);
  },
  delete(roomId: string): void {
    rooms.delete(roomId);
    decks.delete(roomId);
    playerTokensByRoom.delete(roomId);
    stateVersions.delete(roomId);
    emptySince.delete(roomId);
    for (const [claimId, entry] of [...claimSockets]) {
      if (entry.roomId === roomId) roomStore.unlinkClaim(claimId);
    }
    clearTurnTimer(roomId);
    clearRevealTimer(roomId);
    roomStore.clearAutoDealTimer(roomId);
  },
  has(roomId: string): boolean {
    return rooms.has(roomId);
  },
  /** How many tables currently exist (in play or idle, until reaped). */
  size(): number {
    return rooms.size;
  },
  all(): IterableIterator<RoomState> {
    return rooms.values();
  },

  getOrCreateDeck(roomId: string): Deck {
    let deck = decks.get(roomId);
    if (!deck) {
      deck = new Deck();
      decks.set(roomId, deck);
    }
    return deck;
  },
  replaceDeck(roomId: string, deck: Deck = new Deck()): Deck {
    decks.set(roomId, deck);
    return deck;
  },

  registerToken(roomId: string, token: string, playerId: string): void {
    let map = playerTokensByRoom.get(roomId);
    if (!map) {
      map = new Map();
      playerTokensByRoom.set(roomId, map);
    }
    map.set(token, playerId);
  },
  resolveToken(roomId: string, token: string): string | undefined {
    return playerTokensByRoom.get(roomId)?.get(token);
  },
  /** Retires every token that opens a given seat — used when the seat is
   * handed to another browser, so the old one can't walk back in beside it. */
  revokeTokensForPlayer(roomId: string, playerId: string): void {
    const map = playerTokensByRoom.get(roomId);
    if (!map) return;
    for (const [token, id] of [...map]) if (id === playerId) map.delete(token);
  },

  linkClaim(claimId: string, socketId: string, roomId: string): void {
    claimSockets.set(claimId, { socketId, roomId });
    claimBySocket.set(socketId, claimId);
  },
  /** Forgets who asked for a claim, returning their socket id if known. */
  unlinkClaim(claimId: string): string | undefined {
    const entry = claimSockets.get(claimId);
    claimSockets.delete(claimId);
    if (entry && claimBySocket.get(entry.socketId) === claimId) claimBySocket.delete(entry.socketId);
    return entry?.socketId;
  },
  /** The claim a connection has waiting, if any. */
  claimForSocket(socketId: string): { claimId: string; roomId: string } | undefined {
    const claimId = claimBySocket.get(socketId);
    const entry = claimId ? claimSockets.get(claimId) : undefined;
    return claimId && entry ? { claimId, roomId: entry.roomId } : undefined;
  },

  linkSocket(socketId: string, roomId: string, playerId: string): void {
    socketLocations.set(socketId, { roomId, playerId });
  },
  unlinkSocket(socketId: string): { roomId: string; playerId: string } | undefined {
    const loc = socketLocations.get(socketId);
    socketLocations.delete(socketId);
    return loc;
  },
  getSocketLocation(socketId: string) {
    return socketLocations.get(socketId);
  },
  /** The connections currently acting as a given player (a player can have
   * more than one open: a second tab, or a reconnect that hasn't timed out). */
  socketsForPlayer(roomId: string, playerId: string): string[] {
    const found: string[] = [];
    for (const [socketId, loc] of socketLocations) {
      if (loc.roomId === roomId && loc.playerId === playerId) found.push(socketId);
    }
    return found;
  },
  /** Unlinks every socket currently mapped to a given player in a room —
   * used when the host removes someone, so their (still-open) connection
   * stops being treated as that now-nonexistent player for every future
   * broadcast and action. Returns the affected socket ids so the caller can
   * also make them leave the io room and notify them. */
  unlinkPlayer(roomId: string, playerId: string): string[] {
    const affected: string[] = [];
    for (const [socketId, loc] of socketLocations) {
      if (loc.roomId === roomId && loc.playerId === playerId) {
        socketLocations.delete(socketId);
        affected.push(socketId);
      }
    }
    return affected;
  },

  setTurnTimer(roomId: string, timer: ReturnType<typeof setTimeout>): void {
    clearTurnTimer(roomId);
    turnTimers.set(roomId, timer);
  },

  setRevealTimer(roomId: string, timer: ReturnType<typeof setTimeout>): void {
    clearRevealTimer(roomId);
    revealTimers.set(roomId, timer);
  },
  clearRevealTimer(roomId: string): void {
    clearRevealTimer(roomId);
  },

  setAutoDealTimer(roomId: string, timer: ReturnType<typeof setTimeout>): void {
    roomStore.clearAutoDealTimer(roomId);
    autoDealTimers.set(roomId, timer);
  },
  clearAutoDealTimer(roomId: string): void {
    const existing = autoDealTimers.get(roomId);
    if (existing) clearTimeout(existing);
    autoDealTimers.delete(roomId);
  },

  /** Call when the last connected player in a room drops. */
  markEmpty(roomId: string, now: number = Date.now()): void {
    if (!emptySince.has(roomId)) emptySince.set(roomId, now);
  },
  /** Call whenever any player (re)connects to a room. */
  markActive(roomId: string): void {
    emptySince.delete(roomId);
  },
  /** Deletes every room that has had nobody connected for longer than
   * `maxIdleMs`, returning the ids removed. */
  reapIdleRooms(maxIdleMs: number, now: number = Date.now()): string[] {
    const reaped: string[] = [];
    for (const [roomId, since] of [...emptySince]) {
      // Nobody else is coming back to a Back Room game: it's kept for a
      // reload or a dropped phone, not for the evening.
      const { run, academy } = rooms.get(roomId) ?? {};
      const keep = academy ? Math.min(maxIdleMs, SOLO_IDLE_MS) : !run ? maxIdleMs : Math.min(maxIdleMs, run.status === "playing" ? SOLO_IDLE_MS : 0);
      if (now - since >= keep) {
        roomStore.delete(roomId);
        reaped.push(roomId);
      }
    }
    return reaped;
  },

  /** Bumps and returns a room's broadcast version — call once per outgoing
   * `room:state` broadcast, before building views. */
  bumpVersion(roomId: string): number {
    const next = (stateVersions.get(roomId) ?? 0) + 1;
    stateVersions.set(roomId, next);
    return next;
  },
  getVersion(roomId: string): number {
    return stateVersions.get(roomId) ?? 0;
  },
};

function clearTurnTimer(roomId: string): void {
  const existing = turnTimers.get(roomId);
  if (existing) {
    clearTimeout(existing);
    turnTimers.delete(roomId);
  }
}

function clearRevealTimer(roomId: string): void {
  const existing = revealTimers.get(roomId);
  if (existing) {
    clearTimeout(existing);
    revealTimers.delete(roomId);
  }
}

export function clearRoomTurnTimer(roomId: string): void {
  clearTurnTimer(roomId);
}
