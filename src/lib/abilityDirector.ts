import type { AbilityMode } from "./presentationPrefs";

/** Which move a betting action earns. Check, call and fold earn none: they
 * keep their ordinary table animation. A bet gets a restrained flourish at
 * the seat; a raise is the character's skill, an all-in their ultimate.
 * Taking the pot earns the winner's celebration, "win". */
export type AbilityKind = "skill" | "ultimate" | "win";

/** How big the performance is drawn:
 *  - full: the whole panel, pose, lettering and effects (ultimate adds the
 *    eye close-up beat)
 *  - lite: the same panel, short and without the close-up
 *  - stamp: a small badge with the character's face and move name */
export type AbilityVariant = "full" | "lite" | "stamp";

export interface AbilityPlan {
  variant: AbilityVariant;
  /** Total on-screen time, entrance to exit. */
  ms: number;
  /** The clock the choreography is drawn on (see ABILITY_BEAT_MS). */
  beat: number;
}

/** The choreography clock per variant (ms). Every Regular's entrance, hits
 * and exit are drawn as fractions of it (and their stingers are timed to
 * it), so everyone's move lands at the same moments and stays snappy. */
export const ABILITY_BEAT_MS = {
  skill: { full: 560, lite: 230, stamp: 320 },
  ultimate: { full: 1300, lite: 380, stamp: 420 },
  win: { full: 760, lite: 300, stamp: 360 },
} as const;

/** How long each variant stays on screen (ms), the same for every Regular.
 * Longer than its beat: the extra is all hold — the move landed and its
 * name readable — because at beat length the name was gone before most
 * people had read it. Entrances keep the beat's speed; exits have a length
 * of their own (EXIT_MS). A full move's closing hit (STINGER_CLOSE_S in
 * audio/music.ts) comes as its exit starts. */
export const ABILITY_MS = {
  skill: { full: 1800, lite: 1000, stamp: 1100 },
  ultimate: { full: 2880, lite: 1500, stamp: 1300 },
  win: { full: 4000, lite: 2400, stamp: 1300 },
} as const;

/** How long a show takes to leave, at least. On the short beats the drawn
 * exit was over in 40 to 90 ms: gone between two frames, as if something had
 * cut it off. */
export const EXIT_MS = { full: 200, lite: 160, stamp: 140 } as const;

export function abilityExit(variant: AbilityVariant): number {
  return EXIT_MS[variant];
}

/** The last part of a win's hold, when everything in it has happened and
 * the winner simply stands there: its sound's closing hit comes as this
 * starts, with time to ring out before the show leaves. */
export const WIN_REST_MS = 372;

export function abilityRest(kind: AbilityKind, variant: AbilityVariant): number {
  return kind === "win" && variant === "full" ? WIN_REST_MS : 0;
}

/** The still part of each variant, as fractions of its beat: everything
 * has landed by the first (for a full all-in, the eyes and the second
 * entrance too) and the exit starts at the second. That stretch is what
 * grows to fill ABILITY_MS. */
export function abilityHold(kind: AbilityKind, variant: AbilityVariant): readonly [number, number] {
  if (variant === "stamp") return [0.26, 0.8];
  return kind === "ultimate" && variant === "full" ? [0.55, 0.84] : [0.28, 0.84];
}

/** Recent performances closer together than this count as a rapid run. */
export const RAPID_WINDOW_MS = 2600;
/** An all-in this soon after the previous performance is cut short. */
const STACKED_ULTIMATE_MS = 1500;

/**
 * Decides whether, and how big, a performance plays. Pure: the same inputs
 * always give the same plan, and the saved preference is only read, never
 * changed — rapid play shortens what's drawn, not what the player chose.
 *
 * `recentStarts` are the start times (same clock as `now`) of performances
 * already shown at this table, newest last.
 */
