import type { AbilityVariant } from "./abilityDirector";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SpotSize {
  variant: AbilityVariant;
  w: number;
  h: number;
}

export interface SpotRequest {
  /** The area a performance may use (the table stage), in px. */
  stage: { w: number; h: number };
  /** Everything that must stay readable: seats, cards, bets, the board and
   * pot, timers, buttons — in stage px. Nothing is ever drawn over these. */
  obstacles: Rect[];
  /** The acting player's seat, to keep the performance beside them. */
  actor: Rect | null;
  /** The felt itself. Free felt is usable, but empty rail and background
   * around the table is preferred, so the playing surface stays calm. */
  felt?: Rect | null;
  /** Things better left uncovered but not worth losing the show over: an
   * empty seat's "+", the deck. A spot over one is only taken when every
   * clear spot is a smaller size. */
  soft?: Rect[];
  /** Sizes to try, largest first. The smallest that fits anywhere wins only
   * when nothing bigger fits near enough. */
  sizes: SpotSize[];
  /** Clear space kept around each obstacle. */
  margin?: number;
}

export interface Spot {
  rect: Rect;
  variant: AbilityVariant;
  /** Which way the actor lies from the spot, for the panel's pointer and
   * which way the character faces. */
  toward: "left" | "right" | "up" | "down";
}

const CELL = 8;

/**
 * Finds where a performance can play without covering anything that
 * matters. The stage is cut into an 8px grid with every obstacle (plus a
 * margin) blocked out; a summed-area table then answers "is this rectangle
 * completely free?" in constant time, so every position of every size can
 * be tried. Among the free ones, the closest to the acting seat wins, with
 * bigger sizes and off-felt spots preferred.
 *
 * Returns null when nothing fits at all — the performance is then skipped,
 * which is always safe (the ordinary action callout still shows).
 */
export function findAbilitySpot(req: SpotRequest): Spot | null {
  const cols = Math.floor(req.stage.w / CELL);
  const rows = Math.floor(req.stage.h / CELL);
  if (cols < 4 || rows < 4) return null;
  const margin = req.margin ?? 6;

  // Blocked cells.
  const grid = new Uint8Array(cols * rows);
  for (const o of req.obstacles) {
    const x0 = Math.max(0, Math.floor((o.x - margin) / CELL));
    const y0 = Math.max(0, Math.floor((o.y - margin) / CELL));
    const x1 = Math.min(cols - 1, Math.floor((o.x + o.w + margin) / CELL));
    const y1 = Math.min(rows - 1, Math.floor((o.y + o.h + margin) / CELL));
    for (let y = y0; y <= y1; y++) grid.fill(1, y * cols + x0, y * cols + x1 + 1);
  }
  // Summed-area table, one row/column of padding.
  const W = cols + 1;
  const sat = new Int32Array(W * (rows + 1));
  for (let y = 1; y <= rows; y++) {
    let rowSum = 0;
    for (let x = 1; x <= cols; x++) {
      rowSum += grid[(y - 1) * cols + (x - 1)];
      sat[y * W + x] = sat[(y - 1) * W + x] + rowSum;
    }
  }
  const blockedIn = (cx: number, cy: number, cw: number, ch: number) =>
    sat[(cy + ch) * W + cx + cw] - sat[cy * W + cx + cw] - sat[(cy + ch) * W + cx] + sat[cy * W + cx];

  const diag = Math.hypot(req.stage.w, req.stage.h);
  const ax = req.actor ? req.actor.x + req.actor.w / 2 : req.stage.w / 2;
  const ay = req.actor ? req.actor.y + req.actor.h / 2 : req.stage.h / 2;
  const felt = req.felt ?? null;

  let best: { score: number; spot: Spot } | null = null;
  req.sizes.forEach((size, sizeIndex) => {
    const cw = Math.ceil(size.w / CELL);
    const ch = Math.ceil(size.h / CELL);
    if (cw > cols || ch > rows) return;
    for (let cy = 0; cy + ch <= rows; cy++) {
      for (let cx = 0; cx + cw <= cols; cx++) {
        if (blockedIn(cx, cy, cw, ch)) continue;
        const rect = { x: cx * CELL, y: cy * CELL, w: size.w, h: size.h };
        const mx = rect.x + rect.w / 2;
        const my = rect.y + rect.h / 2;
        let score = Math.hypot(mx - ax, my - ay) / diag;
        score += sizeIndex * 0.16;
        if (felt) score += (overlapArea(rect, felt) / (rect.w * rect.h)) * 0.22;
        // More than any distance: over an empty seat only when no clear
        // spot of a similar size exists anywhere.
        if (req.soft?.some((s) => overlapArea(rect, s) > 0)) score += 1;
        if (!best || score < best.score) {
          const dx = ax - mx;
          const dy = ay - my;
          const toward = Math.abs(dx) * rect.h >= Math.abs(dy) * rect.w
            ? (dx < 0 ? "left" : "right")
            : (dy < 0 ? "up" : "down");
          best = { score, spot: { rect, variant: size.variant, toward } };
        }
      }
    }
  });
  return best ? (best as { spot: Spot }).spot : null;
}

