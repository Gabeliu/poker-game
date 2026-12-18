"use client";

import { create } from "zustand";
import type { TableThrow } from "@/lib/club";

/**
 * Things being thrown, kept apart from the room on purpose. They can come
 * in by the dozen, and a room update redraws the whole table; this way each
 * one only touches the picture it hits and the layer it flies across.
 */

/** A throw's whole life on screen: the flight, then what it leaves behind. */
const SHOWN_MS = 2_600;
/** At most this many landed things on one picture; older ones make way. */
const MAX_LANDED = 8;

interface ThrowStore {
  /** The throws that just came in. Subscribe to it to see every one, once. */
  latest: TableThrow[];
  /** What's on each player's picture, oldest first. */
  landed: Record<string, TableThrow[]>;
  add: (throws: TableThrow[]) => void;
}

let wipe: ReturnType<typeof setTimeout> | undefined;

export const useThrowStore = create<ThrowStore>((set, get) => ({
  latest: [],
  landed: {},
  add: (throws) => {
    const landed = { ...get().landed };
    for (const t of throws) landed[t.to] = [...(landed[t.to] ?? []), t].slice(-MAX_LANDED);
    set({ latest: throws, landed });
    // They've all faded by the time nothing new has come for this long.
    clearTimeout(wipe);
    wipe = setTimeout(() => set({ landed: {} }), SHOWN_MS);
  },
}));
