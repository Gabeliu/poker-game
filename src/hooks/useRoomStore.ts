"use client";

import { useMemo } from "react";
import { create } from "zustand";
import type {
  ActionRequest,
  BuyInRequestType,
  ClientRoomView,
  RoomSettings,
  RunItChoice,
  SeatNumber,
} from "@/lib/types";
import { clearStoredToken, getSocket, getStoredDisplayName, getStoredToken, storeToken } from "@/lib/socketClient";
import { getPresentationPrefs, storeCharacter } from "@/lib/presentationPrefs";
import type { CharacterId } from "@/lib/characters";
import { beatEveryone, type Progress } from "@/lib/backRoom";
import { earnedBy, type Entitlement } from "@/lib/entitlements";
import type { AcademySetup } from "@/lib/academy";
import type { BotDifficulty } from "@/lib/bots";
import type { CallKind, ThrowItem } from "@/lib/club";
import { useThrowStore } from "@/hooks/useThrowStore";
import { useBanterStore } from "@/hooks/useBanterStore";
import { getProgress, useProgress, useTellStore } from "@/hooks/useBackRoom";
import { getVipPass, vipOf } from "@/lib/vip";
import { activeLang } from "@/lib/i18n";
import { translateMessage } from "@/lib/i18n/messages";

type Ack = { ok: true } | { ok: false; error: string; code?: "name-taken" | "vip-pass" | "academy-locked" };

/** Where this browser stands on asking for a seat it has no token for (see
 * seatClaimService on the server): nothing asked, waiting on the host, given
 * the seat (and on the way in), or turned down with the host's reason. */
export interface SeatClaimState {
  status: "idle" | "pending" | "approved" | "rejected";
  /** The name whose seat was asked for. */
  name: string;
  /** The host's reason, when rejected. */
  reason: string;
}
const NO_SEAT_CLAIM: SeatClaimState = { status: "idle", name: "", reason: "" };

interface RoomStoreState {
  room: ClientRoomView | null;
  myPlayerId: string | null;
  connected: boolean;
  joinError: string | null;
  /** The name a join was just refused for because someone at the table
   * already has it — the cue to offer "that's me, ask for my seat back". */
  nameTaken: string | null;
  seatClaim: SeatClaimState;
  /** This player was just taken off a table (the host removed them, or their
   * seat went to another device): why, for the page to say. */
  removed: { roomId: string; reason: string } | null;
  toasts: { id: number; message: string; variant?: "default" | "success" | "error" }[];
  /** Bumped every time a resync (as opposed to a normal room:state push)
   * lands — presentation code (e.g. the transient status-pill labels) uses
   * this to reset its own diffing instead of comparing across the gap. */
  resyncNonce: number;
  /** The highest ClientRoomView.stateVersion applied so far — guards against
   * a slow resync ack landing after a newer room:state push already did. */
  appliedStateVersion: number;
  /** Server clock minus this browser's clock, in ms. A deadline from the
   * server, minus this, is the moment on the local clock when it falls due. */
  clockOffset: number;

