import { describe, expect, it } from "vitest";
import { formatOdds } from "@/lib/odds";

describe("formatOdds", () => {
  it("rounds a share to a whole percentage", () => {
    expect(formatOdds(0.5)).toBe("50%");
    expect(formatOdds(0.814)).toBe("81%");
    expect(formatOdds(0.3409)).toBe("34%");
  });

  it("shows the sure things as they are", () => {
    expect(formatOdds(1)).toBe("100%");
    expect(formatOdds(0)).toBe("0%");
  });

  it("never rounds a live hand to dead, or a beatable one to a lock", () => {
    expect(formatOdds(0.003)).toBe("<1%");
    expect(formatOdds(0.997)).toBe("99%");
  });
});
