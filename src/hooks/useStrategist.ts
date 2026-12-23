"use client";

import { useEffect } from "react";
import { create } from "zustand";
import { assistOn, turnKey, waitingOn, type AssistAnswer } from "@/lib/assist";
import type { ClientRoomView } from "@/lib/types";
import { getSocket } from "@/lib/socketClient";

/** What G-Money's strategist has said about the turn being played, and a
 * raise picked from it for the bet panel to open on. */
interface StrategistState {
  turn: string | null;
  answer: AssistAnswer | null;
  /** The worked-out answer is in, not just the first glance. */
  settled: boolean;
  /** The server's English, for whoever shows it to translate. */
  error: string | null;
  wish: { turn: string; to: number } | null;
}
const NOTHING: StrategistState = { turn: null, answer: null, settled: false, error: null, wish: null };
export const useStrategistStore = create<StrategistState>(() => NOTHING);

export type StrategistStage = "off" | "waiting" | "watching" | "thinking" | "told" | "stuck";

/** Whose it is and where it's got to. */
export function strategistStage(room: ClientRoomView, s: StrategistState): StrategistStage {
  const me = room.you.playerId;
  if (!room.assist || room.assist.by !== me) return "off";
  if (waitingOn(room.players, room.assist).length) return "waiting";
  if (myTurn(room) !== s.turn || s.turn === null) return "watching";
  return s.answer ? "told" : s.error ? "stuck" : "thinking";
}

function myTurn(room: ClientRoomView): string | null {
  const { hand } = room;
  if (room.status !== "in-hand" || !room.you.playerId || hand.activePlayerId !== room.you.playerId || hand.runItDecision || hand.runout) return null;
  return turnKey(hand);
}

/** Asks it, once for a quick look and once properly, each time it's this
 * player's turn. For one component to use, while it's on. */
export function useStrategist(room: ClientRoomView): void {
  const on = room.assist?.by === room.you.playerId && assistOn(room.players, room.assist);
  const turn = on ? myTurn(room) : null;
  const roomId = room.id;
  useEffect(() => {
    if (!turn) return;
    useStrategistStore.setState({ ...NOTHING, turn });
    const socket = getSocket();
    const ask = (glance: boolean) =>
      socket.emit("assist:advise", { roomId, glance }, (res) => {
        const s = useStrategistStore.getState();
        // Late, or for a turn that's gone: the next one has its own.
        if (s.turn !== turn || (glance && s.settled)) return;
        if (res.ok) useStrategistStore.setState({ answer: res.answer, settled: !glance, error: null });
        else if (!glance) useStrategistStore.setState({ error: s.answer ? null : res.error, settled: true });
      });
    ask(true);
    ask(false);
  }, [turn, roomId]);
}