  initListeners: () => void;
  /** Re-fetches the current authoritative snapshot without going through
   * room:join's side effects. Called on tab focus/visibility, network
   * "online", and the socket reconnecting — safe to call anytime, a no-op
   * if there's no room to resync. */
  resync: () => void;
  /** `run`: a game in the Back Room instead (lib/backRoom.ts). `academy`:
   * a practice table (lib/academy.ts). */
  createRoom: (displayName: string, settings: Partial<RoomSettings>, run?: number, academy?: AcademySetup) => Promise<Ack & { roomId?: string }>;
  joinRoom: (roomId: string, displayName: string) => Promise<Ack>;
  /** Whether this device's passcode opens a special name (lib/vip.ts). The
   * error stays in the server's English, for the form to translate. */
  checkVip: (displayName: string) => Promise<Ack>;
  /** What that check said this player has unlocked, for a picker that opens
   * before there's a table (at one, room.you.unlocks). It goes with the name
   * that was checked: another name typed in, or leaving a table, clears it. */
  unlocks: Entitlement[];
  forgetUnlocks: () => void;
  /** Walks away from the current table: tells the server (so the seat shows
   * as away instead of staying "connected") and drops the local copy of the
   * room. The stored token is kept, so coming back resumes the same seat. */
  leaveRoom: () => void;
  /** Leaves `roomId` a moment from now unless `cancelLeave` is called first.
   * For the table page going away (browser Back, any navigation that isn't
   * the Leave button): the deferral is what lets a page that is torn down
   * and immediately put back — React does this in development — carry on
   * as if nothing happened. */
  leaveSoon: (roomId: string) => void;
  cancelLeave: () => void;
  /** Asks the host for the seat held under `displayName`. */
  requestSeatClaim: (roomId: string, displayName: string) => Promise<Ack>;
  cancelSeatClaim: (roomId: string) => void;
  /** The host's answer to someone else's request; `reason` goes to the asker. */
  resolveSeatClaim: (claimId: string, approve: boolean, reason?: string) => Promise<Ack>;
  requestBuyIn: (amount: number, type: BuyInRequestType) => Promise<Ack>;
  resolveBuyIn: (requestId: string, approve: boolean) => Promise<Ack>;
  updateSettings: (settings: Partial<RoomSettings>) => Promise<Ack>;
  startHand: () => Promise<Ack>;
  /** `leaving`: they go once the hand they're in is over. */
  removePlayer: (playerId: string) => Promise<Ack & { leaving?: boolean }>;
  keepPlayer: (playerId: string) => Promise<Ack>;
  /** Host only: a seat for someone (null calls it off). See host:moveSeat. */
  moveSeat: (playerId: string, seat: SeatNumber | null) => Promise<Ack & { how?: "moved" | "queued" | "asked" | "cancelled" }>;
  /** This player's answer when the host asks them to move. */
  answerSeat: (accept: boolean) => Promise<Ack>;
  transferOwnership: (playerId: string) => Promise<Ack>;
  /** Host only: seat an AI player (at `seat`, or the first open one). */
  addBot: (difficulty: BotDifficulty, character: CharacterId | null, seat?: SeatNumber) => Promise<Ack>;
  removeBot: (playerId: string) => Promise<Ack>;
  sitOut: (sittingOut: boolean) => Promise<Ack>;
  takeSeat: (seat: SeatNumber) => Promise<Ack>;
  submitAction: (action: ActionRequest) => Promise<Ack>;
  chooseRunIt: (choice: RunItChoice) => Promise<Ack>;
  sendChat: (text: string) => Promise<Ack>;
  /** G-Money's strategist (lib/assist.ts), in or out. `open`: with other
   * people at the table, who'll all see it's on. */
  setAssist: (on: boolean, open?: boolean) => Promise<Ack>;
  /** The club (lib/club.ts) — cosmetic, never chips. */
  makeCall: (kind: CallKind, pick: string) => Promise<Ack>;
  throwAt: (targetId: string, item: ThrowItem) => Promise<Ack>;
  showCards: () => Promise<Ack>;
  rabbitHunt: () => Promise<Ack>;
  /** At a table, tells the server (which holds it until the next deal if
   * this player is in a hand, and refuses a Regular someone else has), and
   * once it's taken saves the pick on this device. Cosmetic. */
  setCharacter: (character: CharacterId | null) => Promise<Ack>;
  /** The Regulars already spoken for at a table this client hasn't joined
   * yet; null if that couldn't be found out in time. */
  peekCharacters: (roomId: string) => Promise<CharacterId[] | null>;
  /** False only when the server says there's no such table: asked before
   * anyone is made to type a name for one that has closed. */
  tableOpen: (roomId: string) => Promise<boolean>;
  dismissToast: (id: number) => void;
}

/** A difference between two clock readings bigger than this isn't network
 * delay — the device's clock moved. */
const CLOCK_JUMP_MS = 3000;
let listenersInitialized = false;
let toastCounter = 0;
let lastResyncAt = 0;
/** The room this client is currently in, or on its way into. A snapshot of
 * any other room is ignored — a late push from a table the player has
 * already left must never replace the one they're looking at. Null while
 * between rooms (a create is in flight and its id isn't known yet). */
let expectedRoomId: string | null = null;
/** The room:join currently awaiting its answer, so asking twice for the same
 * room (two effects, a double tap) sends one request and shares the result. */
