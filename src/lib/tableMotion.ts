import type { ClientRoomView } from "./types";
import { boardResultKey } from "./resultKey";

export type ActionLabel = "Fold" | "All in" | "Raise" | "Bet" | "Call" | "Check" | "Offline";
export type TableCue =
  | { kind: "bet"; player: string; amount: number; heavy: boolean }
  | { kind: "action"; player: string; label: ActionLabel }
  | { kind: "win"; player: string; amount: number; run: number; rank: number }
  | { kind: "showdown"; title: string; rank: number; run: number }
  /** Two players left, at least one all in, nothing more to bet. */
  | { kind: "faceoff"; players: [string, string] }
  /** The run-it decision resolved. */
  | { kind: "runit"; runs: 1 | 2 };

export const HAND_TITLES = [
  "High card", "One pair", "Two pair", "Three of a kind", "Straight",
  "Flush", "Full house", "Four of a kind", "Straight flush",
];

/**
 * Betting just closed with exactly two players left and at least one of them
 * all in, so the hand is going to the cards: true on the one view where the
 * run-it decision (or, with run it twice off, the paced runout) first
 * appears. An all-in called on the river skips this — it goes straight to
 * the showdown stamp. Shared by the stamp and its sound.
 */
export function allInFaceoff(before: ClientRoomView, now: ClientRoomView): [string, string] | null {
  if (now.hand.handNumber !== before.hand.handNumber) return null;
  if (before.hand.runItDecision || before.hand.runout) return null;
  if (!now.hand.runItDecision && !now.hand.runout) return null;
  const left = now.players.filter(p => p.seat !== null && (p.handStatus === "active" || p.handStatus === "all-in"));
  if (left.length !== 2 || !left.some(p => p.handStatus === "all-in")) return null;
  return [left[0].id, left[1].id];
}

/** The run-it decision just resolved: how many times the board runs. */
export function runItResolved(before: ClientRoomView, now: ClientRoomView): 1 | 2 | null {
  if (now.hand.handNumber !== before.hand.handNumber) return null;
  if (!before.hand.runItDecision || now.hand.runItDecision) return null;
  return now.hand.runout?.runs ?? (now.hand.secondBoard ? 2 : null);
}

export interface HandWinner {
  player: string;
  /** Everything they collected, over both runs. */
  amount: number;
  /** Won at a showdown, with cards shown (not everyone folding). */
  contested: boolean;
  /** Someone was all in this hand. */
  allIn: boolean;
}

/**
 * The hand just finished: who took the most, for the winner's celebration.
 * Only on the view where it ends (never replayed), and null when nothing
 * was won or the pot was chopped: the runner-up took as much, give or take
 * the odd chips a split leaves (at most one per pot on each board).
 */
export function handWinner(before: ClientRoomView, now: ClientRoomView): HandWinner | null {
  if (now.id !== before.id || now.hand.handNumber !== before.hand.handNumber) return null;
  if (now.hand.phase !== "hand-complete" || before.hand.phase === "hand-complete") return null;
  const boards = [now.hand.result, now.hand.secondBoard?.result].filter((b): b is NonNullable<typeof b> => !!b);
  const totals = new Map<string, number>();
  for (const board of boards) for (const w of board.winners) totals.set(w.playerId, (totals.get(w.playerId) ?? 0) + w.amount);
  const ranked = [...totals].sort((a, b) => b[1] - a[1]);
  const oddChips = boards.reduce((n, b) => n + new Set(b.winners.map((w) => w.potId)).size, 0);
  if (!ranked.length || ranked[0][1] <= 0 || (ranked.length > 1 && ranked[0][1] - ranked[1][1] <= oddChips)) return null;
  const [player, amount] = ranked[0];
  return {
    player,
    amount,
    contested: boards.some((b) => Object.keys(b.revealedHands).length > 0),
    allIn: !!now.hand.secondBoard || before.players.some((p) => p.handStatus === "all-in"),
  };
}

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

  const faceoff = allInFaceoff(before, now);
  if (faceoff) cues.push({ kind: "faceoff", players: faceoff });
  const runs = runItResolved(before, now);
  if (runs) cues.push({ kind: "runit", runs });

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
