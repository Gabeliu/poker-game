import { readFileSync } from "node:fs";
import { brotliDecompressSync } from "node:zlib";
import { describe, expect, it } from "vitest";

/**
 * The heavy Chinese lettering is a font cut down to the characters the game
 * uses. A word added later with a character it lacks would show in a
 * different, thinner face, so this fails until the font is cut again:
 *
 *   python scripts/build-fonts.py <folder with the originals>
 */

// The same list as in scripts/build-fonts.py.
const WORDS = ["src/lib/i18n/zh.tsx", "src/lib/i18n/academy.ts", "src/lib/i18n/messages.ts", "src/lib/banter.ts"];

/** The characters a .woff2 can draw, read from its own character map. */
function charactersIn(path: string): Set<number> {
  const file = readFileSync(path);
  expect(file.toString("latin1", 0, 4)).toBe("wOF2");
  const tables = file.readUInt16BE(12);
  let at = 48;
  const number = () => {
    let value = 0;
    for (;;) {
      const byte = file[at++];
      value = value * 128 + (byte & 0x7f);
      if (!(byte & 0x80)) return value;
    }
  };
  let offset = 0;
  let cmap: [start: number, length: number] | null = null;
  for (let i = 0; i < tables; i++) {
    const flags = file[at++];
    const known = flags & 0x3f;
    if (known === 63) at += 4;
    const original = number();
    // 10 and 11 are glyf and loca, stored rearranged unless marked version 3.
    const rearranged = known === 10 || known === 11 ? flags >> 6 !== 3 : flags >> 6 !== 0;
    const length = rearranged ? number() : original;
    if (known === 0) cmap = [offset, length];
    offset += length;
  }
  const font = brotliDecompressSync(file.subarray(at, at + file.readUInt32BE(20)));
  const map = font.subarray(cmap![0], cmap![0] + cmap![1]);

  const found = new Set<number>();
  for (let i = 0; i < map.readUInt16BE(2); i++) {
    const sub = map.readUInt32BE(4 + i * 8 + 4);
    const format = map.readUInt16BE(sub);
    if (format === 12) {
      for (let g = 0; g < map.readUInt32BE(sub + 12); g++) {
        const group = sub + 16 + g * 12;
        for (let c = map.readUInt32BE(group); c <= map.readUInt32BE(group + 4); c++) found.add(c);
      }
    } else if (format === 4) {
      const doubled = map.readUInt16BE(sub + 6);
      for (let g = 0; g < doubled; g += 2) {
        const end = map.readUInt16BE(sub + 14 + g);
        const start = map.readUInt16BE(sub + 16 + doubled + g);
        for (let c = start; c <= end && c < 0xffff; c++) found.add(c);
      }
    }
  }
  return found;
}

describe("the display lettering", () => {
  it("has every Chinese character the game says", () => {
    const drawn = charactersIn("src/fonts/noto-sans-sc-black.woff2");
    const said = new Set(WORDS.flatMap((path) => readFileSync(path, "utf8").match(/[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/g) ?? []));
    expect(said.size).toBeGreaterThan(900);
    expect([...said].filter((c) => !drawn.has(c.codePointAt(0)!)).join("")).toBe("");
  });

  it("has the letters, figures and marks that stand on the table", () => {
    for (const face of ["archivo-black", "archivo-black-italic"]) {
      const drawn = charactersIn(`src/fonts/${face}.woff2`);
      expect([..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789,.!?+−-/&’“”·×"].filter((c) => !drawn.has(c.codePointAt(0)!)).join("")).toBe("");
    }
  });
});