let joinInFlight: { roomId: string; promise: Promise<Ack> } | null = null;
let pendingLeave: ReturnType<typeof setTimeout> | null = null;

export const useRoomStore = create<RoomStoreState>((set, get) => ({
  room: null,
  myPlayerId: null,
  connected: false,
  joinError: null,
  nameTaken: null,
  seatClaim: NO_SEAT_CLAIM,
  removed: null,
  toasts: [],
  resyncNonce: 0,
  appliedStateVersion: -1,
  clockOffset: 0,

  initListeners: () => {
    if (listenersInitialized) return;
    listenersInitialized = true;
    const socket = getSocket();

    socket.on("connect", () => {
      set({ connected: true });
      get().resync();
    });
    socket.on("disconnect", () => {
      // A waiting seat request doesn't survive the connection: the server
      // drops it when the asker goes away, so say so rather than wait forever.
      if (get().seatClaim.status === "pending") {
        set({ connected: false, seatClaim: NO_SEAT_CLAIM, joinError: "The connection dropped before the host answered — ask again." });
      } else {
        set({ connected: false });
      }
    });
    socket.on("room:state", (view) => applyView(set, get, view));
    socket.on("club:thrown", ({ roomId, throws }) => {
      if (roomId === get().room?.id) useThrowStore.getState().add(throws);
    });
    socket.on("club:banter", ({ roomId, line }) => {
      if (roomId === get().room?.id) useBanterStore.getState().add(line);
    });
    socket.on("club:tell", ({ roomId, tell }) => {
      if (roomId === get().room?.id) useTellStore.getState().add(tell);
    });

    // The root cause of the mobile "frozen after backgrounding" bug:
    // socket.io auto-reconnects the underlying transport on its own, but
    // that's a silent transport-level event — nothing re-links this socket
    // to its player or re-sends state unless something explicitly asks.
    // Cover every way a client can come back from being away: the socket
    // itself reconnecting, the tab regaining focus/visibility, or the
    // network coming back online.
    socket.io.on("reconnect", () => get().resync());
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") get().resync();
      });
    }
    if (typeof window !== "undefined") {
      window.addEventListener("focus", () => get().resync());
      window.addEventListener("online", () => get().resync());
    }

    socket.on("room:error", (payload) => {
      const id = ++toastCounter;
      set((s) => ({ toasts: [...s.toasts, { id, message: payload.message, variant: "error" }] }));
    });
    socket.on("room:closed", (payload) => {
      const id = ++toastCounter;
      set((s) => ({ toasts: [...s.toasts, { id, message: payload.reason, variant: "error" }] }));
    });
    socket.on("you:removed", (payload) => {
      const roomId = get().room?.id;
      if (roomId) clearStoredToken(roomId);
      // Reset back to a clean, unjoined state — without this, the page kept
      // showing the (now-broken) table view: `room.you.playerId` stayed set
      // to an id that no longer matched any player, so every control tied
      // to "me" silently vanished with no way to rejoin or buy back in.
      set({ room: null, myPlayerId: null, removed: roomId ? { roomId, reason: payload.reason } : null });
    });
    socket.on("toast", (payload) => {
      const id = ++toastCounter;
      set((s) => ({ toasts: [...s.toasts, { id, message: payload.message, variant: payload.variant }] }));
    });
    socket.on("seatClaim:approved", ({ roomId, playerToken }) => {
      // The seat is ours: this token opens it, so the ordinary join now
      // lands in it — the same path as coming back after a reload.
      const name = get().seatClaim.name || getStoredDisplayName() || "Player";
      storeToken(roomId, playerToken);
      set({ seatClaim: { status: "approved", name, reason: "" }, joinError: null, nameTaken: null });
      void get()
        .joinRoom(roomId, name)
        .then((res) => {
          if (!res.ok) set({ seatClaim: NO_SEAT_CLAIM });
        });
    });
    socket.on("seatClaim:rejected", ({ reason }) => {
      set((s) => ({ seatClaim: { status: "rejected", name: s.seatClaim.name, reason }, joinError: null, nameTaken: null }));
    });
  },

  resync: () => {
    const roomId = get().room?.id;
    if (!roomId) return;
    // visibilitychange and focus commonly fire together for the same
    // event (a tab regaining focus fires both) — one resync covers both.
    const now = Date.now();
    if (now - lastResyncAt < 750) return;
    lastResyncAt = now;

    const socket = getSocket();
    if (!socket.connected) return; // the "connect"/"reconnect" handler will fire this itself
    socket.emit("room:resync", { roomId, playerToken: getStoredToken(roomId) }, (res) => {
      if (res.ok) {
        applyView(set, get, res.view, { fromResync: true });
      } else {
        // The server didn't recognize this socket/token pair at all (e.g. it
        // restarted and lost its token map) — fall back to a real join,
        // which re-validates and re-links from scratch.
        const name = getStoredDisplayName() || "Player";
        void get().joinRoom(roomId, name).then((joined) => {
          // The table itself is gone (rooms live in server memory, so a
          // restart closes them). Drop the stale copy rather than leave a
          // frozen table on screen where every button fails — the page
          // falls back to the join screen, which shows why.
          if (!joined.ok && get().room?.id === roomId) {
            set({ room: null, myPlayerId: null, appliedStateVersion: -1 });
          }
        });
      }
    });
  },

  createRoom: (displayName, settings, run, academy) =>
    new Promise((resolve) => {
      const socket = getSocket();
      expectedRoomId = null;
      set({ room: null, appliedStateVersion: -1, joinError: null });
      const character = getPresentationPrefs().character ?? undefined;
      const vip = vipOf(displayName);
      const vipPass = vip ? getVipPass(vip) : undefined;
      socket.emit("room:create", { displayName, settings, character, vipPass, run, academy, wins: wins() }, (res) => {
        if (res.ok) {
          expectedRoomId = res.roomId;
          storeToken(res.roomId, res.playerToken);
          set({ myPlayerId: res.playerId });
          resolve({ ok: true, roomId: res.roomId });
        } else {
          set({ joinError: res.error });
          resolve(localized(res));
        }
      });
    }),

  joinRoom: (roomId, displayName) => {
    const target = roomId.toUpperCase();
    if (joinInFlight?.roomId === target) return joinInFlight.promise;
    const promise = new Promise<Ack>((resolve) => {
      const socket = getSocket();
      const token = getStoredToken(roomId);
      expectedRoomId = target;
      if (get().room && get().room!.id !== expectedRoomId) set({ room: null, appliedStateVersion: -1 });
      // Trying again (under another name, say) puts an earlier "no" behind us.
      if (get().seatClaim.status === "rejected") set({ seatClaim: NO_SEAT_CLAIM });
      const character = getPresentationPrefs().character ?? undefined;
      const vip = vipOf(displayName);
      const vipPass = vip ? getVipPass(vip) : undefined;
      socket.emit("room:join", { roomId, displayName, playerToken: token, character, vipPass, wins: wins() }, (res) => {
        if (joinInFlight?.promise === promise) joinInFlight = null;
        if (res.ok) {
          storeToken(roomId, res.playerToken);
          set({ myPlayerId: res.playerId, joinError: null, nameTaken: null, removed: null });
          resolve({ ok: true });
        } else {
          set({ joinError: res.error, nameTaken: res.code === "name-taken" ? displayName.trim() : null });
          resolve(localized(res));
        }
      });
    });
    joinInFlight = { roomId: target, promise };
    return promise;
  },

  leaveRoom: () => {
    const roomId = get().room?.id ?? expectedRoomId;
    expectedRoomId = null;
    joinInFlight = null;
    set({ room: null, myPlayerId: null, joinError: null, nameTaken: null, seatClaim: NO_SEAT_CLAIM, removed: null, appliedStateVersion: -1, unlocks: [] });
    if (roomId) getSocket().emit("room:leave", { roomId }, () => {});
  },

  requestSeatClaim: (roomId, displayName) =>
    new Promise((resolve) => {
      const vip = vipOf(displayName);
      getSocket().emit("seatClaim:request", { roomId, displayName, vipPass: vip ? getVipPass(vip) : undefined }, (res) => {
        if (res.ok) {
          set({ seatClaim: { status: "pending", name: displayName.trim(), reason: "" }, joinError: null, nameTaken: null });
        } else {
          set({ joinError: res.error });
        }
        resolve(res.ok ? res : localized(res));
      });
    }),

  cancelSeatClaim: (roomId) => {
    set({ seatClaim: NO_SEAT_CLAIM });
    getSocket().emit("seatClaim:cancel", { roomId }, () => {});
  },

  resolveSeatClaim: (claimId, approve, reason) =>
    emitWithAck("seatClaim:resolve", { roomId: get().room!.id, claimId, approve, reason }),

  leaveSoon: (roomId) => {
    const target = roomId.toUpperCase();
    if (pendingLeave) clearTimeout(pendingLeave);
    pendingLeave = setTimeout(() => {
      pendingLeave = null;
      // Only if that's still the table we're at — not one left already (the
      // Leave button), and not a different one joined in the meantime.
      if ((get().room?.id ?? expectedRoomId) === target) get().leaveRoom();
    }, 0);
  },

  cancelLeave: () => {
    if (pendingLeave) clearTimeout(pendingLeave);
    pendingLeave = null;
  },

  requestBuyIn: (amount, type) =>
    emitWithAck("buyin:request", { roomId: get().room!.id, amount, type }),
  resolveBuyIn: (requestId, approve) =>
    emitWithAck("buyin:resolve", { roomId: get().room!.id, requestId, approve }),
  updateSettings: (settings) =>
    emitWithAck("host:updateSettings", { roomId: get().room!.id, settings }),
  startHand: () => emitWithAck("host:startHand", { roomId: get().room!.id }),
  removePlayer: (playerId) => emitWithAck("host:removePlayer", { roomId: get().room!.id, playerId }),
  keepPlayer: (playerId) => emitWithAck("host:keepPlayer", { roomId: get().room!.id, playerId }),
  moveSeat: (playerId, seat) => emitWithAck("host:moveSeat", { roomId: get().room!.id, playerId, seat }),
  answerSeat: (accept) => emitWithAck("seat:answer", { roomId: get().room!.id, accept }),
  transferOwnership: (playerId) => emitWithAck("host:transferOwnership", { roomId: get().room!.id, playerId }),
  addBot: (difficulty, character, seat) => emitWithAck("host:addBot", { roomId: get().room!.id, difficulty, character, seat }),
  removeBot: (playerId) => emitWithAck("host:removeBot", { roomId: get().room!.id, playerId }),
  sitOut: (sittingOut) => emitWithAck("player:sitOut", { roomId: get().room!.id, sittingOut }),
  takeSeat: (seat) => emitWithAck("seat:take", { roomId: get().room!.id, seat }),
  submitAction: (action) => emitWithAck("action:submit", { roomId: get().room!.id, action }),
  chooseRunIt: (choice) => emitWithAck("runIt:choose", { roomId: get().room!.id, choice }),
  sendChat: (text) => emitWithAck("chat:send", { roomId: get().room!.id, text }),
  setAssist: (on, open) => emitWithAck("assist:set", { roomId: get().room!.id, on, open }),
  makeCall: (kind, pick) => emitWithAck("club:call", { roomId: get().room!.id, kind, pick }),
  throwAt: (targetId, item) => emitWithAck("club:throw", { roomId: get().room!.id, targetId, item }),
  showCards: () => emitWithAck("club:show", { roomId: get().room!.id }),
  rabbitHunt: () => emitWithAck("club:rabbit", { roomId: get().room!.id }),
  setCharacter: async (character) => {
    const room = get().room;
    if (!room?.you.playerId) {
      storeCharacter(character);
      return { ok: true };
    }
    const res = await emitWithAck("player:setCharacter", { roomId: room.id, character });
    if (res.ok) storeCharacter(character);
    return res;
  },
  checkVip: (displayName) =>
    new Promise((resolve) => {
      const vip = vipOf(displayName);
      // Nothing carries over from whoever was checked last (the same name
      // asking again keeps what it has until there's an answer).
      if (!vip) {
        get().forgetUnlocks();
        return resolve({ ok: true });
      }
      // No answer in time: carry on, the server checks again at the table.
      const timer = setTimeout(() => resolve({ ok: true }), 5000);
      getSocket().emit("vip:check", { displayName, vipPass: getVipPass(vip) }, (res) => {
        clearTimeout(timer);
        set({ unlocks: res.ok ? res.unlocks : [] });
        resolve(res);
      });
    }),
  forgetUnlocks: () => {
    if (get().unlocks.length) set({ unlocks: [] });
  },
  peekCharacters: (roomId) =>
    new Promise((resolve) => {
      // Best effort and quick: the server checks again when they join.
      const timer = setTimeout(() => resolve(null), 1500);
      getSocket().emit("room:characters", { roomId }, (res) => {
        clearTimeout(timer);
        resolve(res.ok ? res.taken : null);
      });
    }),
  tableOpen: (roomId) =>
    new Promise((resolve) => {
      const timer = setTimeout(() => resolve(true), 3000);
      getSocket().emit("room:characters", { roomId }, (res) => {
        clearTimeout(timer);
        const open = res.ok || res.error !== "Room not found.";
        // Word about another table, still standing from before.
        if (open && get().joinError === "Room not found.") set({ joinError: null });
        resolve(open);
      });
    }),

  unlocks: [],

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

