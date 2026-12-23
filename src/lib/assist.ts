import type { HandState } from "./types";

/**
 * The strategist: G-Money's assistant (src/server/services/assistant.ts).
 * It says what it would do and why, from what G-Money can see, and nothing
 * more. On its own with AI players it's simply on or off. With anyone else
 * at the table it's a practice table: they're all asked, it starts when the
 * last of them says yes, everyone can see it's on, and any of them can stop
 * it at any time.
 */
export interface AssistState {
  /** Whose it is. */
  by: string;
  /** The other people at the table who've said yes. */
  agreed: string[];
}

type Who = { id: string; bot?: unknown };

/** Everyone else at the table who's a person. */
export const othersHere = <P extends Who>(players: readonly P[], id: string): P[] => players.filter((p) => !p.bot && p.id !== id);

/** The people who still have to say yes. */
export const waitingOn = <P extends Who>(players: readonly P[], assist: AssistState): P[] =>
  othersHere(players, assist.by).filter((p) => !assist.agreed.includes(p.id));

export const assistOn = (players: readonly Who[], assist: AssistState | undefined): boolean =>
  assist !== undefined && waitingOn(players, assist).length === 0;

/** One turn at the table, so an answer that comes late can be told from the
 * one being waited for. */
export const turnKey = (hand: Pick<HandState, "handNumber" | "phase" | "activePlayerId" | "currentBetAmount" | "turnDeadline">): string =>
  [hand.handNumber, hand.phase, hand.activePlayerId, hand.currentBetAmount, hand.turnDeadline].join(":");

type MoveKind = "fold" | "check" | "call" | "raise";

export interface AssistMove {
  kind: MoveKind;
  /** For a bet or raise: the street total. */
  to: number;
  allIn: boolean;
  /** How often to do it, 0 to 1. */
  share: number;
  /** What it's worth in chips, against folding now. */
  ev: number | null;
}

/** How much to lean on an answer. `checked`: a river solved and measured,
 * with next to nothing left for a perfect opponent to win from it. Nothing
 * else is ever measured, so nothing else ever says so. */
export type Confidence = "checked" | "good" | "fair" | "rough";

export interface AssistOpponent {
  id: string;
  /** How likely each of the 169 kinds of hand is for them, the likeliest 1:
   * rows and columns from ace down to two, suited above the diagonal. */
  grid: number[];
  /** Share of all hands that's as much as. */
  width: number;
  /** Seen against a balanced player's, where there's a clear difference. */
  habits: { what: "fold" | "raise"; seen: number; expected: number; times: number }[];
  /** What they've done at this table (null until there's enough of it). */
  reads: { hands: number; vpip: number; foldToBet: number; aggression: number } | null;
}

export interface AssistAnswer {
  turn: string;
  moves: AssistMove[];
  /** Share of the pot against what they might hold. */
  equity: number;
  /** The share a call needs to pay for itself (null with nothing to call). */
  need: number | null;
  pot: number;
  toCall: number;
  /** Who acts last from here on: the better place to be. */
  last: boolean;
  /** The most that can still go in, in big blinds. */
  deep: number;
  versus: AssistOpponent[];
  confidence: Confidence;
  method: "solved" | "studied" | "estimated";
  /** On a checked river: the most a perfect opponent could win, as a share
   * of the pot. */
  accuracy: number | null;
}

/** The move to make: the one it would make most, however the bet sizes
 * split it (an action done half the time in three sizes is still the one). */
export function bestMove(moves: readonly AssistMove[]): AssistMove {
  const often = (kind: MoveKind) => moves.reduce((sum, m) => sum + (m.kind === kind ? m.share : 0), 0);
  return moves.reduce((best, m) => {
    const d = often(m.kind) - often(best.kind);
    return Math.abs(d) > 1e-6 ? (d > 0 ? m : best) : m.share > best.share ? m : best;
  });
}
