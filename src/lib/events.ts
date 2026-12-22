/**
 * Real-time event contract shared by server and client.
 *
 * Naming convention: client -> server events are commands ("room:create",
 * "action:submit"); server -> client events are facts that already
 * happened ("room:state", "buyin:requested"). The client never mutates
 * game state locally from a command; it always waits for the server's
 * broadcast to update the UI (server is the single source of truth).
 */

import type { ActionRequest, BuyInRequestType, ClientRoomView, RoomSettings, RunItChoice, SeatNumber } from "./types";
import type { CharacterId } from "./characters";
import type { CallKind, TableThrow, ThrowItem } from "./club";
import type { BotDifficulty } from "./bots";
import type { Banter } from "./banter";
import type { Tell } from "./backRoom";

// ---- Client -> Server ----

export interface ClientToServerEvents {
  "room:create": (
    /** `vipPass`: the passcode for G-Money's or Cindy's name, needed only for those. */
    /** `run`: a game in the Back Room instead (an index into STAGES); it
     * has its own settings. */
    payload: { displayName: string; settings: Partial<RoomSettings>; character?: CharacterId | null; vipPass?: string; run?: number },
    ack: (res: { ok: true; roomId: string; playerId: string; playerToken: string } | { ok: false; error: string; code?: "vip-pass" }) => void
  ) => void;

  "room:join": (
    /** `character`: the Regular picked on this device before joining — see
     * player:setCharacter. Omitted keeps whatever the seat already has. */
    payload: { roomId: string; displayName: string; playerToken?: string; character?: CharacterId | null; vipPass?: string },
    ack: (
      res:
        | { ok: true; playerId: string; playerToken: string }
        // "name-taken": someone at the table already has that name — which
        // may be this very person, from another browser (see seatClaim:*).
        // "vip-pass": the name is G-Money's or Cindy's and its passcode was missing or wrong.
        | { ok: false; error: string; code?: "name-taken" | "vip-pass" }
    ) => void
  ) => void;

  /** Is this name's passcode right? (Any name but G-Money's and Cindy's is
   * fine without one.) Asked before the player picks a Regular; opening or
   * joining a table checks again. */
  "vip:check": (
    payload: { displayName: string; vipPass?: string },
    ack: (res: { ok: true } | { ok: false; error: string }) => void
  ) => void;

  /** "That taken name is me — give me my seat back." Opens a request that
   * the host answers; the asker hears back via seatClaim:approved/rejected. */
  "seatClaim:request": (
    payload: { roomId: string; displayName: string },
    ack: (res: { ok: true } | { ok: false; error: string }) => void
  ) => void;

  /** The asker changed their mind. */
  "seatClaim:cancel": (
    payload: { roomId: string },
    ack: (res: { ok: true } | { ok: false; error: string }) => void
  ) => void;

  /** The host's answer. `reason` is shown to the asker when rejecting. */
  "seatClaim:resolve": (
    payload: { roomId: string; claimId: string; approve: boolean; reason?: string },
    ack: (res: { ok: true } | { ok: false; error: string }) => void
  ) => void;

  /** The player is walking away from the table (the "Leave table" button).
   * Their seat, chips and token are kept — they're just marked offline, the
   * same as a dropped connection, and stop receiving this room's state. */
  "room:leave": (
    payload: { roomId: string },
    ack: (res: { ok: true } | { ok: false; error: string }) => void
  ) => void;

  "buyin:request": (
    payload: { roomId: string; amount: number; type: BuyInRequestType },
    ack: (res: { ok: true } | { ok: false; error: string }) => void
  ) => void;

  "buyin:resolve": (
    payload: { roomId: string; requestId: string; approve: boolean },
    ack: (res: { ok: true } | { ok: false; error: string }) => void
  ) => void;

  "host:updateSettings": (
    payload: { roomId: string; settings: Partial<RoomSettings> },
    ack: (res: { ok: true } | { ok: false; error: string }) => void
  ) => void;

  "host:startHand": (
    payload: { roomId: string },
    ack: (res: { ok: true } | { ok: false; error: string }) => void
  ) => void;

  "host:removePlayer": (
    payload: { roomId: string; playerId: string },
    ack: (res: { ok: true } | { ok: false; error: string }) => void
  ) => void;

  "host:transferOwnership": (
    payload: { roomId: string; playerId: string },
    ack: (res: { ok: true } | { ok: false; error: string }) => void
  ) => void;

  /** Seats an AI player (see src/server/ai): at `seat`, or the first open
   * one; as `character`, or any Regular nobody has. Host only. */
  "host:addBot": (
    payload: { roomId: string; seat?: SeatNumber; difficulty: BotDifficulty; character?: CharacterId | null },
    ack: (res: { ok: true; playerId: string } | { ok: false; error: string }) => void
  ) => void;

