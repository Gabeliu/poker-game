import type { HandPhase } from "./types";

/** One quick-size button in the raise panel: what it says, and the "raise to" total it sets. */
export interface BetPreset {
  key: string;
  label: string;
  amount: number;
}

export interface BetPresetInput {
  phase: HandPhase;
  bigBlind: number;
  smallBlind: number;
  /** Every chip in the hand so far, this street's bets included. */
  pot: number;
  /** The bet to match this street (0 when nobody has bet). */
  currentBet: number;
  /** What the viewer already has in front of them this street. */
  myBet: number;
  /** The legal range for the "raise to" total. */
  min: number;
  max: number;
}

/**
 * The sizes a regular expects, the way online rooms size them:
 *  - preflop, unopened (or limped): 2.5x / 3x / 4x the big blind, then pot;
 *  - preflop, facing a raise: min, 3x the raise, pot;
 *  - postflop, first in: a third, half, three quarters of the pot, pot;
 *  - postflop, facing a bet: min, half pot, three-quarter pot, pot.
 * Then all-in. "Pot" is a true pot-sized raise: call first, then raise by the
 * whole pot that makes — at 1/2 blinds, raising first in, that's to 7.
 * Amounts are "raise to" totals, rounded to the small blind and kept inside
 * the legal range.
 */
export function betPresets(i: BetPresetInput): BetPreset[] {
  const unit = Math.max(1, i.smallBlind);
  const clamp = (v: number) => Math.min(i.max, Math.max(i.min, Math.round(v / unit) * unit));
  const toCall = Math.max(0, i.currentBet - i.myBet);
  const potRaise = (fraction: number) => i.currentBet + fraction * (i.pot + toCall);
  const bb = i.bigBlind;

  let sizes: [string, string, number][];
  if (i.phase === "preflop" && i.currentBet <= bb) {
    sizes = [["2.5x", "2.5×", 2.5 * bb], ["3x", "3×", 3 * bb], ["4x", "4×", 4 * bb], ["pot", "Pot", potRaise(1)]];
  } else if (i.phase === "preflop") {
    sizes = [["min", "Min", i.min], ["3x", "3×", 3 * i.currentBet], ["pot", "Pot", potRaise(1)]];
  } else if (i.currentBet === 0) {
    sizes = [["third", "⅓", potRaise(1 / 3)], ["half", "½", potRaise(1 / 2)], ["3q", "¾", potRaise(3 / 4)], ["pot", "Pot", potRaise(1)]];
  } else {
    sizes = [["min", "Min", i.min], ["half", "½ Pot", potRaise(1 / 2)], ["3q", "¾ Pot", potRaise(3 / 4)], ["pot", "Pot", potRaise(1)]];
  }
  return [...sizes.map(([key, label, v]) => ({ key, label, amount: clamp(v) })), { key: "allin", label: "All-in", amount: i.max }];
}
