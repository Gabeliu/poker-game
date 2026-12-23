import { preflopPercentile } from "../preflop";
import type { LoggedMove } from "../observer";
import { CARD_A, CARD_B, COMBOS, boardBuckets, handSet, rankHands, type HandSet } from "./cards";
import type { Spot } from "./spot";

/**
 * What a player's betting says they might hold, as a weight for each of the
 * 1,326 hands. One against one, the solver's own strategy answers that. With
 * more players in there's no strategy to look up, so this goes by how good
 * the hand is, and by how loose and how lively that player has been.
 */
export type Weights = Float32Array;

const PERCENTILE = Float32Array.from({ length: COMBOS }, (_, i) => preflopPercentile(CARD_A[i], CARD_B[i]));
/** 0 to 1, crossing a half at `at`. */
const above = (x: number, at: number, soft: number): number => 1 / (1 + Math.exp((at - x) / soft));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** How much wider than their average someone opens, by how many are still
 * to act behind them: the button plays twice what the first seat does. */
const BEHIND = [1.45, 1.35, 1.6, 1.15, 0.9, 0.78, 0.7, 0.64];

export function everyHand(board: readonly number[] = []): Weights {
  const out = new Float32Array(COMBOS).fill(1);
  return without(out, board);
}

/** Hands holding a card someone can see are out. */
export function without(weights: Weights, dead: readonly number[]): Weights {
  for (let i = 0; i < COMBOS; i++) if (dead.includes(CARD_A[i]) || dead.includes(CARD_B[i])) weights[i] = 0;
  return weights;
}

/** Everyone's range once the betting before the flop is done. */
export function preflopRanges(spot: Spot): Map<string, Weights> {
  const ranges = new Map(spot.players.map((p) => [p.id, everyHand()]));
  const n = spot.players.length;
  // Before the flop the first to act is the one after the big blind.
  const turn = (id: string) => (spot.players.findIndex((p) => p.id === id) + n - (n === 2 ? 1 : 2)) % n;
  let raises = 0;
  for (const m of spot.log) {
    if (m.street > 0) break;
    const w = ranges.get(m.player);
    if (!w) continue;
    const reads = spot.reads[m.player] ?? { vpip: 0.27, pfr: 0.2, hands: 0 };
    const behind = n - 1 - turn(m.player);
    const wider = (n <= 3 ? 1.5 : 1) * BEHIND[clamp(behind, 0, 7)];
    const open = clamp(reads.pfr * wider, 0.04, 0.85);
    const play = clamp(Math.max(reads.vpip, reads.pfr) * wider, 0.08, 0.95);
    if (m.kind === "raise") {
      const share = raises === 0 ? open : raises === 1 ? clamp(reads.pfr * 0.36, 0.025, 0.3) : clamp(reads.pfr * 0.14, 0.015, 0.14);
      each(w, (pct) => 0.02 + above(pct, 1 - share, 0.03));
      raises++;
    } else if (m.kind === "call") {
      const share = raises === 0 ? play : clamp(reads.vpip * (raises === 1 ? 0.75 : 0.3), 0.05, 0.7);
      const best = raises === 0 ? open * 0.6 : clamp(reads.pfr * (raises === 1 ? 0.25 : 0.06), 0.01, 0.2);
      each(w, (pct) => 0.02 + above(pct, 1 - share, 0.04) * (1 - 0.7 * above(pct, 1 - best, 0.02)));
    } else if (m.kind === "check") {
      each(w, (pct) => 1 - 0.65 * above(pct, 1 - open * 0.5, 0.03));
    }
  }
  return ranges;
}

function each(w: Weights, factor: (percentile: number) => number): void {
  for (let i = 0; i < COMBOS; i++) if (w[i] > 0) w[i] *= factor(PERCENTILE[i]);
}

export interface StreetRead {
  set: HandSet;
  /** How good each hand of the set is on this board, 0 to 1, cards to come
   * counted; and whether it's drawing to something. */
  strength: Float32Array;
  draws: Uint8Array;
}

export function readStreet(board: readonly number[]): StreetRead {
  const set = handSet(board);
  if (board.length === 5) {
    // The river: nothing left to come.
    return { set, strength: rankHands(set, board).percentile, draws: new Uint8Array(set.n) };
  }
  const { bucket, strength } = boardBuckets(set, board, board.length === 4 ? 44 : 40);
  return { set, strength, draws: Uint8Array.from(bucket, (b, i) => (b % 4 >= 2 && strength[i] < 0.72 ? 1 : 0)) };
}

export interface Habits {
  aggression: number;
  foldToBet: number;
  bluffiness: number;
}

/** How likely each kind of hand is to have done this on a street with more
 * than two in (or when there's nothing better to go by). `size` is the bet
 * as a share of the pot. */
export function likelihood(kind: LoggedMove["kind"], strength: number, draw: boolean, size: number, habits: Habits): number {
  if (kind === "raise") {
    const value = above(strength, clamp(0.72 + size * 0.06 - habits.aggression * 0.16, 0.5, 0.85), 0.05);
    const air = clamp(0.03 + habits.bluffiness * 0.28 + habits.aggression * 0.06, 0.03, 0.4);
    return clamp(value + (1 - value) * (draw ? 0.12 + air * 1.4 : air), 0.02, 1);
  }
  if (kind === "call") {
    const floor = clamp(0.34 + size * 0.22 + (habits.foldToBet - 0.45) * 0.5, 0.2, 0.75);
    return clamp((above(strength, floor, 0.06) + (draw ? 0.35 : 0)) * (1 - 0.45 * above(strength, 0.9, 0.03)), 0.02, 1);
  }
  if (kind === "check") return 1 - 0.55 * above(strength, 0.76, 0.05);
  return 1;
}

export function applyMove(w: Weights, read: StreetRead, kind: LoggedMove["kind"], size: number, habits: Habits): void {
  const { set, strength, draws } = read;
  for (let h = 0; h < set.n; h++) w[set.combo[h]] *= likelihood(kind, strength[h], draws[h] === 1, size, habits);
}