/** Back Room wins, for the server, once they've earned something. */
function wins(): Progress | undefined {
  const progress = getProgress();
  return beatEveryone(progress) ? progress : undefined;
}

/** What this player has unlocked: as their table says, or before there is
 * one, as checking their name did, with whatever this device has won. */
const unlockedBy = (atTable: Entitlement[] | undefined, checked: Entitlement[], progress: Progress): Entitlement[] =>
  atTable ?? [...checked, ...earnedBy(progress).filter((e) => !checked.includes(e))];

export function myUnlocks(): Entitlement[] {
  const { room, unlocks } = useRoomStore.getState();
  return unlockedBy(room?.you.unlocks, unlocks, getProgress());
}

export function useMyUnlocks(): Entitlement[] {
  const atTable = useRoomStore((s) => s.room?.you.unlocks), checked = useRoomStore((s) => s.unlocks), progress = useProgress();
  return useMemo(() => unlockedBy(atTable, checked, progress), [atTable, checked, progress]);
}

function emitWithAck<K extends string, P>(event: K, payload: P): Promise<Ack> {
  return new Promise((resolve) => {
    const socket = getSocket();
    // @ts-expect-error -- generic emit wrapper across many differently-shaped events
    socket.emit(event, payload, (res: Ack) => resolve(res.ok ? res : localized(res)));
  });
}

