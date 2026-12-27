import type { Server } from "socket.io";
import type { ClientToServerEvents, InterServerEvents, ServerToClientEvents, SocketData } from "@/lib/events";
import type { TableThrow } from "@/lib/club";
import { buildClientView } from "@/server/services/roomService";
import { clearRoomTurnTimer, roomStore } from "@/server/services/roomStore";
import { continueRunout, forceTimeoutAction, resolveRunItByTimeout, startHand } from "@/server/engine/handEngine";
import { getStartHandError } from "@/server/engine/seats";
import { settleClub } from "@/server/services/clubService";
import { logFinishedHand } from "@/server/services/playLog";
import { tidyBots } from "@/server/ai/botService";
import { syncAssist } from "@/server/services/assistant";
import { syncBackRoom } from "@/server/services/backRoom";
import { forgetSeatChanges, nextSeatChange, settleSeats } from "@/server/services/seatService";
import { followAcademy, isHeld, syncAcademy } from "@/server/academy/table";
import { announceRemoval } from "./removal";

type AppServer = Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;

/** Sees every broadcast as it goes out, after its version is set: the AI
 * players' driver (socket/botDriver.ts), which is how they notice the
 * table change and know when it's their turn. */
type BroadcastWatcher = (io: AppServer, roomId: string) => void;
let watcher: BroadcastWatcher | null = null;
export function watchBroadcasts(watch: BroadcastWatcher): void {
  watcher = watch;
}

/** Sends every connected socket in a room its own personalized view (hole cards hidden from others). */
export async function broadcastRoomState(io: AppServer, roomId: string): Promise<void> {
  const room = roomStore.get(roomId);
  if (!room) return;
  // A Back Room game takes note of a finished hand: blinds, won, lost.
  syncBackRoom(room);
  // At the Academy nobody's on a clock while the coach is talking.
  syncAcademy(room);
  // Seats the host has changed, once the hand they were waiting on is over.
  syncSeats(io, roomId);
  // AI players that have to go (out of chips, or asked to) leave the table
  // once nothing of theirs is in play. No AI players, nothing happens.
  tidyBots(room);
  // G-Money's strategist steps out when someone sits down who can't see it.
  syncAssist(room);
  // Every change to a room is broadcast, so this is where a finished hand
  // (or a newly eligible table) starts its countdown to the next deal.
  syncAutoDeal(io, roomId);
  // And the club catches up with whatever the hand just did (a street out,
  // a pot won), in this same update.
  settleClub(room);
  // A finished hand goes in the owner's player log (once; never waited on).
  logFinishedHand(room);

  // Bumped once per broadcast (not per resync ack — see room:resync in
  // handlers.ts) so a client can tell a stale snapshot from the current one.
  roomStore.bumpVersion(roomId);
  watcher?.(io, roomId);
  followAcademy(room);

  const sockets = await io.in(roomId).fetchSockets();
  for (const socket of sockets) {
    // Only connections currently linked to a player *in this room* get its
    // state. A socket still subscribed here but since linked elsewhere would
    // otherwise be sent this room's view under another room's player id.
    const loc = roomStore.getSocketLocation(socket.id);
    if (!loc || loc.roomId !== roomId) continue;
    socket.emit("room:state", buildClientView(room, loc.playerId));
  }
}

const seatTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** Makes the seat changes that are due, and comes back for any that aren't
 * yet. Called with `dealing` just before a hand is dealt, whoever deals it:
 * the button and blinds then go by where everyone is now. */
export function syncSeats(io: AppServer, roomId: string, dealing = false): void {
  clearTimeout(seatTimers.get(roomId));
  seatTimers.delete(roomId);
  const room = roomStore.get(roomId);
  if (!room) return forgetSeatChanges(roomId);
  const claims = room.seatClaims ?? [];
  for (const gone of settleSeats(room, Date.now(), dealing)) {
    announceRemoval(io, roomId, gone, claims.filter((c) => c.playerId === gone.id));
  }
  const due = nextSeatChange(room);
  if (due === null) return;
  const timer = setTimeout(() => {
    seatTimers.delete(roomId);
    void broadcastRoomState(io, roomId);
  }, Math.max(0, due - Date.now()));
  timer.unref?.();
  seatTimers.set(roomId, timer);
}

/** Throws pour in, from several players at once. The first is sent straight
 * away; whatever follows within this long goes out together. They travel on
 * their own, not in the room's state: see TableThrow. */
const THROW_GATHER_MS = 100;
const gathering = new Map<string, TableThrow[]>();

export function broadcastThrow(io: AppServer, roomId: string, thrown: TableThrow): void {
  const waiting = gathering.get(roomId);
  if (waiting) waiting.push(thrown);
  else sendThrows(io, roomId, [thrown]);
}

function sendThrows(io: AppServer, roomId: string, throws: TableThrow[]): void {
  io.to(roomId).emit("club:thrown", { roomId, throws });
  const next: TableThrow[] = [];
  gathering.set(roomId, next);
  setTimeout(() => {
    gathering.delete(roomId);
    if (next.length) sendThrows(io, roomId, next);
  }, THROW_GATHER_MS);
}

/** How long a finished hand stays on screen before auto-deal deals the
 * next: long enough to read the result, and after a showdown for the
 * winner's show to play out. */
