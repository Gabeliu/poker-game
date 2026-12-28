import type { ClientRoomView } from "./types";

/** A table for one: a Back Room game, or the Academy. Nobody to invite, no
 * seats to give out, nothing for a host to run. */
export const isSolo = (room: Pick<ClientRoomView, "run" | "academy">): boolean => Boolean(room.run || room.academy);
