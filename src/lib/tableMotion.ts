import type { ClientRoomView } from "./types";
import { boardResultKey } from "./resultKey";

export type ActionLabel = "Fold" | "All in" | "Raise" | "Bet" | "Call" | "Check" | "Offline";
export type TableCue =
  | { kind: "bet"; player: string; amount: number; heavy: boolean }
  | { kind: "action"; player: string; label: ActionLabel }
  | { kind: "win"; player: string; amount: number; run: number; rank: number }
  | { kind: "showdown"; title: string; rank: number; run: number };

export const HAND_TITLES = [
  "High card", "One pair", "Two pair", "Three of a kind", "Straight",
  "Flush", "Full house", "Four of a kind", "Straight flush",
];

/** Presentation only. Each view is complete, including when a call closes
 * the street and the player's currentBet is already back to zero. */
export function tableCues(before: ClientRoomView, now: ClientRoomView): TableCue[] {
  if (now.id !== before.id || now.stateVersion <= before.stateVersion) return [];
  const hand = now.hand;
  const deal = hand.handNumber !== before.hand.handNumber;
  const cues: TableCue[] = [];
  for (const p of now.players) {
    if (p.seat === null) continue;
    const prev = before.players.find(other => other.id === p.id);
    if (!prev && !deal) continue;
    const amount = p.totalCommittedThisHand - (deal ? 0 : prev?.totalCommittedThisHand ?? 0);
    const allIn = p.handStatus === "all-in" || (amount > 0 && amount === prev?.chips && !deal);
    if (amount > 0) cues.push({ kind: "bet", player: p.id, amount, heavy: allIn });
    if (deal || !prev) continue;

    let label: ActionLabel | undefined;
    if (p.handStatus === "folded" && prev.handStatus !== "folded") label = "Fold";
    else if (allIn && prev.handStatus !== "all-in") label = "All in";
    else if (amount > 0) {
      label = hand.lastAggressorId !== p.id ? "Call" : before.hand.currentBetAmount ? "Raise" : "Bet";
    } else if (prev.connectionStatus !== p.connectionStatus && p.connectionStatus === "disconnected") {
      label = "Offline";
    } else if (before.hand.activePlayerId === p.id &&
      ((!prev.hasActedThisStreet && p.hasActedThisStreet) || hand.phase !== before.hand.phase) &&
      hand.phase !== "hand-complete") {
      label = "Check";
    }
    if (label) cues.push({ kind: "action", player: p.id, label });
  }

  const boards = [hand.result, hand.secondBoard?.result];
  const previous = [before.hand.result, before.hand.secondBoard?.result];
  boards.forEach((result, index) => {
    if (!result || boardResultKey(hand.handNumber, result) ===
      boardResultKey(before.hand.handNumber, previous[index])) return;
    // Pool side pots paid to the same seat on this run into a single throw.
    const amounts = new Map<string, number>();
    for (const w of result.winners) amounts.set(w.playerId, (amounts.get(w.playerId) ?? 0) + w.amount);
    const run = hand.secondBoard ? index + 1 : 0;
    const leader = result.winners[0];
    const best = leader && result.revealedHands[leader.playerId];
    if (best) {
      const title = best.description === "Royal Flush" ? best.description : HAND_TITLES[best.rank];
      cues.push({ kind: "showdown", title, rank: best.rank, run });
    }
    for (const [player, amount] of amounts) {
      cues.push({ kind: "win", player, amount, run, rank: result.revealedHands[player]?.rank ?? -1 });
    }
  });
  return cues;
}
