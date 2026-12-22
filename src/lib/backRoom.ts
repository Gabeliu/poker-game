import { CHARACTER_IDS, type CharacterId } from "./characters";
import type { BotDifficulty } from "./bots";

/**
 * The Back Room: one person against the Regulars, one at a time, at a table
 * nobody else can sit at. Each game is an ordinary table (src/server plays
 * it like any other) with fixed stacks, blinds that climb, and a house rule;
 * take every chip and the next chair is yours. Each Regular also has a tell,
 * something that slips out when they hold it or when they're lying about it.
 * Learn all eight, and use them on everyone at once in the last game.
 *
 * Shared by the server (which runs the game) and the screens around it.
 */

export type HouseRule =
  /** A short clock and short stacks. */
  | "sprint"
  /** The other side starts with some of yours. */
  | "sticky"
  /** Blinds go up every few hands. */
  | "loud"
  /** Every all-in between two players is run twice. */
  | "encore"
  /** Nobody knows the blinds until the hand is dealt. */
  | "wild"
  /** Everyone's second card stays face down until the flop. */
  | "dark"
  /** Deep stacks, and all the time in the world. */
  | "deep"
  /** The boss: twice your chips. */
  | "crown"
  /** All of them at once. */
  | "house";

export interface Stage {
  /** The Regular across the table, or everyone. */
  id: CharacterId | "house";
  rule: HouseRule;
  difficulty: BotDifficulty;
  /** Starting stacks: yours, and each of theirs. */
  yours: number;
  theirs: number;
  /** The blinds go up after this many hands. */
  every: number;
  /** Seconds to act. */
  seconds: number;
}

export const STAGES: readonly Stage[] = [
  { id: "zip", rule: "sprint", difficulty: "easy", yours: 2_500, theirs: 1_500, every: 6, seconds: 12 },
  { id: "gremlin", rule: "sticky", difficulty: "easy", yours: 4_000, theirs: 5_000, every: 8, seconds: 25 },
  { id: "riot", rule: "loud", difficulty: "medium", yours: 6_000, theirs: 6_000, every: 5, seconds: 25 },
  { id: "ace", rule: "encore", difficulty: "medium", yours: 4_000, theirs: 4_000, every: 8, seconds: 25 },
  { id: "jinx", rule: "wild", difficulty: "medium", yours: 6_000, theirs: 6_000, every: 8, seconds: 25 },
  { id: "ghost", rule: "dark", difficulty: "medium", yours: 4_000, theirs: 4_000, every: 8, seconds: 30 },
  { id: "shark", rule: "deep", difficulty: "hard", yours: 8_000, theirs: 8_000, every: 10, seconds: 45 },
  { id: "monarch", rule: "crown", difficulty: "hard", yours: 4_000, theirs: 8_000, every: 9, seconds: 30 },
  { id: "house", rule: "house", difficulty: "medium", yours: 5_000, theirs: 2_500, every: 8, seconds: 25 },
];

/** What the blinds climb through. */
export const BLIND_LEVELS: readonly (readonly [small: number, big: number])[] = [
  [25, 50], [50, 100], [75, 150], [100, 200], [150, 300], [200, 400], [300, 600], [500, 1_000], [800, 1_600], [1_500, 3_000],
];

/** Jinx's blinds: this many times the level's, drawn for every hand. */
export const WILD_BLINDS: readonly number[] = [1, 1, 1, 2, 2, 3, 4];

export type RunStatus =
  /** Everyone's seated; waiting for the person to have the first hand dealt. */
  | "ready"
  | "playing"
  | "won"
  | "lost";

/** How a Back Room game is going (RoomState.run): everyone's own business
 * only in the sense that there's one person at the table to see it. */
export interface RunState {
  /** Index into STAGES. */
  stage: number;
  status: RunStatus;
  /** Index into BLIND_LEVELS. */
  level: number;
  /** Hands left before the blinds go up, the one being played included. */
  handsLeft: number;
  /** Hands finished so far. */
  hands: number;
}

export function isStage(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= 0 && n < STAGES.length;
}

/** Who sits across from someone playing as `mine`: the stage's Regular, or
 * in the last game all of them but the player's own. */
export function opponentsAt(stage: Stage, mine: CharacterId | null | undefined): CharacterId[] {
  return stage.id === "house" ? CHARACTER_IDS.filter((id) => id !== mine) : [stage.id];
}

// ---------------------------------------------------------------- tells

/** When a Regular's tell slips out: betting with nothing much, or holding
 * something good. (What each one does is words and drawing: i18n
 * `backRoom.tells`, and back-room.css.) */
export type TellMeaning = "bluffing" | "strong";

export const TELLS: Record<CharacterId, TellMeaning> = {
  ace: "strong",
  shark: "strong",
  jinx: "strong",
  ghost: "strong",
  riot: "bluffing",
  monarch: "bluffing",
  zip: "strong",
  gremlin: "bluffing",
};

/** One slip, sent on its own as it happens ("club:tell"). */
export interface Tell {
  id: string;
  from: string;
  character: CharacterId;
}

// ---------------------------------------------------------------- progress

/** What this device remembers (localStorage): games won, in how many hands
 * at best, and how often each has beaten the player. */
export interface Progress {
  best: Partial<Record<Stage["id"], number>>;
  losses: Partial<Record<Stage["id"], number>>;
}

export const NO_PROGRESS: Progress = { best: {}, losses: {} };

/** The first game not won yet: the one that's open (every one before it
 * can be played again). All won: the last. */
export function openStage(progress: Progress): number {
  const next = STAGES.findIndex((s) => progress.best[s.id] === undefined);
  return next < 0 ? STAGES.length - 1 : next;
}

export function gamesWon(progress: Progress): number {
  return STAGES.filter((s) => progress.best[s.id] !== undefined).length;
}

/** Whether the player has worked out (or been shown) a Regular's tell: by
 * beating them, or, since nobody should be stuck, by losing twice. */
export function knowsTell(progress: Progress, id: CharacterId): boolean {
  return progress.best[id] !== undefined || (progress.losses[id] ?? 0) >= 2;
}

export function withResult(progress: Progress, id: Stage["id"], won: boolean, hands: number): Progress {
  if (won) return { ...progress, best: { ...progress.best, [id]: Math.min(progress.best[id] ?? Infinity, Math.max(1, hands)) } };
  return { ...progress, losses: { ...progress.losses, [id]: (progress.losses[id] ?? 0) + 1 } };
}

/** Reads what was saved, dropping anything that isn't ours. */
export function parseProgress(raw: string | null): Progress {
  if (!raw) return NO_PROGRESS;
  try {
    const saved = JSON.parse(raw) as { best?: unknown; losses?: unknown };
    const clean = (value: unknown) =>
      Object.fromEntries(
        STAGES.flatMap(({ id }) => {
          const n = value && typeof value === "object" ? (value as Record<string, unknown>)[id] : undefined;
          return typeof n === "number" && Number.isFinite(n) && n >= 1 ? [[id, Math.floor(n)]] : [];
        })
      );
    return { best: clean(saved.best), losses: clean(saved.losses) };
  } catch {
    return NO_PROGRESS;
  }
}
