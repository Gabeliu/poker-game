"use client";

import { create } from "zustand";
import type { Banter } from "@/lib/banter";

/**
 * What the AI players' Regulars are saying, kept apart from the room like
 * throws are: a line only touches the bubble over its speaker, and never
 * redraws the table or goes in the chat.
 */

interface BanterStore {
  /** Each speaker's latest line, and when it got here (this device's clock). */
  lines: Record<string, Banter & { heardAt: number }>;
  add: (line: Banter) => void;
  clear: (id: string) => void;
}

export const useBanterStore = create<BanterStore>((set, get) => ({
  lines: {},
  add: (line) => set({ lines: { ...get().lines, [line.from]: { ...line, heardAt: Date.now() } } }),
  clear: (id) => {
    const lines = Object.fromEntries(Object.entries(get().lines).filter(([, l]) => l.id !== id));
    set({ lines });
  },
}));
