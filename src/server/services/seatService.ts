import type { Player, RoomState, SeatNumber } from "@/lib/types";
import { MAX_SEATS } from "@/lib/types";
import { postSystemMessage } from "./chatService";
import { RoomServiceError, dealtIn, removePlayer, seatKeptFor } from "./roomService";

/**
 * The host rearranging the table: moving people and AI players to other
 * seats, and seeing people off.
 *
 * Blinds, the button and the order of play all go by seat, so nobody who's
 * been dealt in moves or leaves until the hand is over: it's noted on their
 * seat (`movingTo`, `leaving`), where everyone can see it coming, and
 * settleSeats carries it out before the next deal. An AI player goes where
 * it's put. A person is asked first (`seatAsk`), and nothing happens unless
 * they say yes. AI players leave their own way (ai/botService.ts).
 */

/** How long after a hand ends the changes waiting on it are made: the
 * result, and the winner's moment, are shown at the seats they belong to. */
export const SEATS_SETTLE_MS = 3_500;

const find = (room: RoomState, playerId: string): Player => {
  const player = room.players.find((p) => p.id === playerId);
  if (!player) throw new RoomServiceError("Player not found in this room.");
  return player;
};

function openSeat(room: RoomState, player: Player, seat: unknown): SeatNumber {
  if (typeof seat !== "number" || !Number.isInteger(seat) || seat < 0 || seat >= MAX_SEATS) {
    throw new RoomServiceError("That seat doesn't exist.");
  }
  if (player.seat === seat) throw new RoomServiceError("They're already in that seat.");
  if (room.players.some((p) => p.seat === seat)) throw new RoomServiceError("That seat is already taken.");
  if (seatKeptFor(room, seat, player.id)) throw new RoomServiceError("That seat is being kept for someone else.");
  return seat as SeatNumber;
}

/** Moves a player now, or once the hand they're in is over. */
function relocate(room: RoomState, player: Player, seat: SeatNumber): "moved" | "queued" {
  player.seatAsk = undefined;
  if (dealtIn(room, player)) {
    player.movingTo = seat;
    postSystemMessage(room, `${player.displayName} will change seats after this hand`);
    return "queued";
  }
  player.movingTo = undefined;
  player.seat = seat;
  postSystemMessage(room, `${player.displayName} changed seats`);
  return "moved";
}

/** The host picks a seat for someone. */
export function moveSeat(room: RoomState, hostId: string, playerId: string, seat: unknown): "moved" | "queued" | "asked" {
  const player = find(room, playerId);
  const to = openSeat(room, player, seat);
  if (player.leaving || player.bot?.leaving) throw new RoomServiceError("They're leaving after this hand.");
  if (player.bot || player.id === hostId) return relocate(room, player, to);
  player.movingTo = undefined;
  player.seatAsk = to;
  return "asked";
}

/** Calls a move off, whether it's still a question or already agreed: the
 * host for anyone, or the player themselves. */
export function cancelMove(room: RoomState, playerId: string): void {
  const player = find(room, playerId);
  player.seatAsk = undefined;
  player.movingTo = undefined;
}

/** What the player said to the host's question. */
export function answerSeatAsk(room: RoomState, playerId: string, accept: boolean): "moved" | "queued" | "declined" {
  const player = find(room, playerId);
  if (!accept) {
    cancelMove(room, playerId);
    return "declined";
  }
  const seat = player.seatAsk;
  if (seat === undefined) throw new RoomServiceError("The host isn't asking any more.");
  try {
    return relocate(room, player, openSeat(room, player, seat));
  } catch (err) {
    // Someone sat there meanwhile: the question's over either way.
    player.seatAsk = undefined;
    throw err;
  }
}

/** The host sees a person off: now, or once the hand they're in is over. */
export function seeOff(room: RoomState, playerId: string): "removed" | "leaving" {
  const player = find(room, playerId);
  if (dealtIn(room, player)) {
    if (!player.leaving) {
      player.leaving = true;
      cancelMove(room, playerId);
      postSystemMessage(room, `${player.displayName} will leave after this hand`);
    }
    return "leaving";
  }
  removePlayer(room, playerId);
  postSystemMessage(room, `The host removed ${player.displayName}`);
  return "removed";
}

/** The host thinks better of it. */
export function keepPlayer(room: RoomState, playerId: string): void {
  const player = find(room, playerId);
  const was = player.leaving || player.bot?.leaving;
  if (player.leaving) player.leaving = undefined;
  if (player.bot?.leaving) player.bot.leaving = undefined;
  if (was) {
    // (Kept out of the next deal once the hand was over: see below.)
    if (room.status !== "in-hand") player.sittingOut = false;
    postSystemMessage(room, `${player.displayName} is staying`);
  }
}

/** When each table's last hand ended, as first seen here. */
const handEnds = new Map<string, { hand: number; at: number }>();

const waiting = (p: Player) => p.movingTo !== undefined || p.leaving;

/**
 * Makes the changes that were waiting for a hand to end: a few seconds
 * after it has, or right away with `dealing`, so they're always in place
 * before the next hand's button and blinds are. Returns who's gone, for
 * their connections to be told.
 */
export function settleSeats(room: RoomState, now = Date.now(), dealing = false): Player[] {
  if (room.status === "in-hand" || !room.players.some(waiting)) return [];
  const ended = handEnds.get(room.id);
  if (!ended || ended.hand !== room.hand.handNumber) handEnds.set(room.id, { hand: room.hand.handNumber, at: now });
  // On their way out: not counted for the next deal.
  for (const p of room.players) if (p.leaving) p.sittingOut = true;
  if (!dealing && now < handEnds.get(room.id)!.at + SEATS_SETTLE_MS) return [];

  const gone: Player[] = [];
  for (const player of [...room.players]) {
    if (player.leaving) {
      removePlayer(room, player.id);
      postSystemMessage(room, `The host removed ${player.displayName}`);
      gone.push(player);
    } else if (player.movingTo !== undefined) {
      const seat = player.movingTo;
      player.movingTo = undefined;
      if (room.players.some((p) => p.seat === seat)) continue;
      player.seat = seat;
      postSystemMessage(room, `${player.displayName} changed seats`);
    }
  }
  return gone;
}

/** When the next change is due, if any is waiting on a hand that's over. */
export function nextSeatChange(room: RoomState): number | null {
  if (room.status === "in-hand" || !room.players.some(waiting)) return null;
  const ended = handEnds.get(room.id);
  return ended?.hand === room.hand.handNumber ? ended.at + SEATS_SETTLE_MS : null;
}

export function forgetSeatChanges(roomId: string): void {
  handEnds.delete(roomId);
}
