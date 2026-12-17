import type { LegalActionInfo } from "@/server/engine/betting";
import type { ActionRequest, ClientRoomView } from "./types";

/**
 * Acting in advance, as online rooms let you: pick what to do while others
 * are still deciding, and it's done the moment the turn comes round.
 *  - "check-fold": check if nobody has bet, otherwise fold;
 *  - "check": check — dropped as soon as someone bets;
 *  - "call": call exactly this much — dropped if the price changes;
 *  - "call-any": call whatever it is (or check, if it's free).
 * Client-side only: the server just sees an ordinary action, on time.
 */
export type PreActionKind = "check-fold" | "check" | "call" | "call-any";

export interface PreAction {
  kind: PreActionKind;
  /** The hand it was chosen in: it never carries into the next one. */
  hand: number;
  /** For "check" and "call": the street and the price it was chosen against. */
  phase: string;
  toCall: number;
}

export function makePreAction(kind: PreActionKind, room: ClientRoomView, toCall: number): PreAction {
  return { kind, hand: room.hand.handNumber, phase: room.hand.phase, toCall };
}

/** Whether a queued choice still means what the player meant by it. */
export function preActionStillValid(pre: PreAction, room: ClientRoomView, toCall: number): boolean {
  if (pre.hand !== room.hand.handNumber) return false;
  if (pre.kind === "check" || pre.kind === "call") return pre.phase === room.hand.phase && pre.toCall === toCall;
  return true;
}

/** The action a queued choice takes when the turn arrives — null if it no longer applies (the player decides). */
export function resolvePreAction(pre: PreAction, info: LegalActionInfo): ActionRequest | null {
  const can = (a: ActionRequest["action"]) => info.legalActions.includes(a);
  switch (pre.kind) {
    case "check-fold":
      return can("check") ? { action: "check" } : can("fold") ? { action: "fold" } : null;
    case "check":
      return can("check") ? { action: "check" } : null;
    case "call":
      return can("call") && info.callAmount === pre.toCall ? { action: "call" } : null;
    case "call-any":
      return can("check") ? { action: "check" } : can("call") ? { action: "call" } : null;
  }
}
