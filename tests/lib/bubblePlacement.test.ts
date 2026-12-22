import { describe, expect, it } from "vitest";
import { COVER_COST, TAIL, coveredAt, placeBubble, worthMoving, type Blocker } from "@/lib/bubblePlacement";

const stage = { width: 390, height: 640 };
const wide = { width: 160, height: 40 };
const narrow = { width: 92, height: 70 };
const face = (x: number, y: number) => ({ left: x - 20, right: x + 20, top: y - 20, bottom: y + 20 });
const box = (left: number, top: number, right: number, bottom: number, cost: number): Blocker => ({ left, top, right, bottom, cost });

describe("where a speech bubble goes", () => {
  it("hangs over the picture, centred, when nothing's in the way", () => {
    const spot = placeBubble(face(195, 300), [wide, narrow], stage, []);
    expect(spot).toMatchObject({ x: 115, y: 280 - TAIL - 40, size: 0, below: false, covers: 0 });
  });

  it("goes under a picture at the very top", () => {
    expect(placeBubble(face(195, 30), [wide], stage, []).below).toBe(true);
  });

  it("stays on the stage at either side, tail still on the picture", () => {
    for (const x of [22, 368]) {
      const spot = placeBubble(face(x, 300), [wide, narrow], stage, []);
      const size = [wide, narrow][spot.size];
      expect(spot.x).toBeGreaterThanOrEqual(4);
      expect(spot.x + size.width).toBeLessThanOrEqual(386);
      expect(x).toBeGreaterThan(spot.x);
      expect(x).toBeLessThan(spot.x + size.width);
    }
  });

  it("slides, narrows or drops below rather than cover the pot or a card", () => {
    const pot = box(100, 220, 290, 290, COVER_COST.pot);
    const card = box(110, 330, 150, 390, COVER_COST.card);
    const spot = placeBubble(face(60, 300), [wide, narrow], stage, [pot, card]);
    expect(spot.covers).toBe(0);
  });

  it("covers a card's back before anything there is to read", () => {
    const at = face(195, 300);
    const back = box(150, 220, 240, 280, COVER_COST.back);
    const name = box(100, 320, 290, 420, COVER_COST.name);
    const spot = placeBubble(at, [wide], stage, [back, name]);
    expect(spot.below).toBe(false);
  });

  it("stays where it is unless something that matters is under it now", () => {
    const back = box(115, 230, 275, 270, COVER_COST.back);
    expect(worthMoving(coveredAt(115, 230, wide, [back]), 0)).toBe(false);
    const card = box(115, 230, 160, 270, COVER_COST.card);
    expect(worthMoving(coveredAt(115, 230, wide, [card]), 0)).toBe(true);
    expect(worthMoving(60, 55)).toBe(false);
  });
});
