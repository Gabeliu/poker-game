"use client";

import { useEffect, useRef } from "react";
import type { ClientRoomView, HandPhase } from "@/lib/types";
import { audioManager } from "@/audio/AudioManager";
import { panForPlayer } from "@/lib/seatLayout";
import { boardResultKey } from "@/lib/resultKey";
import { canResolveSeatClaim } from "@/lib/seatClaims";
import { allInFaceoff, runItResolved } from "@/lib/tableMotion";
import { useRoomStore } from "@/hooks/useRoomStore";
import { PEEL_REVEAL_MS } from "@/lib/runoutReveal";

/** How long the last-card heartbeat runs before the peeled card's face
 * shows (it lands PEEL_REVEAL_MS before that). */
const RIVER_SWEAT_SECONDS = 4.0;

/** A street's sound. A runout's flop goes down a card at a time and its last
 * card is peeled (runoutReveal.ts), and they sound that way. */
function playStreet(street: "flop" | "turn" | "river" | "showdown", runout: boolean): void {
  if (runout && street === "flop") return audioManager.play("runout-flop");
  audioManager.play(street);
  if (runout && street === "river") audioManager.play("river-peel", { delaySeconds: PEEL_REVEAL_MS / 1000 });
}

interface PlayerSnapshot {
  handStatus: string;
  currentBet: number;
  hasActedThisStreet: boolean;
}

function snapshotPlayers(room: ClientRoomView): Map<string, PlayerSnapshot> {
  const map = new Map<string, PlayerSnapshot>();
  for (const p of room.players) {
    map.set(p.id, { handStatus: p.handStatus, currentBet: p.currentBet, hasActedThisStreet: p.hasActedThisStreet });
  }
  return map;
}

const DEALT_PHASES = new Set<HandPhase>(["flop", "turn", "river", "showdown"]);

/**
 * Fires semantic sound events by diffing consecutive authoritative
 * `ClientRoomView` broadcasts — this is the single place that decides *when*
 * a sound plays; components never call audioManager directly for gameplay
 * sounds. The first snapshot after mount (a fresh join, or a reconnect) is
 * recorded as a silent baseline so history never gets replayed as sound.
 */