export function planAbility(
  kind: AbilityKind,
  mode: AbilityMode,
  reducedMotion: boolean,
  recentStarts: readonly number[],
  now: number
): AbilityPlan | null {
  if (reducedMotion || mode === "off") return null;
  if (mode === "ultimates" && kind === "skill") return null;

  const recent = recentStarts.filter((t) => now - t >= 0 && now - t < RAPID_WINDOW_MS);
  const last = recentStarts.length ? now - recentStarts[recentStarts.length - 1] : Infinity;
  let variant: AbilityVariant = mode === "lite" ? "lite" : "full";

  if (kind === "skill") {
    // First raise: as chosen. An immediate re-raise: shortened. A run of
    // them: a compact stamp each, so the table never feels like it's
    // waiting on a show.
    if (recent.length >= 2) variant = "stamp";
    else if (recent.length === 1) variant = "lite";
  } else {
    // Consecutive all-ins replace each other (never overlap); one right on
    // the heels of another is shortened, and a pile-up becomes stamps.
    if (recent.length >= 3) variant = "stamp";
    else if (last < STACKED_ULTIMATE_MS && variant === "full") variant = "lite";
  }

  return { variant, ms: abilityLength(kind, variant), beat: abilityBeat(kind, variant) };
}

/**
 * Whether, and how big, the winner's celebration plays when a hand ends.
 * Pure, like planAbility. Every pot won gets the whole thing, however it
 * was won: it's the end of the hand, so it takes over from anything still
 * playing. "Lite" shortens it, and "Ultimates only" keeps it for all-in
 * hands that went to the cards.
 */
export function planWin(
  mode: AbilityMode,
  reducedMotion: boolean,
  hand: { contested: boolean; allIn: boolean }
): AbilityPlan | null {
  if (reducedMotion || mode === "off") return null;
  if (mode === "ultimates" && !(hand.contested && hand.allIn)) return null;
  const variant: AbilityVariant = mode === "lite" ? "lite" : "full";
  return { variant, ms: abilityLength("win", variant), beat: abilityBeat("win", variant) };
}

export function abilityLength(kind: AbilityKind, variant: AbilityVariant): number {
  return ABILITY_MS[kind][variant];
}

export function abilityBeat(kind: AbilityKind, variant: AbilityVariant): number {
  return ABILITY_BEAT_MS[kind][variant];
}

/**
 * Stretches a performance's hold to fill its on-screen time. Every
 * animation in it was drawn on the beat clock; this re-times them so that
 * everything up to `hold[0]` of the beat plays exactly as drawn, everything
 * from `hold[1]` (the exit) plays later, over at least `exit` ms, and the
 * still part between them lasts as long as it takes to fill the rest. The
 * last `rest` ms before the exit are left empty: what happens in the hold is
 * over by then. Runs once, as the performance mounts.
 */
export function stretchHold(
  animations: readonly Animation[],
  beat: number,
  total: number,
  hold: readonly [number, number],
  { rest = 0, exit = 0 }: { rest?: number; exit?: number } = {}
): void {
  if (!(total > beat) || !(beat > 0)) return;
  const a = beat * hold[0], b = beat * hold[1], out = Math.max(beat - b, exit), leaves = total - out;
  if (leaves - rest <= a) return;
  const warp = (t: number) => (t <= a ? t : t >= b ? leaves + ((t - b) * out) / (beat - b) : a + ((t - a) * (leaves - rest - a)) / (b - a));
  for (const animation of animations) {
    const effect = animation.effect;
    if (!(effect instanceof KeyframeEffect)) continue;
    const timing = effect.getTiming();
    const start = Number(timing.delay ?? 0), length = Number(timing.duration);
    if (!(length > 0) || !Number.isFinite(start)) continue;
    const from = warp(start), to = warp(start + length);
    const frames = effect.getKeyframes().map((frame) => {
      const { computedOffset, offset, ...look } = frame;
      return { ...look, offset: Math.min(1, Math.max(0, (warp(start + computedOffset * length) - from) / (to - from))) };
    });
    effect.setKeyframes(frames);
    effect.updateTiming({ delay: from, duration: to - from });
  }
}
