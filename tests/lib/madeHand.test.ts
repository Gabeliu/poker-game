import { describe, expect, it } from "vitest";
import { describeMadeHand, handRank } from "@/lib/madeHand";
import type { Card } from "@/lib/types";

const c = (s: string): Card => {
  const suit = ({ s: "spades", h: "hearts", d: "diamonds", c: "clubs" } as const)[s.slice(-1) as "s" | "h" | "d" | "c"];
  return { rank: s.slice(0, -1) as Card["rank"], suit };
};
const cards = (s: string) => s.split(" ").map(c);

describe("describeMadeHand", () => {
  it("names starting hands the way regulars write them", () => {
    expect(describeMadeHand(cards("Ks Kd"), [])).toBe("Pocket Kings");
    expect(describeMadeHand(cards("6s 6d"), [])).toBe("Pocket Sixes");
    expect(describeMadeHand(cards("Kh Ah"), [])).toBe("AKs");
    expect(describeMadeHand(cards("9c 10d"), [])).toBe("T9o");
    expect(describeMadeHand([], [])).toBeNull();
  });

  it("tells a set from trips", () => {
    expect(describeMadeHand(cards("9s 9d"), cards("9h 4c 2d"))).toBe("Set of Nines");
    expect(describeMadeHand(cards("9s Ad"), cards("9h 9c 2d"))).toBe("Trip Nines");
  });

  it("names made hands from the best five", () => {
    expect(describeMadeHand(cards("Ks 7d"), cards("Kh 7c 2d"))).toBe("Two Pair, Kings & Sevens");
    expect(describeMadeHand(cards("As 2d"), cards("Kh 7c 4d"))).toBe("Ace High");
    expect(describeMadeHand(cards("As 2d"), cards("Ah 7c 4d 9s"))).toBe("Pair of Aces");
    expect(describeMadeHand(cards("5s 6d"), cards("7h 8c 9d"))).toBe("Nine-High Straight");
    expect(describeMadeHand(cards("As 2s"), cards("3s 4s 5s"))).toBe("Five-High Straight Flush");
    expect(describeMadeHand(cards("As Ks"), cards("Qs Js 10s"))).toBe("Royal Flush");
    expect(describeMadeHand(cards("Ah 3h"), cards("9h 7h 2h Kd"))).toBe("Ace-High Flush");
    expect(describeMadeHand(cards("Kh Kd"), cards("Ks 7c 7d"))).toBe("Kings Full of Sevens");
    expect(describeMadeHand(cards("7h 7d"), cards("7s 7c Ad"))).toBe("Quad Sevens");
  });

  it("has a short form for the label under the stack", () => {
    const short = { short: true };
    expect(describeMadeHand(cards("Qs 7d"), cards("Qh 7c 2d"), short)).toBe("Two Pair, Q & 7");
    expect(describeMadeHand(cards("Qh Qd"), cards("Qs 7c 7d"), short)).toBe("Queens Full");
    expect(describeMadeHand(cards("Kh 3h"), cards("9h 7h 2h Qd"), short)).toBe("K-High Flush");
    expect(describeMadeHand(cards("10h 3h"), cards("9h 7h 2h Kd"), short)).toBe("10-High Flush");
    expect(describeMadeHand(cards("6s 10d"), cards("7h 8c 9d"), short)).toBe("10-High Straight");
    expect(describeMadeHand(cards("As 2s"), cards("3s 4s 5s"), short)).toBe("Straight Flush");
    expect(describeMadeHand(cards("9s 9d"), cards("9h 4c 2d"), short)).toBe("Set of Nines");
    for (const hole of ["Qs Qd", "As Kd", "2c 7d"]) {
      for (const board of ["Qh 7c 2d", "Js 10s 9s 8s", "Ah Kh 2h 3h 4d"]) {
        expect(describeMadeHand(cards(hole), cards(board), short)!.length).toBeLessThanOrEqual(17);
      }
    }
  });
});

describe("handRank", () => {
  it("says which kind of hand it is, for the guide to mark", () => {
    expect(handRank([], [])).toBeNull();
    expect(handRank(cards("Ks Kd"), [])).toBe("pair");
    expect(handRank(cards("Ks Ad"), [])).toBe("high");
    const board = "9h 4c 2d 9c Jh";
    expect(handRank(cards("Ks 3d"), cards(board))).toBe("pair");
    expect(handRank(cards("Ks 4d"), cards(board))).toBe("twoPair");
    expect(handRank(cards("9s 3d"), cards(board))).toBe("trips");
    expect(handRank(cards("9s 4d"), cards(board))).toBe("fullHouse");
    expect(handRank(cards("9s 9d"), cards(board))).toBe("quads");
    expect(handRank(cards("As 2d"), cards("3h 4c 5d"))).toBe("straight");
    expect(handRank(cards("As 2s"), cards("Ks 4s 9s"))).toBe("flush");
    expect(handRank(cards("As 2s"), cards("3s 4s 5s"))).toBe("straightFlush");
    expect(handRank(cards("As Ks"), cards("Qs Js 10s"))).toBe("royal");
  });
});
