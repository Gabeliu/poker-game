import { REGULAR_IDS, type CharacterId, type HouseId, type RegularId } from "./characters";
import type { BotDifficulty } from "./bots";

/**
 * The Back Room: one person against the Regulars, one at a time, at a table
 * nobody else can sit at. Each game is an ordinary table (src/server plays
 * it like any other) with fixed stacks, blinds that climb, and a house rule;
 * take every chip and the next chair is yours. Each Regular also has a tell,
 * something that slips out when they hold it or when they're lying about it.
 * Learn all eight, and use them on everyone at once in the ninth game.
 *
 * Then there's the owner. Tycoon has no tell, thinks properly (the solver:
 * src/server/ai/solver), and has a second case of chips under the table.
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
  | "house"
  /** The owner: out of chips, there is a second case to open. */
  | "vault";

export interface Stage {
  /** Who's across the table: a Regular, everyone, or the owner. */
  id: HouseId | "house";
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
  { id: "tycoon", rule: "vault", difficulty: "hard", yours: 8_000, theirs: 8_000, every: 12, seconds: 45 },
];

/** The last game, and the only one its winner gets to show off. */
export const BOSS: Stage = STAGES[STAGES.length - 1];
/** What's in the owner's second case: as much as you've got, once you've
 * taken everything in the first. Level again: the owner has to be beaten twice. */
export const SECOND_CASE = BOSS.yours + BOSS.theirs;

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
  /** Cases of chips the owner hasn't opened yet (the rule "vault"). */
  cases?: number;
  /** The most the player has had at the end of a hand (the rule "vault"). */
  peak?: number;
  /** The assistant has been on during this game: a win still counts, but it
   * doesn't earn the owner's seal. */
  helped?: boolean;
}

/** What the band plays for the owner's own game: one piece until the first
 * case is gone, another from then on, and neither once you've won. */
export function bossMusic(run: RunState | undefined): "boss" | "boss-final" | "home" | null {
  if (!run || STAGES[run.stage] !== BOSS) return null;
  return run.status === "won" ? "home" : run.cases ? "boss" : "boss-final";
}

export function isStage(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= 0 && n < STAGES.length;
}

/** Who sits across from someone playing as `mine`: the stage's Regular, or
 * in the last game all of them but the player's own. Someone who isn't
 * playing one of them faces the first seven, as many as there are chairs. */
export function opponentsAt(stage: Stage, mine: CharacterId | null | undefined): HouseId[] {
  return stage.id === "house" ? REGULAR_IDS.filter((id) => id !== mine).slice(0, 7) : [stage.id];
}

// ---------------------------------------------------------------- tells

/** When a Regular's tell slips out: betting with nothing much, or holding
 * something good. (What each one does is words and drawing: i18n
 * `backRoom.tells`, and back-room.css.) */
export type TellMeaning = "bluffing" | "strong";

export const TELLS: Record<RegularId, TellMeaning> = {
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
  character: RegularId;
}

// ---------------------------------------------------------------- progress

/** What this device remembers (localStorage): games won, in how many hands
 * at best, and how often each has beaten the player. */
export interface Progress {
  best: Partial<Record<Stage["id"], number>>;
  losses: Partial<Record<Stage["id"], number>>;
  /** The owner's gold seal: beat Tycoon, and with nobody's help. */
  seal?: boolean;
}

/** Whether whoever's in this game has a tell at all: everyone at once hasn't
 * one of their own, and the owner hasn't one. */
export const hasTell = (id: Stage["id"]): id is RegularId => id in TELLS;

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

/** Every game won, the owner's included: what the Kraken comes up for. */
export const beatEveryone = (progress: Progress): boolean => gamesWon(progress) === STAGES.length;

/** Whether the player has worked out (or been shown) a Regular's tell: by
 * beating them, or, since nobody should be stuck, by losing twice. */
export function knowsTell(progress: Progress, id: RegularId): boolean {
  return progress.best[id] !== undefined || (progress.losses[id] ?? 0) >= 2;
}

export function withResult(progress: Progress, id: Stage["id"], won: boolean, hands: number, helped = false): Progress {
  if (won) return { ...progress, ...(id === BOSS.id && !helped && { seal: true }), best: { ...progress.best, [id]: Math.min(progress.best[id] ?? Infinity, Math.max(1, hands)) } };
  return { ...progress, losses: { ...progress.losses, [id]: (progress.losses[id] ?? 0) + 1 } };
}

/** The same person's progress from two places, put together: every win on
 * either (the quicker one), and the most losses. In any order and as often
 * as you like, the answer's the same. */
export function mergeProgress(a: Progress, b: Progress): Progress {
  const each = (key: "best" | "losses", pick: (x: number, y: number) => number) =>
    Object.fromEntries(
      STAGES.flatMap(({ id }) => {
        const x = a[key][id], y = b[key][id];
        return x === undefined && y === undefined ? [] : [[id, x === undefined ? y : y === undefined ? x : pick(x, y)]];
      })
    );
  return { best: each("best", Math.min), losses: each("losses", Math.max), ...((a.seal || b.seal) && { seal: true }) };
}

/** Whatever came in, as progress: anything that isn't ours dropped. */
export function cleanProgress(value: unknown): Progress {
  const saved = value && typeof value === "object" ? (value as { best?: unknown; losses?: unknown; seal?: unknown }) : {};
  const clean = (counts: unknown) =>
    Object.fromEntries(
      STAGES.flatMap(({ id }) => {
        const n = counts && typeof counts === "object" ? (counts as Record<string, unknown>)[id] : undefined;
        return typeof n === "number" && Number.isFinite(n) && n >= 1 ? [[id, Math.min(Math.floor(n), 99_999)]] : [];
      })
    );
  const best = clean(saved.best);
  return { best, losses: clean(saved.losses), ...(saved.seal === true && BOSS.id in best && { seal: true }) };
}

/** Reads what was saved. */
export function parseProgress(raw: string | null): Progress {
  if (!raw) return NO_PROGRESS;
  try {
    return cleanProgress(JSON.parse(raw));
  } catch {
    return NO_PROGRESS;
  }
}
