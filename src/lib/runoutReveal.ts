/**
 * How a runout's cards go down on the table (CommunityCards / PlayingCard),
 * and so when its sounds land (useGameAudio). The server's pauses between
 * streets (handEngine.ts) leave room for all of it.
 */

/** A dealt card lands face down and turns over this long after... */
export const DEAL_FLIP_WAIT_MS = 177;
/** ...taking this long (card-flip's default --flip-time). */
export const FLIP_MS = 390;
/** A runout's flop goes down one card at a time: the gap between them. */
export const RUNOUT_FLOP_STAGGER_MS = 420;
/** Its turn card turns over a little slower than a normal deal. */
export const RUNOUT_TURN_FLIP_MS = 640;
/** The last card of a run is peeled: it lands face down and waits... */
export const PEEL_WAIT_MS = 680;
/** ...then turns over slowly, catching once on the way (card-peel). */
export const PEEL_FLIP_MS = 1100;
/** When the peeled card's face shows, after it's dealt: the flip passes
 * edge-on at 74% of card-peel. */
export const PEEL_REVEAL_MS = PEEL_WAIT_MS + Math.round(PEEL_FLIP_MS * 0.74);

/** How long after a runout's board reaches `boardLength` cards the newest
 * of them is face up and readable, so the odds can move (useShownOdds). */
export function oddsRevealLagMs(boardLength: number): number {
  if (boardLength === 3) return 2 * RUNOUT_FLOP_STAGGER_MS + DEAL_FLIP_WAIT_MS + FLIP_MS;
  if (boardLength === 4) return DEAL_FLIP_WAIT_MS + RUNOUT_TURN_FLIP_MS;
  if (boardLength === 5) return PEEL_REVEAL_MS + 60;
  return 0;
}