export function useGameAudio(room: ClientRoomView | null): void {
  const resyncNonce = useRoomStore(s => s.resyncNonce);
  const baseline = room ? room.id + ":" + resyncNonce : null;
  const initializedRef = useRef<string | null>(null);
  const prevPlayersRef = useRef<Map<string, PlayerSnapshot>>(new Map());
  const prevPhaseRef = useRef<HandPhase | null>(null);
  const prevActivePlayerRef = useRef<string | null>(null);
  const prevResultKeyRef = useRef("");
  const prevSecondResultKeyRef = useRef("");
  const prevBuyInRef = useRef<Map<string, string>>(new Map());
  const prevChatCountRef = useRef(0);
  const prevSeatClaimIdsRef = useRef<Set<string>>(new Set());
  const prevRoomRef = useRef<ClientRoomView | null>(null);

  useEffect(() => {
    audioManager.attachUnlockListeners();
  }, []);

  useEffect(() => {
    if (!room) return;
    const meId = room.you.playerId;

    if (initializedRef.current !== baseline) {
      initializedRef.current = baseline;
      prevPlayersRef.current = snapshotPlayers(room);
      prevPhaseRef.current = room.hand.phase;
      prevActivePlayerRef.current = room.hand.activePlayerId;
      prevResultKeyRef.current = boardResultKey(room.hand.handNumber, room.hand.result);
      prevSecondResultKeyRef.current = boardResultKey(room.hand.handNumber, room.hand.secondBoard?.result);
      prevBuyInRef.current = new Map(room.buyInRequests.map((r) => [r.id, r.status]));
      prevChatCountRef.current = room.chatMessages.length;
      prevSeatClaimIdsRef.current = new Set((room.seatClaims ?? []).map((c) => c.id));
      prevRoomRef.current = room;
      return;
    }

    const prevPlayers = prevPlayersRef.current;
    const nextPlayers = snapshotPlayers(room);

    // "All in!" for anyone's shove, this player's own included: an all-in
    // that puts in more than the bet it faced. Calling all in (or a blind
    // that happens to take the whole stack) gets the chips sound only, so a
    // shove and its call aren't announced twice.
    const lastView = prevRoomRef.current;
    if (lastView && lastView.hand.handNumber === room.hand.handNumber) {
      for (const [id, cur] of nextPlayers) {
        const prev = prevPlayers.get(id);
        if (prev && cur.handStatus === "all-in" && prev.handStatus !== "all-in" && cur.currentBet > lastView.hand.currentBetAmount) {
          audioManager.playAllInVoice();
          break;
        }
      }
    }

    for (const p of room.players) {
      // The viewer's own actions are sounded optimistically from the action
      // buttons the instant the server accepts them (see PokerActions) —
      // deliberately not re-derived here, since an action that completes a
      // betting round advances the street within that same broadcast,
      // leaving no intermediate state for a diff to find.
      if (p.id === meId) continue;
      const prev = prevPlayers.get(p.id);
      if (!prev) continue;
      const cur = nextPlayers.get(p.id)!;
      const pan = panForPlayer(room.players, meId, p.id);
      if (cur.handStatus === "folded" && prev.handStatus !== "folded") {
        audioManager.play("fold", { pan });
      } else if (cur.handStatus === "all-in" && prev.handStatus !== "all-in") {
        audioManager.play("all-in", { pan });
      } else if (cur.hasActedThisStreet && !prev.hasActedThisStreet) {
        if (cur.currentBet === prev.currentBet) {
          audioManager.play("check", { pan });
        } else if (p.id === room.hand.lastAggressorId) {
          audioManager.play("raise", { pan });
        } else {
          audioManager.play("call", { pan });
        }
      }
    }

    for (const p of room.players) {
      if (p.id !== meId && !prevPlayers.has(p.id)) audioManager.play("player-join");
    }
    for (const id of prevPlayers.keys()) {
      if (id !== meId && !nextPlayers.has(id)) audioManager.play("player-leave");
    }

    // "showdown" is also the phase while a run-it decision is pending; when
    // that resolves the phase just falls back to whatever street the board
    // is already on (possibly "preflop") — that's not a new deal, so it
    // mustn't replay the hand-start/street sounds.
    // A run-it decision appearing is the face-off, which has its own sound.
    if (room.hand.phase !== prevPhaseRef.current && prevPhaseRef.current !== "showdown" && !room.hand.runItDecision) {
      if (room.hand.phase === "preflop") audioManager.play("hand-start");
      else if (DEALT_PHASES.has(room.hand.phase)) playStreet(room.hand.phase as "flop" | "turn" | "river" | "showdown", Boolean(room.hand.runout));
    }

    // Heads-up all-in and run it once/twice: the same moments the table
    // stamps (see tableMotion.ts), heard by everyone at the table.
    const before = prevRoomRef.current;
    if (before && before.hand.handNumber === room.hand.handNumber) {
      if (allInFaceoff(before, room)) audioManager.play("allin-showdown");
      const runs = runItResolved(before, room);
      if (runs) audioManager.play(runs === 2 ? "runit-twice" : "runit-once");
      // Run 2 keeps the phase run 1 finished on, so its streets are dealt
      // without a phase change: sound them from its own board instead.
      if (before.hand.runout?.activeRun !== 2 && room.hand.runout?.activeRun === 2) {
        audioManager.play("run-two", { delaySeconds: 0.9 });
      }
      // Waiting on the last card of a run: a heartbeat that swells into it,
      // timed to land with the card (the server says when that is).
      const runout = room.hand.runout, was = before.hand.runout;
      if (runout && runout.streetsRemaining === 1 && runout.nextRevealAt != null &&
          !(was && was.streetsRemaining === 1 && was.activeRun === runout.activeRun)) {
        const wait = runout.nextRevealAt - useRoomStore.getState().clockOffset - Date.now();
        if (wait > 900) audioManager.play("river-sweat", { delaySeconds: Math.max(0, (wait + PEEL_REVEAL_MS) / 1000 - RIVER_SWEAT_SECONDS) });
      }
      const dealt = (room.hand.secondBoard?.communityCards.length ?? 0) - (before.hand.secondBoard?.communityCards.length ?? 0);
      if (before.hand.runout?.activeRun === 2 && dealt > 0) {
        playStreet(dealt >= 3 ? "flop" : room.hand.secondBoard!.communityCards.length === 5 ? "river" : "turn", true);
      }
    }

    if (room.hand.activePlayerId === meId && prevActivePlayerRef.current !== meId) {
      audioManager.play("your-turn");
    }

    // Keyed on a stable per-run result key, not object identity: every
    // broadcast is a fresh deserialized copy, so identity would replay the
    // payout sounds on any later broadcast (a chat message, a join…). Each
    // run of a run-it-twice hand pays out — and sounds — on its own.
    const resultKey = boardResultKey(room.hand.handNumber, room.hand.result);
    const secondResultKey = boardResultKey(room.hand.handNumber, room.hand.secondBoard?.result);
    for (const [result, key, prevKey] of [
      [room.hand.result, resultKey, prevResultKeyRef.current],
      [room.hand.secondBoard?.result ?? null, secondResultKey, prevSecondResultKeyRef.current],
    ] as const) {
      if (!result || key === prevKey) continue;
      audioManager.play("pot-collect");
      audioManager.playWinnerChime(0.25);
      for (const w of result.winners) {
        audioManager.play("pot-win", { pan: panForPlayer(room.players, meId, w.playerId), delaySeconds: 0.15 });
      }
    }

    const isHost = room.hostPlayerId === meId;
    for (const r of room.buyInRequests) {
      const prevStatus = prevBuyInRef.current.get(r.id);
      if (prevStatus === undefined && r.status === "pending" && isHost) {
        audioManager.play("buyin-request");
      } else if (prevStatus === "pending" && r.status === "approved" && r.playerId === meId) {
        audioManager.play("buyin-approved");
      } else if (prevStatus === "pending" && r.status === "rejected" && r.playerId === meId) {
        audioManager.play("buyin-rejected");
      }
    }

    if (room.chatMessages.length > prevChatCountRef.current) {
      audioManager.play("chat-message");
    }

    // A seat request this viewer is the one to answer.
    const seatClaims = room.seatClaims ?? [];
    if (seatClaims.some((c) => !prevSeatClaimIdsRef.current.has(c.id) && canResolveSeatClaim(room, meId, c))) {
      audioManager.play("buyin-request");
    }
    prevSeatClaimIdsRef.current = new Set(seatClaims.map((c) => c.id));

    prevPlayersRef.current = nextPlayers;
    prevPhaseRef.current = room.hand.phase;
    prevActivePlayerRef.current = room.hand.activePlayerId;
    prevResultKeyRef.current = resultKey;
    prevSecondResultKeyRef.current = secondResultKey;
    prevBuyInRef.current = new Map(room.buyInRequests.map((r) => [r.id, r.status]));
    prevChatCountRef.current = room.chatMessages.length;
    prevRoomRef.current = room;
  }, [room, baseline]);

  const turnDeadline = room?.hand.turnDeadline ?? null;
  const isMyTurn = Boolean(room && room.hand.activePlayerId === room.you.playerId);

  useEffect(() => {
    if (!isMyTurn || !turnDeadline) return;
    // The deadline is the server's time; take the clock difference off.
    const remaining = turnDeadline - useRoomStore.getState().clockOffset - Date.now();
    const fireAt = remaining - 5000;
    if (fireAt <= 0) return;
    const timeoutId = window.setTimeout(() => audioManager.play("timer-low"), fireAt);
    return () => window.clearTimeout(timeoutId);
  }, [isMyTurn, turnDeadline]);
}
