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
