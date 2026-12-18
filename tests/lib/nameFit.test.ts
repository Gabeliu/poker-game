import { describe, expect, it } from "vitest";
import { fitName, type NameSizes } from "@/lib/nameFit";

const sizes: NameSizes = { max: 10.5, one: 8, two: 8 };
/** Every letter .7em, every Chinese character 1em. */
const ems = (text: string) => [...text].reduce((n, c) => n + (c > "\u2e7f" ? 1 : 0.7), 0);
const fit = (name: string, suffix = "", width = 64) => fitName(name, suffix, width, ems, sizes);
const lines = (name: string, suffix = "", width = 64) => {
  const { breakAt } = fit(name, suffix, width);
  return breakAt === null ? [name + suffix] : [name.slice(0, breakAt).trimEnd(), name.slice(breakAt).trimStart() + suffix];
};

describe("a name on its plate", () => {
  it("has one line at full size when it fits, and shrinks a little before it breaks", () => {
    expect(fit("Jo")).toEqual({ size: 10.5, breakAt: null });
    expect(fit("G-Money")).toEqual({ size: 10.5, breakAt: null });
    const long = fit("Alexandria");
    expect(long.breakAt).toBeNull();
    expect(long.size).toBeLessThan(10.5);
  });

  it("breaks where a reader would", () => {
    expect(lines("Maximilian Featherstone")).toEqual(["Maximilian", "Featherstone"]);
    expect(["BartholomewThe", "Bartholomew"]).toContain(lines("BartholomewTheMagnificen")[0]);
    expect(lines("Anne-Marie Smith")).toEqual(["Anne-Marie", "Smith"]);
  });

  it("puts what follows the name on the second line before it splits the name", () => {
    expect(lines("Bartholomew", " (you)", 95)).toEqual(["Bartholomew", " (you)"]);
  });

  it("always has room for all of it, whatever the name", () => {
    const names = ["Maximilian Featherstone", "WWWWWWWWWWWWWWWWWWWWWWWW", "天上掉下来的大赢家", "恭喜发财恭喜发财恭喜发财恭喜发财恭喜发财恭喜发财", "a b c d e f g h i j k l", "👩‍👩‍👧‍👦👩‍👩‍👧‍👦👩‍👩‍👧‍👦👩‍👩‍👧‍👦👩‍👩‍👧‍👦"];
    for (const name of names) for (const suffix of ["", " (you)"]) for (const width of [64, 95, 102]) {
      const { size } = fit(name, suffix, width);
      for (const line of lines(name, suffix, width)) expect(ems(line.trim()) * size, `${line} in ${width}`).toBeLessThanOrEqual(width + 0.01);
    }
  });

  it("never splits one emoji in two", () => {
    const family = "👩‍👩‍👧‍👦";
    const { breakAt } = fit(family.repeat(4));
    expect(breakAt).not.toBeNull();
    expect(breakAt! % family.length).toBe(0);
  });
});
