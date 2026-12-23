import type { ActionRequest } from "@/lib/types";
import { legalMoves, type Advice, type AdviceMove, type Limits } from "./solver/brain";
import type { Spot } from "./solver/spot";
import { studiedMoves } from "./solver/studied";

/**
 * How the last table's boss turns what the solver says into a move: it does
 * each thing as often as it's meant to, so there's no pattern to learn, but
 * leaves out what it would hardly ever do (in a solve cut short, that's
 * mostly noise).
 */
const HARDLY_EVER = 0.07;

/** How long the solver may take over a move: well inside the pause a
 * person would make. On a fast machine it's done sooner. */
export const BOSS_LIMITS: Limits = { ms: 2_200 };

/** How long the boss sits there before a move. It goes by the street and
 * the money, never by the cards: there's nothing to read in it. */
export function bossPause(spot: Spot, firstOnStreet: boolean, random: () => number): number {
  const stack = Math.min(...spot.players.map((p) => p.chips));
  const share = Math.min(1, spot.pot / Math.max(1, stack));
  return 1_000 + random() * 1_100 + share * (600 + random() * 1_500) + (spot.board.length ? 300 : 0) + (firstOnStreet ? 700 : 0);
}

/** What it would do without the solver: the strategy it knows by heart, if
 * the hand is one it covers. */
export function offhand(spot: Spot, random: () => number): ActionRequest | null {
  const moves = studiedMoves(spot);
  return moves && actionFor(pickMove(legalMoves(spot, moves.map((m) => ({ ...m, ev: null }))), random), spot);
}

export function pickMove(moves: readonly AdviceMove[], random: () => number): AdviceMove {
  const real = moves.filter((m) => m.share >= HARDLY_EVER);
  const from = real.length ? real : [moves.reduce((best, m) => (m.share > best.share ? m : best))];
  let x = random() * from.reduce((sum, m) => sum + m.share, 0);
  for (const m of from) if ((x -= m.share) <= 0) return m;
  return from.at(-1)!;
}

export function actionFor(move: AdviceMove, spot: Spot): ActionRequest {
  if (move.kind !== "raise") return { action: move.kind };
  if (move.allIn) return { action: "all-in" };
  // The first bet on a street after the flop is a bet; anything else raises.
  const opens = spot.board.length > 0 && !spot.log.some((m) => m.street === spot.board.length - 2 && m.kind === "raise");
  return { action: opens ? "bet" : "raise", amount: move.to };
}

export function playAdvice(advice: Advice, spot: Spot, random: () => number): ActionRequest {
  return actionFor(pickMove(advice.moves, random), spot);
}
