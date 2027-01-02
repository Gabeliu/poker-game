import { describe, expect, it } from "vitest";
import { placeStamp, placed, STAMP_SCALES, type Box } from "@/lib/stampPlacement";

const box = (left: number, top: number, right: number, bottom: number): Box => ({ left, top, right, bottom });
const hits = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

// A stamp 240×64 on the pot, with burst lines out to 330×150.
const core = box(-120, -38, 120, 26);
const full = box(-165, -81, 165, 69);
const bounds = box(-500, -300, 500, 300);

describe("placeStamp", () => {
  it("leaves a stamp alone when nothing is near the pot", () => {
    expect(placeStamp({ full, core, cards: [], seats: [], bounds })).toEqual({ dx: 0, dy: 0, scale: 1, tier: "full" });
  });

  it("nudges a stamp up off the board rather than shrinking it", () => {
    const board = box(-200, 40, 200, 140);
    const fit = placeStamp({ full, core, cards: [board], seats: [], bounds });
    expect(fit.scale).toBe(1);
    expect(fit.dy).toBeLessThan(0);
    expect(hits(placed(fit.tier === "full" ? full : core, fit.dy, fit.scale), board)).toBe(false);
  });

  it("drops the burst lines before covering a player or shrinking", () => {
    // A player just above the pot, the board just below: room for the lettering only.
    const seat = box(-90, -150, 90, -44);
    const board = box(-200, 34, 200, 140);
    const fit = placeStamp({ full, core, cards: [board], seats: [seat], bounds });
    expect(fit).toMatchObject({ tier: "tight", scale: 1 });
  });

  it("covers a player's panel for a moment before it covers a card", () => {
    const seat = box(-90, -150, 90, -10);
    const board = box(-200, 30, 200, 140);
    const fit = placeStamp({ full, core, cards: [board], seats: [seat], bounds });
    expect(fit.tier).not.toBe("under");
    expect(hits(placed(fit.tier === "full" ? full : core, fit.dy, fit.scale), board)).toBe(false);
  });

  it("goes under the cards when nothing fits clear of them", () => {
    const wall = box(-400, -200, 400, 200);
    expect(placeStamp({ full, core, cards: [wall], seats: [], bounds }))
      .toEqual({ dx: 0, dy: 0, scale: STAMP_SCALES[STAMP_SCALES.length - 1], tier: "under" });
  });

  it("keeps a pot stamp on the pot: it never moves sideways", () => {
    const board = box(-200, 40, 200, 140);
    expect(placeStamp({ full, core, cards: [board], seats: [], bounds }).dx).toBe(0);
  });

  it("lets a seat's lettering step aside from cards beside it", () => {
    // Your own cards just to the right of an opponent's callout, on a phone.
    const callout = box(-50, -20, 50, 20);
    const yours = box(30, -60, 140, 60);
    const fit = placeStamp({ full: callout, core: callout, cards: [yours], seats: [], bounds, axes: "xy" });
    expect(fit.tier).not.toBe("under");
    expect(fit.dx).toBeLessThan(0);
    expect(hits(placed(callout, fit.dy, fit.scale, fit.dx), yours)).toBe(false);
  });

  it("lets a payout go round the pot, where the winning hand's name is about to land", () => {
    // The seat above the pot, its cards turned over on top: only the sides are free.
    const takes = box(-55, -16, 55, 16);
    const shown = box(-40, -90, 40, -30), pot = box(-80, -10, 80, 60);
    const space = { full: takes, core: takes, cards: [shown], seats: [pot], bounds, axes: "xy" as const };
    expect(hits(placed(takes, placeStamp(space).dy, placeStamp(space).scale, placeStamp(space).dx), pot)).toBe(true);
    const fit = placeStamp({ ...space, owned: true });
    expect(fit.tier).toBe("full");
    expect(hits(placed(takes, fit.dy, fit.scale, fit.dx), pot)).toBe(false);
    expect(hits(placed(takes, fit.dy, fit.scale, fit.dx), shown)).toBe(false);
  });

  it("shrinks a payout to keep it at the winner's seat, never on or past a neighbour's", () => {
    // A phone's left seat: the board beside it, the next seat just below.
    const takes = box(-53, 24, 50, 77);
    const space = {
      full: takes, core: takes, axes: "xy" as const, owned: true,
      cards: [box(38, -18, 254, 54), box(-16, -59, 46, -13)],
      seats: [box(2, 75, 84, 126)], bounds: box(-46, -188, 308, 189),
    };
    const fit = placeStamp(space);
    expect(fit.scale).toBeLessThan(1);
    expect(placed(takes, fit.dy, fit.scale, fit.dx).bottom).toBeLessThanOrEqual(75);
  });

  it("stays inside the table", () => {
    const tight = box(-200, -40, 200, 300);
    const fit = placeStamp({ full, core, cards: [], seats: [], bounds: tight });
    const at = placed(fit.tier === "full" ? full : core, fit.dy, fit.scale);
    expect(at.top).toBeGreaterThanOrEqual(-40);
    expect(at.left).toBeGreaterThanOrEqual(-200);
  });

  it("never puts a stamp on a card, wherever the cards are", () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 300; i++) {
      const cards = Array.from({ length: 1 + Math.floor(rand() * 4) }, () => {
        const x = -400 + rand() * 700, y = -250 + rand() * 450;
        return box(x, y, x + 40 + rand() * 300, y + 30 + rand() * 90);
      });
      for (const axes of ["y", "xy"] as const) {
        const fit = placeStamp({ full, core, cards, seats: [], bounds, axes });
        if (fit.tier === "under") continue;
        const at = placed(fit.tier === "full" ? full : core, fit.dy, fit.scale, fit.dx);
        for (const card of cards) expect(hits(at, card)).toBe(false);
      }
    }
  });
});
