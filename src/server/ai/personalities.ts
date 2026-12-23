import type { BotDifficulty } from "@/lib/bots";
import type { HouseId } from "@/lib/characters";

/**
 * How each Regular plays when the server plays them. Every number is a
 * tendency, not a rule: the decision still rests on the cards, the pot and
 * the price (decide.ts), and the same bot plays the same spot differently
 * from one hand to the next.
 */
export interface Personality {
  /** Share of starting hands it plays at all. */
  vpip: number;
  /** Share of starting hands it raises with. */
  pfr: number;
  /** How readily it bets and raises a good hand rather than calling or checking. */
  aggression: number;
  /** How often it bets or raises with little, hoping for a fold. */
  bluff: number;
  /** How hard it is to get it to fold a so-so hand. */
  stickiness: number;
  /** How often it checks or just calls a very strong hand, to spring it later. */
  trap: number;
  /** Its usual bet, as a share of the pot. */
  sizing: number;
  /** How much its bet sizes wander. */
  sizingSpread: number;
  /** Its taste for moving all in rather than betting a part. */
  shove: number;
  /** How much its whole style wanders from decision to decision. */
  chaos: number;
  /** How long it takes to act, as a multiple of an ordinary pause. */
  tempo: number;
  /** The chance it agrees to run the board twice. */
  runTwice: number;
}

export const PERSONALITIES: Record<HouseId, Personality> = {
  // The showman: plays plenty of hands, bets big and theatrically.
  ace: { vpip: 0.34, pfr: 0.22, aggression: 0.66, bluff: 0.3, stickiness: 0.32, trap: 0.15, sizing: 0.85, sizingSpread: 0.25, shove: 0.25, chaos: 0.12, tempo: 1.05, runTwice: 0.8 },
  // The patient one: few hands, punishing raises, and the odd trap.
  shark: { vpip: 0.19, pfr: 0.15, aggression: 0.72, bluff: 0.14, stickiness: 0.2, trap: 0.45, sizing: 0.65, sizingSpread: 0.1, shove: 0.15, chaos: 0.04, tempo: 1.3, runTwice: 0.25 },
  // The wild card: anything, any size, any time.
  jinx: { vpip: 0.36, pfr: 0.2, aggression: 0.5, bluff: 0.3, stickiness: 0.35, trap: 0.3, sizing: 0.7, sizingSpread: 0.9, shove: 0.22, chaos: 0.6, tempo: 1, runTwice: 0.6 },
  // The quiet one: careful, cautious, rarely bluffs.
  ghost: { vpip: 0.15, pfr: 0.08, aggression: 0.35, bluff: 0.04, stickiness: 0.15, trap: 0.2, sizing: 0.5, sizingSpread: 0.1, shove: 0.05, chaos: 0.03, tempo: 1.25, runTwice: 0.3 },
  // The loudest seat: first to raise, and raises big.
  riot: { vpip: 0.52, pfr: 0.38, aggression: 0.86, bluff: 0.36, stickiness: 0.3, trap: 0.05, sizing: 1.05, sizingSpread: 0.3, shove: 0.45, chaos: 0.15, tempo: 0.7, runTwice: 0.5 },
  // The mastermind: price-perfect calls, sizes matched to the hand, reads the table.
  monarch: { vpip: 0.24, pfr: 0.18, aggression: 0.62, bluff: 0.18, stickiness: 0.2, trap: 0.2, sizing: 0.66, sizingSpread: 0.05, shove: 0.12, chaos: 0.02, tempo: 1.2, runTwice: 0.2 },
  // The underdog: fast, fearless, hard to shake off a hand.
  zip: { vpip: 0.45, pfr: 0.16, aggression: 0.45, bluff: 0.15, stickiness: 0.6, trap: 0.08, sizing: 0.55, sizingSpread: 0.2, shove: 0.35, chaos: 0.12, tempo: 0.55, runTwice: 0.65 },
  // The pest: bluffs far more than it should.
  gremlin: { vpip: 0.38, pfr: 0.26, aggression: 0.6, bluff: 0.56, stickiness: 0.25, trap: 0.1, sizing: 0.75, sizingSpread: 0.35, shove: 0.2, chaos: 0.2, tempo: 0.85, runTwice: 0.7 },
  // The owner: the solver decides (solver/brain.ts). This is only for the
  // hand it can't, and for the pause before each move, always the same.
  tycoon: { vpip: 0.3, pfr: 0.24, aggression: 0.7, bluff: 0.24, stickiness: 0.28, trap: 0.15, sizing: 0.7, sizingSpread: 0.15, shove: 0.12, chaos: 0, tempo: 1.1, runTwice: 0.5 },
};

/** What each difficulty is allowed to work with, and how cleanly. */
export interface Skill {
  /** Boards dealt out per decision. */
  iterations: number;
  /** How far off its sense of its own hand can be (± share of the pot). */
  equityNoise: number;
  /** How much it weighs the price of a call (0 ignores it, 1 exact). */
  potOdds: number;
  /** How much it reads opponents: what their betting means, who folds. */
  reads: number;
  /** How much it plays its position. */
  position: number;
  /** The chance any one decision is simply a mistake. */
  mistakes: number;
}

export const SKILL: Record<BotDifficulty, Skill> = {
  easy: { iterations: 250, equityNoise: 0.14, potOdds: 0.45, reads: 0, position: 0.2, mistakes: 0.14 },
  medium: { iterations: 700, equityNoise: 0.06, potOdds: 0.85, reads: 0.5, position: 0.7, mistakes: 0.04 },
  hard: { iterations: 1500, equityNoise: 0.02, potOdds: 1, reads: 1, position: 1, mistakes: 0 },
};
