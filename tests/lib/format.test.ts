import { describe, expect, it } from "vitest";
import { exactIfShort, formatChips, formatSignedChips, shortChips, shortSignedChips } from "@/lib/format";

describe("chip amounts where there's little room", () => {
  it("are exact up to 999,999, then short", () => {
    expect([0, 950, 20_000, 999_999].map(shortChips)).toEqual(["0", "950", "20,000", "999,999"]);
    expect([1_000_000, 5_000_000, 1_250_000, 12_345_678, 1_200_000_000, 3e12].map(shortChips)).toEqual(["1M", "5M", "1.25M", "12.34M", "1.2B", "3T"]);
  });

  it("round down: nobody reads as having more than they do", () => {
    expect(shortChips(4_999_999)).toBe("4.99M");
    expect(shortChips(999_999_999)).toBe("999.99M");
    // Amounts a computer can't hold exactly still come out right.
    for (const [n, text] of [[1_100_000, "1.1M"], [2_290_000, "2.29M"], [4_350_000, "4.35M"], [8_200_000, "8.2M"]] as const) expect(shortChips(n)).toBe(text);
  });

  it("keep their sign, and come with the exact number when they're short", () => {
    expect([2_500_000, -2_500_000, 0, -75].map(shortSignedChips)).toEqual(["+2.5M", "−2.5M", "0", "−75"]);
    expect(formatSignedChips(-2_500_000)).toBe("−2,500,000");
    expect(exactIfShort(4_987_654)).toBe(formatChips(4_987_654));
    expect(exactIfShort(999_999)).toBeUndefined();
  });
});