function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** How the table is laid out, which decides where the banner fits: a phone
 * held upright, a phone on its side, or anything bigger. */
export type TableLayout = "upright" | "sideways" | "wide";
export const LAYOUT_QUERIES = {
  sideways: "(orientation: landscape) and (max-height: 520px)",
  upright: "(max-width: 767px) and (orientation: portrait), (max-width: 767px) and (min-height: 521px)",
} as const;

export interface BannerRequest {
  layout: TableLayout;
  /** Top of the room's name plate, the one thing the banner covers. */
  plateTop: number;
  /** Top of what's on screen: a short phone scrolls the header away. */
  visibleTop: number;
  stage: Rect;
  table: Rect;
  /** The table's own scale (--table-scale). */
  scale: number;
  /** Buttons it must stay beside: the header's, and the drawers'. */
  controls: Rect[];
}

/** How far a seat's turned-over cards reach above its middle, in the
 * table's own pixels (poker-room.css, table-club.css). */
const CARDS_ABOVE_SEAT = { upright: 50, sideways: 71, wide: 71 } as const;
/** Half the width of two turned-over cards. */
const CARDS_HALF = 38;
/** Where the ring puts the seat straight across, and the two beside it
 * (seatLayout), as fractions of the table's height. */
const TOP_SEAT = 0.13, SHOULDER_SEAT = 0.2384;
const BANNER = { gap: 4, side: 6, maxW: 420, maxH: 124, minH: 34, thinnest: 4.6, squarest: 2.1 } as const;

/**
 * The winner's spot, and every move's on a phone: one strip at the top of
 * the table, over the room's name plate, the same for everybody's win.
 * It isn't searched for. It's worked out from where the top seats' cards
 * would reach if those seats were taken and the cards turned over, so it
 * stays put as players come and go and never covers anyone. Null only if
 * the screen has no room for it at all.
 */
export function bannerRect(req: BannerRequest): Rect | null {
  const { layout, table, scale, stage } = req;
  const cx = table.x + table.w / 2;
  const top = Math.max(req.plateTop - 4, req.visibleTop + 2);
  const cardsTop = (seat: number) => table.y + table.h * seat - CARDS_ABOVE_SEAT[layout] * scale;

  const fit = (left: number, right: number, bottom: number, middle: number | null): Rect | null => {
    const room = Math.min(BANNER.maxH, bottom - BANNER.gap - top);
    if (room < BANNER.minH) return null;
    for (const c of req.controls) {
      if (c.y >= top + room || c.y + c.h <= top) continue;
      if (c.x + c.w / 2 < (left + right) / 2) left = Math.max(left, c.x + c.w + BANNER.side);
      else right = Math.min(right, c.x - BANNER.side);
    }
    const free = middle === null ? right - left : 2 * Math.min(middle - left, right - middle);
    const w = Math.min(BANNER.maxW, free, room * BANNER.thinnest);
    if (w < 120) return null;
    const h = Math.min(room, w / BANNER.squarest);
    return { x: Math.round(middle === null ? right - w : middle - w / 2), y: Math.round(top), w: Math.floor(w), h: Math.floor(h) };
  };

  const edge = [stage.x + BANNER.side, stage.x + stage.w - BANNER.side] as const;
  const centre = fit(edge[0], edge[1], cardsTop(TOP_SEAT), cx);
  if (layout !== "sideways") return centre;
  // On its side there's little above the seat straight across, but more to
  // the left of it. Whichever is bigger; a phone's table doesn't move while
  // it's on its side, so it's always the same one.
  const beside = fit(edge[0], cx - CARDS_HALF * scale - BANNER.side, cardsTop(SHOULDER_SEAT), null);
  const area = (r: Rect | null) => (r ? r.w * r.h : 0);
  return area(beside) > area(centre) ? beside : centre;
}

