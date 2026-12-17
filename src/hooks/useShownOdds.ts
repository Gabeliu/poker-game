"use client";

import { useEffect, useState } from "react";
import type { ClientRoomView } from "@/lib/types";
import { oddsRevealLagMs } from "@/lib/runoutReveal";

type Odds = Record<string, number>;

/**
 * A runout's odds as the seats show them: each new set waits until the
 * cards it was worked out from are face up on this screen (the server sends
 * them with the cards, still face down), so the numbers move as the cards
 * land instead of giving them away. They go the moment the runout's over.
 */
export function useShownOdds(room: ClientRoomView): Odds | null {
  const runout = room.hand.runout;
  const odds = runout?.odds ?? null;
  const board = runout?.activeRun === 2 && room.hand.secondBoard ? room.hand.secondBoard.communityCards : room.hand.communityCards;
  // A broadcast with nothing new in it mustn't restart the wait.
  const key = odds ? JSON.stringify(odds) + "@" + board.length : "";
  const [shown, setShown] = useState<{ key: string; odds: Odds | null }>({ key, odds });

  useEffect(() => {
    if (shown.key === key) return;
    const timer = setTimeout(() => setShown({ key, odds }), odds ? oddsRevealLagMs(board.length) : 0);
    return () => clearTimeout(timer);
    // `odds` and `board` are what `key` is made of.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, shown.key]);

  return odds ? shown.odds : null;
}
