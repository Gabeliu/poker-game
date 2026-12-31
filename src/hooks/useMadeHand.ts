"use client";

import { useEffect, useState } from "react";
import { describeMadeHand, handRank, type HandRank } from "@/lib/madeHand";
import { DEAL_FLIP_WAIT_MS, FLIP_MS } from "@/lib/runoutReveal";
import type { ClientRoomView } from "@/lib/types";
import { useT } from "@/lib/i18n/LanguageProvider";

const BETTING_STREETS = new Set(["preflop", "flop", "turn", "river"]);
/** A street's newest card is face up this long after it arrives
 * (CommunityCards deals a flop 85ms apart); the hole cards a little sooner. */
const revealLagMs = (boardLength: number) =>
  boardLength >= 3 ? (boardLength === 3 ? 170 : 0) + DEAL_FLIP_WAIT_MS + FLIP_MS : 600;

/**
 * The viewer's own best hand, named while they're still in and betting.
 * It changes only once the card that changed it has turned face up, so it
 * never gives a card away early; and it is left out during an all-in
 * run-out, where the odds beside each player already tell the story.
 */
export function useMadeHand(room: ClientRoomView): { text: string; rank: HandRank | null } | null {
  const words = useT().hands;
  const me = room.players.find((p) => p.id === room.you.playerId);
  const live =
    Boolean(me) &&
    me!.handStatus !== "folded" &&
    BETTING_STREETS.has(room.hand.phase) &&
    !room.hand.runout &&
    !room.hand.runItDecision;
  const board = room.hand.communityCards;
  const text = live ? describeMadeHand(room.you.holeCards, board, { short: true, words }) : null;
  const hand = room.hand.handNumber;
  const key = text ? `${hand}:${board.length}:${text}` : "";
  const [shown, setShown] = useState<{ key: string; hand: number; text: string | null; rank: HandRank | null }>({ key: "", hand, text: null, rank: null });

  useEffect(() => {
    if (shown.key === key) return;
    const timer = setTimeout(() => setShown({ key, hand, text, rank: text ? handRank(room.you.holeCards, board) : null }), text ? revealLagMs(board.length) : 0);
    return () => clearTimeout(timer);
    // `text`, `hand` and the board's length are what `key` is made of.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, shown.key]);

  // A new hand never shows the last one's name, even for a frame.
  return text && shown.hand === hand && shown.text ? { text: shown.text, rank: shown.rank } : null;
}
