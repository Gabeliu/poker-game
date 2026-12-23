import type { Server } from "socket.io";
import type { ClientToServerEvents, InterServerEvents, ServerToClientEvents, SocketData } from "@/lib/events";
import type { SeatClaim } from "@/lib/types";
import { logLeft } from "@/server/services/playLog";
import { roomStore } from "@/server/services/roomStore";

type AppServer = Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;

/** Cuts every connection currently acting as a player loose from them
 * (their sockets stay open, but are nobody at this table any more) and tells
 * each one why. */
export function evictPlayerSockets(io: AppServer, roomId: string, playerId: string, reason: string): void {
  for (const socketId of roomStore.unlinkPlayer(roomId, playerId)) {
    const evicted = io.sockets.sockets.get(socketId);
    if (!evicted) continue;
    void evicted.leave(roomId);
    evicted.data.roomId = undefined;
    evicted.data.playerId = undefined;
    evicted.data.playerToken = undefined;
    evicted.emit("you:removed", { reason });
  }
  logLeft(roomId, playerId);
}

/**
 * Tells everyone that needs telling once the host has removed someone. The
 * removed player's own connection stays open (they weren't disconnected) but
 * must stop being treated as a player who no longer exists here: otherwise
 * their client looks "still joined" and every action they take silently
 * fails, with no way back in. Anyone who was asking for that seat hears that
 * it's gone (`claims`: the requests that were waiting on it).
 */
export function announceRemoval(io: AppServer, roomId: string, player: { id: string; displayName: string }, claims: SeatClaim[]): void {
  evictPlayerSockets(io, roomId, player.id, "The host removed you from this table.");
  io.to(roomId).emit("toast", { message: `The host removed ${player.displayName}` });
  for (const claim of claims) {
    const askerSocketId = roomStore.unlinkClaim(claim.id);
    if (!askerSocketId) continue;
    io.to(askerSocketId).emit("seatClaim:rejected", {
      roomId,
      reason: "That seat was removed from the table — you can join under that name now.",
    });
  }
}