/** The server answers in English; each player reads its errors in their own
 * language. (`joinError` stays as sent: the join form translates it as it
 * shows it, so it follows a language switch.) */
function localized<T extends { ok: false; error: string }>(res: T): T {
  return { ...res, error: translateMessage(res.error, activeLang()) };
}

/** The single place a fresh server snapshot gets applied, whether it arrived
 * via the normal room:state push or a resync ack — always a full replace
 * (the client never computes state locally), guarded against a stale view
 * (lower stateVersion) landing after a newer one already did. Resync-sourced
 * views also bump resyncNonce so presentation-only diffing (e.g. the
 * transient status-pill labels) knows to reseed instead of comparing across
 * whatever gap just happened. */
function applyView(
  set: (partial: Partial<RoomStoreState>) => void,
  get: () => RoomStoreState,
  view: ClientRoomView,
  opts?: { fromResync?: boolean }
): void {
  const current = get();
  if (expectedRoomId !== null && view.id !== expectedRoomId) return;
  if (current.room?.id === view.id && view.stateVersion < current.appliedStateVersion) return;
  // Each view left the server a little before it got here, so "server time
  // minus local time" always reads low by however long it took. The largest
  // value seen at this table is therefore the closest to the truth — unless
  // it's off by more than any delay would explain, which means this device's
  // clock was changed, and the new reading is the one to go by.
  const offsetSample = view.serverNow - Date.now();
  const sameTable = current.room?.id === view.id;
  const clockOffset =
    sameTable && Math.abs(offsetSample - current.clockOffset) < CLOCK_JUMP_MS
      ? Math.max(current.clockOffset, offsetSample)
      : offsetSample;
  set({
    room: view,
    clockOffset,
    // At the table now, however we got here — any seat request is settled.
    seatClaim: NO_SEAT_CLAIM,
    nameTaken: null,
    myPlayerId: view.you.playerId,
    appliedStateVersion: view.stateVersion,
    resyncNonce: opts?.fromResync ? current.resyncNonce + 1 : current.resyncNonce,
  });
}