  /** Takes an AI player off the table — straight away, or after the hand
   * it's playing (`leaving`). Host only. */
  "host:removeBot": (
    payload: { roomId: string; playerId: string },
    ack: (res: { ok: true; leaving: boolean } | { ok: false; error: string }) => void
  ) => void;

  "seat:take": (
    payload: { roomId: string; seat: SeatNumber },
    ack: (res: { ok: true } | { ok: false; error: string }) => void
  ) => void;

  "player:sitOut": (
    payload: { roomId: string; sittingOut: boolean },
    ack: (res: { ok: true } | { ok: false; error: string }) => void
  ) => void;

  /** Picks which of the Regulars this player appears as (null clears it).
   * Cosmetic only. Mid-hand picks wait for the next deal. */
  "player:setCharacter": (
    payload: { roomId: string; character: CharacterId | null },
    ack: (res: { ok: true } | { ok: false; error: string }) => void
  ) => void;

  /** The Regulars someone at this table already has (one per player). */
  "room:characters": (
    payload: { roomId: string },
    ack: (res: { ok: true; taken: CharacterId[] } | { ok: false; error: string }) => void
  ) => void;

  "action:submit": (
    payload: { roomId: string; action: ActionRequest },
    ack: (res: { ok: true } | { ok: false; error: string }) => void
  ) => void;

  "chat:send": (
    payload: { roomId: string; text: string },
    ack: (res: { ok: true } | { ok: false; error: string }) => void
  ) => void;

  /** Asks for the current authoritative snapshot without the side effects of
   * room:join (no display-name validation, no room-wide toast/broadcast
   * unless a genuine disconnect->reconnect transition is happening). Used
   * to resync after a mobile tab was backgrounded, on window focus, and on
   * the underlying socket reconnecting. */
  "room:resync": (
    payload: { roomId: string; playerToken?: string },
    ack: (res: { ok: true; view: ClientRoomView } | { ok: false; error: string }) => void
  ) => void;

  "runIt:choose": (
    payload: { roomId: string; choice: RunItChoice },
    ack: (res: { ok: true } | { ok: false; error: string }) => void
  ) => void;

  /** The club (see lib/club.ts): never touches chips or the hand. A call
   * from the rail on the next card's colour or who takes the pot. */
  "club:call": (
    payload: { roomId: string; kind: CallKind; pick: string },
    ack: (res: { ok: true } | { ok: false; error: string }) => void
  ) => void;

  /** Something thrown at another seated player's avatar. */
  "club:throw": (
    payload: { roomId: string; targetId: string; item: ThrowItem },
    ack: (res: { ok: true } | { ok: false; error: string }) => void
  ) => void;

  /** After a hand that ended before the river: the cards that would have come. */
  "club:rabbit": (
    payload: { roomId: string },
    ack: (res: { ok: true } | { ok: false; error: string }) => void
  ) => void;

  /** The winner of an uncontested pot turning their cards over. */
  "club:show": (
    payload: { roomId: string },
    ack: (res: { ok: true } | { ok: false; error: string }) => void
  ) => void;
}

// ---- Server -> Client ----

export interface ServerToClientEvents {
  /** Full authoritative room snapshot, sent on connect/join and after every mutation. */
  "room:state": (view: ClientRoomView) => void;
  "room:error": (payload: { message: string }) => void;
  /** Things thrown since the last one of these, for everyone at the table. */
  "club:thrown": (payload: { roomId: string; throws: TableThrow[] }) => void;
  /** A line from one of the AI players' Regulars, for everyone at the table. */
  "club:banter": (payload: { roomId: string; line: Banter }) => void;
  /** A Regular's tell slipping out, in the Back Room. */
  "club:tell": (payload: { roomId: string; tell: Tell }) => void;
  "room:closed": (payload: { reason: string }) => void;
  /** Sent only to the specific player the host just removed, on their own
   * (still-open) connection — distinct from "room:closed", which is about
   * the whole room. Tells that one client to reset back to a fresh join. */
  "you:removed": (payload: { reason: string }) => void;
  "toast": (payload: { message: string; variant?: "default" | "success" | "error" }) => void;
  /** To the asker only: the seat is theirs — this token now opens it. */
  "seatClaim:approved": (payload: { roomId: string; playerToken: string }) => void;
  /** To the asker only: turned down, with the host's reason. */
  "seatClaim:rejected": (payload: { roomId: string; reason: string }) => void;
}

// Not used (single-process server); reserved for future horizontal scaling
// (e.g. broadcasting between server instances behind a shared adapter).
export type InterServerEvents = Record<string, never>;

export interface SocketData {
  roomId?: string;
  playerId?: string;
  playerToken?: string;
}
