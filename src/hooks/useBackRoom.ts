"use client";

import { useSyncExternalStore } from "react";
import { create } from "zustand";
import { NO_PROGRESS, parseProgress, withResult, type Progress, type Stage, type Tell } from "@/lib/backRoom";

/** How far this device has got in the Back Room, kept on it like the picked
 * Regular is. */
const PROGRESS_KEY = "felt:back-room";
/** The game last started here, to go back to. */
const TABLE_KEY = "felt:back-room-table";
/** The game whose result was last written down, so a reload of a finished
 * one doesn't count it twice. */
const COUNTED_KEY = "felt:back-room-counted";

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
  current ??= parseProgress(load(PROGRESS_KEY));
  return current;
}

let counted: string | null = null;
/** Writes a finished game down, once per game. */
export function recordResult(roomId: string, id: Stage["id"], won: boolean, hands: number): void {
  if ((counted ?? load(COUNTED_KEY)) === roomId) return;
  counted = roomId;
  save(COUNTED_KEY, roomId);
  if (load(TABLE_KEY) === roomId) save(TABLE_KEY, null);
  current = withResult(getProgress(), id, won, hands);
  save(PROGRESS_KEY, JSON.stringify(current));
  for (const fn of listeners) fn();
}

export const openTable = (): string | null => (typeof window === "undefined" ? null : load(TABLE_KEY));
export const rememberTable = (roomId: string | null): void => save(TABLE_KEY, roomId);

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== PROGRESS_KEY) return;
    current = parseProgress(e.newValue);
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