/** Monospaced text's width in ems (letter-spacing included): a Chinese
 * character is as wide as it is tall. */
const monoEms = (text: string) => [...text].reduce((n, ch) => n + (ch.codePointAt(0)! > 0x2e7f ? 1.05 : 0.65), 0);

/** The size of the line under a move's name, "BARTHOLOMEW TAKES 400", so
 * that all of it shows: on one line if that's readable, otherwise two. */
export function captionFit(rect: { w: number; h: number }, wide: boolean, name: string, action: string): { size: number; lines: 1 | 2 } {
  const room = rect.w * (wide ? 0.62 : 0.56) - rect.h * 0.032 - 2;
  const preferred = Math.max(8, Math.min(13, rect.h * 0.09));
  const one = room / (monoEms(name) + monoEms(action) + 0.65);
  if (one >= 8) return { size: +Math.min(preferred, one).toFixed(2), lines: 1 };
  const two = room / Math.max(monoEms(name), monoEms(action));
  return { size: +Math.max(6.5, Math.min(preferred, two)).toFixed(2), lines: 2 };
}

/** Panel sizes for a stage: the full panel scales with the stage (bigger
 * screens get a bigger performance), the compact and stamp sizes are fixed
 * so they stay legible on a phone. */
export function spotSizes(stage: { w: number; h: number }, preferred: AbilityVariant): SpotSize[] {
  const base = Math.min(stage.w, stage.h * 1.5);
  const fullW = Math.round(Math.max(250, Math.min(380, base * 0.3)));
  const full: SpotSize = { variant: "full", w: fullW, h: Math.round(fullW * 0.5) };
  // The same performance letterboxed into a 3:1 strip: a full table on a
  // laptop leaves bands above and below the seats that are wide but short.
  const wideW = Math.round(fullW * 1.12);
  const fullWide: SpotSize = { variant: "full", w: wideW, h: Math.round(wideW / 3) };
  const lite: SpotSize = { variant: "lite", w: 216, h: 104 };
  const stamp: SpotSize = { variant: "stamp", w: 150, h: 50 };
  if (preferred === "stamp") return [stamp];
  if (preferred === "lite") return [lite, ...phoneSizes(stage, "lite"), stamp];
  return [full, fullWide, ...phoneSizes(stage, "full"), lite, stamp];
}

/** A phone has no open table for a panel: held upright, a short band along
 * the top edge (under the corner buttons, above the first seats) or a
 * squarish pocket beside the board, depending on where the seats fall; on
 * its side, a long thin band above the board. At the desktop sizes every
 * move there shrank to a stamp nobody noticed, so a phone also tries the
 * performance letterboxed into a strip, and smaller Lite panels, and takes
 * the biggest that fits. */
function phoneSizes(stage: { w: number; h: number }, variant: AbilityVariant): SpotSize[] {
  const upright = stage.w < 600, sideways = stage.h < 480;
  if (!upright && !sideways) return [];
  const ratios = sideways ? [3.5, 4.3, 5.2] : [3.5, 4.3];
  const sizes: SpotSize[] = [];
  for (let w = Math.min(340, Math.round(stage.w - 60)); w >= 220; w -= 12) {
    for (const ratio of ratios) {
      const h = Math.round(w / ratio);
      if (h >= 56) sizes.push({ variant, w, h });
    }
  }
  for (let w = 208; w >= 168; w -= 20) sizes.push({ variant: "lite", w, h: Math.round(w / 2.08) });
  // Biggest first, but a Lite panel counts for less than the whole
  // performance at a similar size.
  const weight = (s: SpotSize) => s.w * s.h * (s.variant === "lite" ? 0.8 : 1);
  return sizes.sort((a, b) => weight(b) - weight(a));
}
