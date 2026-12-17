import { describe, expect, it } from "vitest";
import { findAbilitySpot, spotSizes, type Rect } from "@/lib/abilityPlacement";

const overlaps = (a: Rect, b: Rect, margin = 0) =>
  a.x < b.x + b.w + margin && b.x - margin < a.x + a.w && a.y < b.y + b.h + margin && b.y - margin < a.y + a.h;

/** Deterministic pseudo-random numbers, so a failing layout can be replayed. */
function rng(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
}

describe("ability placement never covers the game", () => {
  it("never overlaps an obstacle (with its margin) and stays on stage, across random tables", () => {
    const rand = rng(42);
    let placed = 0;
    for (let run = 0; run < 300; run++) {
      const stage = { w: 320 + Math.floor(rand() * 1600), h: 300 + Math.floor(rand() * 800) };
      const obstacles: Rect[] = Array.from({ length: 2 + Math.floor(rand() * 14) }, () => ({
        x: Math.floor(rand() * stage.w), y: Math.floor(rand() * stage.h),
        w: 30 + Math.floor(rand() * 220), h: 20 + Math.floor(rand() * 140),
      }));
      const actor = obstacles[0];
      const spot = findAbilitySpot({ stage, obstacles, actor, sizes: spotSizes(stage, "full"), margin: 6 });
      if (!spot) continue;
      placed++;
      const r = spot.rect;
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(stage.w);
      expect(r.y + r.h).toBeLessThanOrEqual(stage.h);
      for (const o of obstacles) expect(overlaps(r, o, 6), JSON.stringify({ run, r, o })).toBe(false);
    }
    expect(placed).toBeGreaterThan(150);
  });

  it("skips the performance when nothing fits", () => {
    const stage = { w: 400, h: 300 };
    expect(findAbilitySpot({ stage, obstacles: [{ x: 0, y: 0, w: 400, h: 300 }], actor: null, sizes: spotSizes(stage, "full") })).toBeNull();
    expect(findAbilitySpot({ stage: { w: 20, h: 20 }, obstacles: [], actor: null, sizes: spotSizes(stage, "full") })).toBeNull();
  });

  it("prefers the biggest size that fits, falling back to compact ones in tight gaps", () => {
    const stage = { w: 1200, h: 800 };
    const open = findAbilitySpot({ stage, obstacles: [], actor: { x: 0, y: 0, w: 80, h: 80 }, sizes: spotSizes(stage, "full") })!;
    expect(open.variant).toBe("full");
    // Only a 190×76 slot is left free: room for a stamp, not a Lite panel.
    const walls: Rect[] = [{ x: 0, y: 0, w: 1200, h: 370 }, { x: 0, y: 446, w: 1200, h: 354 }, { x: 0, y: 370, w: 500, h: 76 }, { x: 690, y: 370, w: 510, h: 76 }];
    const tight = findAbilitySpot({ stage, obstacles: walls, actor: null, sizes: spotSizes(stage, "full"), margin: 0 })!;
    expect(tight.variant).toBe("stamp");
  });

  it("on an upright phone, plays the whole performance in a strip rather than shrinking to a stamp", () => {
    // 390 wide: corner buttons at the top, the first seats' cards 80px down.
    const stage = { w: 390, h: 457 };
    const obstacles: Rect[] = [
      { x: 8, y: 8, w: 32, h: 32 }, { x: 350, y: 8, w: 32, h: 32 },
      { x: 91, y: 87, w: 26, h: 29 }, { x: 0, y: 110, w: 390, h: 347 },
    ];
    const spot = findAbilitySpot({ stage, obstacles, actor: null, sizes: spotSizes(stage, "full") })!;
    expect(spot.variant).toBe("full");
    expect(spot.rect.w).toBeGreaterThanOrEqual(260);
    for (const o of obstacles) expect(overlaps(spot.rect, o, 6)).toBe(false);
    // A laptop's sizes are unchanged.
    expect(spotSizes({ w: 1200, h: 800 }, "full").map((s) => s.variant)).toEqual(["full", "full", "lite", "stamp"]);
  });

  it("would rather not cover an empty seat or the deck, but will to avoid a stamp", () => {
    const stage = { w: 600, h: 300 };
    const soft: Rect[] = [{ x: 0, y: 0, w: 300, h: 300 }];
    const free = findAbilitySpot({ stage, obstacles: [], soft, actor: { x: 0, y: 140, w: 20, h: 20 }, sizes: spotSizes(stage, "full") })!;
    expect(overlaps(free.rect, soft[0])).toBe(false);
    const walls: Rect[] = [{ x: 300, y: 0, w: 300, h: 300 }];
    const over = findAbilitySpot({ stage, obstacles: walls, soft, actor: null, sizes: spotSizes(stage, "full") })!;
    expect(over.variant).toBe("full");
  });

  it("sits beside the acting seat and faces it", () => {
    const stage = { w: 1200, h: 800 };
    const actor = { x: 1080, y: 360, w: 100, h: 80 };
    const spot = findAbilitySpot({ stage, obstacles: [actor], actor, sizes: spotSizes(stage, "full") })!;
    const cx = spot.rect.x + spot.rect.w / 2, cy = spot.rect.y + spot.rect.h / 2;
    expect(Math.hypot(cx - 1130, cy - 400)).toBeLessThan(400);
    const expected = { left: cx > 1130, right: cx < 1130, up: cy > 400, down: cy < 400 };
    expect(expected[spot.toward]).toBe(true);
  });

  it("a Lite or rapid request never asks for the full panel", () => {
    expect(spotSizes({ w: 1400, h: 900 }, "lite").map((s) => s.variant)).toEqual(["lite", "stamp"]);
    expect(spotSizes({ w: 1400, h: 900 }, "stamp").map((s) => s.variant)).toEqual(["stamp"]);
    expect(spotSizes({ w: 1400, h: 900 }, "full")[0].variant).toBe("full");
  });
});
