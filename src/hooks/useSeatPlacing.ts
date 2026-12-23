"use client";

import { create } from "zustand";

/** The host is choosing a new seat for this player: their menu starts it,
 * and the table's open seats turn into places to put them (PokerTable). */
export const useSeatPlacing = create<{ playerId: string | null; start: (playerId: string) => void; stop: () => void }>((set) => ({
  playerId: null,
  start: (playerId) => set({ playerId }),
  stop: () => set({ playerId: null }),
}));
