"use client";

import { useSyncExternalStore } from "react";
import { create } from "zustand";
import { NO_PROGRESS, mergeProgress, parseProgress, withResult, type Progress, type Stage, type Tell } from "@/lib/backRoom";
import { cleanTicket, type TicketError } from "@/lib/backRoomTicket";
import { MOVED_PROGRESS_KEY } from "@/lib/moving";
import { getSocket } from "@/lib/socketClient";

/** How far this device has got in the Back Room, kept on it like the picked
 * Regular is. */
const PROGRESS_KEY = "felt:back-room";
/** The game last started here, to go back to. */
const TABLE_KEY = "felt:back-room-table";
/** The game whose result was last written down, so a reload of a finished
 * one doesn't count it twice. */
const COUNTED_KEY = "felt:back-room-counted";
/** The coat check ticket this device goes by, if it has one. */
const TICKET_KEY = "felt:back-room-ticket";

let current: Progress | null = null;
const listeners = new Set<() => void>();

const load = (key: string): string | null => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};
const save = (key: string, value: string | null) => {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Storage blocked: it lasts for this visit.
  }
};

export function getProgress(): Progress {
  if (typeof window === "undefined") return NO_PROGRESS;
  if (!current) {
    current = parseProgress(load(PROGRESS_KEY));
    // Brought along from the game's old address (lib/moving.ts).
    const moved = load(MOVED_PROGRESS_KEY);
    if (moved) {
      current = mergeProgress(current, parseProgress(moved));
      save(PROGRESS_KEY, JSON.stringify(current));
      save(MOVED_PROGRESS_KEY, null);
    }
  }
  return current;
}

let counted: string | null = null;
/** Writes a finished game down, once per game. */
export function recordResult(roomId: string, id: Stage["id"], won: boolean, hands: number, helped = false): void {
  if ((counted ?? load(COUNTED_KEY)) === roomId) return;
  counted = roomId;
  save(COUNTED_KEY, roomId);
  if (load(TABLE_KEY) === roomId) save(TABLE_KEY, null);
  setProgress(withResult(getProgress(), id, won, hands, helped));
  void syncTicket();
}

function setProgress(next: Progress): void {
  current = next;
  save(PROGRESS_KEY, JSON.stringify(next));
  for (const fn of listeners) fn();
}

// ---------------------------------------------------------------- the coat check
// (server/services/backRoomSaves.ts). Everything here only ever adds this
// device's progress to what's kept, and what's kept to this device's.

let ticket: string | null | undefined;
export function getTicket(): string | null {
  if (typeof window === "undefined") return null;
  if (ticket === undefined) ticket = cleanTicket(load(TICKET_KEY));
  return ticket;
}

function goBy(next: string, kept: Progress): void {
  ticket = next;
  save(TICKET_KEY, next);
  // (Not just `kept`: a game may have finished while we were asking.)
  setProgress(mergeProgress(getProgress(), kept));
}

/** An answer, or "down" if none comes. */
function ask<T extends { ok: boolean }>(send: (ack: (res: T) => void) => void): Promise<T | { ok: false; error: TicketError }> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ ok: false, error: "down" }), 8000);
    send((res) => {
      clearTimeout(timer);
      resolve(res);
    });
  });
}

type Kept = { ok: true; ticket: string; progress?: Progress } | { ok: false; error: TicketError };

async function settle(asked: Promise<Kept>): Promise<TicketError | null> {
  const res = await asked;
  // (The connection's own limit answers in words: too fast, too.)
  if (!res.ok) return res.error === "unknown" || res.error === "down" ? res.error : "slow";
  goBy(res.ticket, res.progress ?? NO_PROGRESS);
  return null;
}

/** Leaves this device's progress with the house, for a ticket. */
export const takeTicket = (): Promise<TicketError | null> =>
  settle(ask<Kept>((ack) => getSocket().emit("backRoom:keep", { progress: getProgress() }, ack)));

/** Picks up what's kept under a ticket, and goes by it from now on. */
export const handInTicket = (typed: string): Promise<TicketError | null> =>
  settle(ask<Kept>((ack) => getSocket().emit("backRoom:ticket", { ticket: typed, progress: getProgress() }, ack)));

/** With a ticket: hands over anything new here, and picks up anything new
 * from the other devices. Says nothing if it can't; the next time will do. */
export async function syncTicket(): Promise<void> {
  const mine = getTicket();
  if (!mine) return;
  const res = await ask<Kept>((ack) => getSocket().emit("backRoom:ticket", { ticket: mine, progress: getProgress(), mine: true }, ack));
  if (res.ok && getTicket() === mine) goBy(mine, res.progress ?? NO_PROGRESS);
}

export function useTicket(): string | null {
  return useSyncExternalStore(subscribe, getTicket, () => null);
}

export const openTable = (): string | null => (typeof window === "undefined" ? null : load(TABLE_KEY));
export const rememberTable = (roomId: string | null): void => save(TABLE_KEY, roomId);

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => {
    if (e.key === PROGRESS_KEY) current = parseProgress(e.newValue);
    else if (e.key === TICKET_KEY) ticket = cleanTicket(e.newValue);
    else return;
    fn();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", onStorage);
  };
}

/** Nothing won yet on the server and in the first render, then what's saved. */
export function useProgress(): Progress {
  return useSyncExternalStore(subscribe, getProgress, () => NO_PROGRESS);
}

/** Tells slipping out right now, by who. Apart from the room, like banter:
 * one only touches the picture it belongs to. */
interface TellStore {
  tells: Record<string, Tell>;
  add: (tell: Tell) => void;
  clear: (id: string) => void;
}

export const useTellStore = create<TellStore>((set, get) => ({
  tells: {},
  add: (tell) => set({ tells: { ...get().tells, [tell.from]: tell } }),
  clear: (id) => set({ tells: Object.fromEntries(Object.entries(get().tells).filter(([, t]) => t.id !== id)) }),
}));
