/**
 * Where a speech bubble goes: above or below the picture of whoever's
 * talking, slid sideways, or narrower and taller — whichever covers least of
 * what people are reading. On a phone the seats sit close round the board, so
 * a bubble that simply hung over the picture would land on the pot.
 *
 * Cards face up, the viewer's own seat, the pot, and names, stacks and bets
 * cost far more than card backs, the deck or a slot with no card in it yet,
 * which hold nothing to read. All boxes share one origin (the table stage).
 */

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Blocker extends Box {
  /** What it costs to cover all of it. */
  cost: number;
}

/** What covering each thing costs (see above). Nothing under FREE_COVER is
 * worth moving a bubble for once it's up. */
export const COVER_COST = { card: 100, self: 100, pot: 80, bet: 60, name: 50, control: 50, bubble: 45, back: 5, deck: 5, slot: 2 } as const;

/** One of the shapes the bubble can take: as wide as its text wants, or
 * narrower and taller. */
export interface BubbleSize {
  width: number;
  height: number;
}

export interface BubbleSpot {
  x: number;
  y: number;
  /** Which of the sizes. */
  size: number;
  below: boolean;
  /** What it covers there (0: nothing). */
  covers: number;
}

/** Between the picture and the bubble: the tail. */
export const TAIL = 10;
/** Closest the tail comes to the bubble's corner. */
const CORNER = 14;
/** Kept between the bubble and the edge of the stage. */
const EDGE = 4;
const STEPS = 6;

const BELOW_COST = 3;
const SLIDE_COST = 4;
const NARROW_COST = 2;

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(lo, hi), Math.max(lo, v));

function covered(x: number, y: number, size: BubbleSize, blockers: readonly Blocker[]): number {
  let cost = 0;
  for (const b of blockers) {
    const w = Math.min(x + size.width, b.right) - Math.max(x, b.left);
    const h = Math.min(y + size.height, b.bottom) - Math.max(y, b.top);
    if (w <= 1 || h <= 1) continue;
    const share = (w * h) / ((b.right - b.left) * (b.bottom - b.top));
    // Touching something at all is most of the harm.
    cost += b.cost * (0.4 + 0.6 * Math.min(1, share));
  }
  return cost;
}

/** The best spot for a bubble from the picture at `from`. */
export function placeBubble(
  from: Box,
  sizes: readonly BubbleSize[],
  stage: { width: number; height: number },
  blockers: readonly Blocker[],
): BubbleSpot {
  const at = (from.left + from.right) / 2;
  let best: BubbleSpot | null = null;
  let bestCost = Infinity;
  sizes.forEach((size, i) => {
    const min = EDGE;
    const max = stage.width - size.width - EDGE;
    const centred = clamp(at - size.width / 2, min, max);
    // The tail has to come out of the bubble's own edge.
    const lo = clamp(at - size.width + CORNER, min, max);
    const hi = clamp(at - CORNER, min, max);
    const xs = [centred];
    for (let s = 0; s <= STEPS; s++) xs.push(lo + ((hi - lo) * s) / STEPS);
    for (const below of [false, true]) {
      const y = below ? from.bottom + TAIL : from.top - TAIL - size.height;
      // Off the stage, it can't be read: only if nothing else is left.
      const off = y < 2 || y + size.height > stage.height - 2 ? 500 : 0;
      for (const x of xs) {
        const covers = covered(x, y, size, blockers);
        const cost = covers + off + (below ? BELOW_COST : 0) + (i > 0 ? NARROW_COST : 0) + (Math.abs(x - centred) / size.width) * SLIDE_COST;
        if (cost < bestCost) {
          bestCost = cost;
          best = { x, y, size: i, below, covers };
        }
      }
    }
  });
  return best!;
}

/** Whether a bubble already up should move: only if where it is has started
 * to cover something that matters, and the new spot is clearly better. */
export function worthMoving(now: number, next: number): boolean {
  return now > COVER_COST.back * 2 && next < now * 0.6;
}

/** What a bubble left where it is, by its picture, covers now. */
export function coveredAt(x: number, y: number, size: BubbleSize, blockers: readonly Blocker[]): number {
  return covered(x, y, size, blockers);
}
