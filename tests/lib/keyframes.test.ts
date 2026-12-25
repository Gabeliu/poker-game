import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Every stylesheet in the app shares one list of animation names, and the
 * last definition of a name silently replaces the others: that's how a win
 * once took over the all-in's chessboard. */
function stylesheets(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? stylesheets(join(dir, e.name)) : e.name.endsWith(".css") ? [join(dir, e.name)] : []);
}

const sheets = stylesheets("src").map((file) => ({ file, css: readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "") }));

describe("animation names", () => {
  it("are each defined once", () => {
    const seen = new Map<string, string[]>();
    for (const { file, css } of sheets) {
      for (const [, name] of css.matchAll(/@keyframes\s+([\w-]+)/g)) seen.set(name, [...(seen.get(name) ?? []), file]);
    }
    expect(seen.size).toBeGreaterThan(100);
    expect([...seen].filter(([, files]) => files.length > 1)).toEqual([]);
  });

  it("all exist: a character's arrival never points at an animation that isn't there", () => {
    const defined = new Set(sheets.flatMap(({ css }) => [...css.matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1])));
    const used = sheets.flatMap(({ css }) => [...css.matchAll(/animation-name:\s*([\w-]+)/g)].map((m) => m[1]));
    expect(used.filter((name) => name !== "none" && !defined.has(name))).toEqual([]);
  });

  it("that only time a table effect never touch how it looks", () => {
    // Safari's engine draws an effect that is a hair see-through (.999) in a
    // layer of its own, cut to the effect's box, which has no size: half of
    // "ALL IN!" went missing.
    const css = sheets.map((s) => s.css).join("\n");
    expect(css.match(/@keyframes cue-life\s*\{(.*)\}/)?.[1].replace(/\s/g, "")).toBe("to{opacity:1;}");
  });
});
