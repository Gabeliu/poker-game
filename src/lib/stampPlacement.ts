/**
 * Where table lettering can go without covering a card: a stamp that lands
 * on the pot (a hand's name, the heads-up all-in, run it once / twice), or a
 * callout or payout at a seat.
 *
 * The pot sits just above the board, and above the pot there is often a
 * player; on a phone, seats crowd the viewer's own cards. So the room varies
 * a lot with the table. Rather than one fixed spot, this looks at every size
 * and every small nudge and takes the least compromised one: full size, with
 * its burst lines, where it was meant to be, touching nobody's panel. Cards
 * are never negotiable — if no placement clears them, the lettering is drawn
 * under the cards instead.
 *
 * Every box is relative to the lettering's anchor, in the table's own
 * pixels; it scales about that anchor, then moves by (`dx`, `dy`). Pot
 * stamps only move up or down, staying on the pot; seat lettering may move
 * any way.
 */

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type StampTier =
  /** Everything, burst lines included. */
  | "full"
  /** The lettering alone: the burst lines are dropped. */
  | "tight"
  /** Nothing fits clear of the cards: drawn beneath them. */
  | "under";

export interface StampPlacement {
  dx: number;
  dy: number;
  scale: number;
  tier: StampTier;
}

export interface StampSpace {
  /** The whole stamp, burst lines included. */
  full: Box;
  /** Just the lettering (slab, tag, badge). */
  core: Box;
  /** Every card on the table, padded. Never covered. */
  cards: Box[];
  /** Seat panels: covered only when there's no better choice. */
  seats: Box[];
  /** The area a stamp must stay inside. */
  bounds: Box;
  /** Which ways it may move: up and down only (the default), or any way. */
  axes?: "y" | "xy";
  /** Lettering that says something about one player ("Takes 600"): at another
   * seat it would say it of them. It would sooner shrink than go there or
   * stray from its own, and may go further to find room. */
  owned?: boolean;
}

/** Sizes tried, largest first. Past the smallest the lettering stops reading. */
export const STAMP_SCALES = [1, 0.92, 0.84, 0.76, 0.68, 0.6] as const;
/** How far, as a share of the lettering's own height, a stamp may leave the pot. */
const MAX_SHIFT = 0.9, OWNED_MAX_SHIFT = 3;
const STEP = 2;

// What each compromise costs. Shrinking is the worst, then covering a
// player's name for a moment, then losing the burst lines; a nudge off the
// pot is cheap.
const SHRINK_COST = 10;
const SEAT_COST = 2.5, OWNED_SEAT_COST = 8;
const TIGHT_COST = 1.5;
const SHIFT_COST_PER_PX = 1 / 60, OWNED_SHIFT_COST_PER_PX = 1 / 30;

function hits(a: Box, b: Box): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function inside(a: Box, bounds: Box): boolean {
  return a.left >= bounds.left && a.right <= bounds.right && a.top >= bounds.top && a.bottom <= bounds.bottom;
}

export function placed(box: Box, dy: number, scale: number, dx = 0): Box {
  return { left: box.left * scale + dx, right: box.right * scale + dx, top: box.top * scale + dy, bottom: box.bottom * scale + dy };
}

/** Every nudge within `reach`: a line up and down, or a grid. */
function nudges(reach: number, axes: "y" | "xy"): [number, number][] {
  const out: [number, number][] = [];
  const step = axes === "y" ? STEP : STEP * 2;
  // Whole steps either side of zero, so staying put is always a candidate.
  const n = Math.floor(reach / step);
  for (let j = -n; j <= n; j++) {
    if (axes === "y") { out.push([0, j * step]); continue; }
    for (let i = -n; i <= n; i++) if (Math.hypot(i, j) * step <= reach) out.push([i * step, j * step]);
  }
  return out;
}

export function placeStamp({ full, core, cards, seats, bounds, axes = "y", owned }: StampSpace): StampPlacement {
  const reach = Math.max(0, (core.bottom - core.top) * (owned ? OWNED_MAX_SHIFT : MAX_SHIFT));
  const seatCost = owned ? OWNED_SEAT_COST : SEAT_COST;
  const shiftCost = owned ? OWNED_SHIFT_COST_PER_PX : SHIFT_COST_PER_PX;
  const moves = nudges(reach, axes);
  let best: (StampPlacement & { cost: number }) | null = null;
  for (const [tier, box] of [["full", full], ["tight", core]] as const) {
    for (const scale of STAMP_SCALES) {
      for (const [dx, dy] of moves) {
        const base = (1 - scale) * SHRINK_COST + (tier === "tight" ? TIGHT_COST : 0) + Math.hypot(dx, dy) * shiftCost;
        if (best && base >= best.cost) continue;
        const at = placed(box, dy, scale, dx);
        if (!inside(at, bounds) || cards.some((c) => hits(at, c))) continue;
        const cost = base + (seats.some((s) => hits(at, s)) ? seatCost : 0);
        if (!best || cost < best.cost) best = { dx, dy, scale, tier, cost };
      }
    }
  }
  if (!best) return { dx: 0, dy: 0, scale: STAMP_SCALES[STAMP_SCALES.length - 1], tier: "under" };
  return { dx: best.dx, dy: best.dy, scale: best.scale, tier: best.tier };
}