const AUTO_DEAL_AFTER_FOLD_MS = 4_000;
const AUTO_DEAL_AFTER_SHOWDOWN_MS = 7_000;
/** One against one there are more folds and nobody else to wait for. */
const AUTO_DEAL_AFTER_FOLD_SOLO_MS = 2_800;

/**
 * Starts, keeps or cancels the countdown to the next hand. It runs only
 * between hands, with auto-deal on and enough players to deal to; if any of
 * that stops being true it's called off (the host can still deal by hand),
 * and it starts again once it's true again.
 */
function syncAutoDeal(io: AppServer, roomId: string): void {
  const room = roomStore.get(roomId);
  if (!room) return;
  const due = Boolean(room.settings.autoDeal) && room.hand.phase === "hand-complete" && getStartHandError(room.players) === null;
  if (!due) {
    if (room.hand.nextHandAt != null) room.hand.nextHandAt = null;
    roomStore.clearAutoDealTimer(roomId);
    return;
  }
  if (room.hand.nextHandAt != null) return;

  const showdown = Object.keys(room.hand.result?.revealedHands ?? {}).length >= 2;
  room.hand.nextHandAt = Date.now() + (showdown ? AUTO_DEAL_AFTER_SHOWDOWN_MS : room.run ? AUTO_DEAL_AFTER_FOLD_SOLO_MS : AUTO_DEAL_AFTER_FOLD_MS);
  const handNumber = room.hand.handNumber;
  const timer = setTimeout(() => {
    const current = roomStore.get(roomId);
    // Dealt by hand in the meantime, or no longer wanted: nothing to do.
    if (!current || current.hand.handNumber !== handNumber || current.hand.phase !== "hand-complete") return;
    syncSeats(io, roomId, true);
    if (!current.settings.autoDeal || getStartHandError(current.players) !== null) {
      current.hand.nextHandAt = null;
      void broadcastRoomState(io, roomId);
      return;
    }
    try {
      roomStore.clearRevealTimer(roomId);
      startHand(current, roomStore.replaceDeck(roomId), { paced: true });
    } catch {
      current.hand.nextHandAt = null;
    }
    void broadcastRoomState(io, roomId);
    scheduleTurnTimer(io, roomId);
    scheduleHandFlowTimer(io, roomId);
  }, room.hand.nextHandAt - Date.now());
  roomStore.setAutoDealTimer(roomId, timer);
}

/**
 * Ensures exactly one timer is running for a room's current turn. Called
 * after any mutation that could change whose turn it is. When the timer
 * fires, it auto-checks/folds the stalled player server-side (never trusts
 * the client to enforce this) and re-broadcasts.
 */
export function scheduleTurnTimer(io: AppServer, roomId: string): void {
  const room = roomStore.get(roomId);
  if (!room || !room.hand.activePlayerId) return;
  // No deadline, no clock (the Academy): not the last player's either.
  if (!room.hand.turnDeadline) return clearRoomTurnTimer(roomId);

  const delay = Math.max(0, room.hand.turnDeadline - Date.now());
  const timer = setTimeout(() => {
    const current = roomStore.get(roomId);
    if (!current || !current.hand.activePlayerId) return;
    const deck = roomStore.getOrCreateDeck(roomId);
    forceTimeoutAction(current, deck, { paced: true });
    void broadcastRoomState(io, roomId);
    scheduleTurnTimer(io, roomId);
    scheduleHandFlowTimer(io, roomId);
  }, delay);

  roomStore.setTurnTimer(roomId, timer);
}

/**
 * Ensures exactly one timer is running for a room's in-flight run-it
 * decision or paced all-in reveal — mirrors scheduleTurnTimer's discipline
 * exactly: re-fetch live room state inside the callback (never close over a
 * stale reference), verify nothing has already superseded what this timer
 * was scheduled for before acting, then broadcast and reschedule. Uses its
 * own timer slot (roomStore.setRevealTimer) so it can never collide with
 * the per-turn action timer above.
 */
export function scheduleHandFlowTimer(io: AppServer, roomId: string): void {
  const room = roomStore.get(roomId);
  if (!room) return;

  const decisionDeadline = room.hand.runItDecision?.deadline ?? null;
  const nextRevealAt = room.hand.runout?.nextRevealAt ?? null;
  const target = decisionDeadline ?? nextRevealAt;
  if (target == null || isHeld(room)) {
    roomStore.clearRevealTimer(roomId);
    return;
  }

  const handNumber = room.hand.handNumber;
  const delay = Math.max(0, target - Date.now());
  const timer = setTimeout(() => {
    const current = roomStore.get(roomId);
    if (!current || current.hand.handNumber !== handNumber) return;

    if (decisionDeadline !== null) {
      // Something (an early "once" choice) may have already resolved this
      // exact decision before the timer fired — only act if it's still the
      // same pending decision.
      if (current.hand.runItDecision?.deadline === decisionDeadline) {
        resolveRunItByTimeout(current);
      }
    } else if (nextRevealAt !== null && current.hand.runout?.nextRevealAt === nextRevealAt) {
      const deck = roomStore.getOrCreateDeck(roomId);
      continueRunout(current, deck);
    }

    void broadcastRoomState(io, roomId);
    scheduleHandFlowTimer(io, roomId);
  }, delay);

  roomStore.setRevealTimer(roomId, timer);
}
