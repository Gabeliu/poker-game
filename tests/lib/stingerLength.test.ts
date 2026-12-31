import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ABILITY_MS } from "@/lib/abilityDirector";
import { STINGER_CLOSE_S, STINGERS } from "@/audio/music";
import { CHARACTERS } from "@/lib/characters";

/** Length of a constant- or variable-bitrate MPEG-1 Layer III file, by
 * walking its frames (each one 1152 samples). */
function mp3Seconds(file: string): number {
  const b = readFileSync(file);
  let i = 0;
  if (b.toString("latin1", 0, 3) === "ID3") {
    i = 10 + ((b[6] & 0x7f) << 21 | (b[7] & 0x7f) << 14 | (b[8] & 0x7f) << 7 | (b[9] & 0x7f));
  }
  const KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  const RATE = [44100, 48000, 32000];
  let frames = 0, rate = 44100;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff || (b[i + 1] & 0xfe) !== 0xfa) { i++; continue; }
    const kbps = KBPS[b[i + 2] >> 4], sr = RATE[(b[i + 2] >> 2) & 3], pad = (b[i + 2] >> 1) & 1;
    if (!kbps || !sr) { i++; continue; }
    rate = sr;
    frames++;
    i += Math.floor((144000 * kbps) / sr) + pad;
  }
  return (frames * 1152) / rate;
}

describe("a character's phrase lasts as long as their move, then rings out", () => {
  const stingers = Object.entries(STINGERS);

  it("covers every character", () => {
    expect(stingers.map(([id]) => id).sort()).toEqual(CHARACTERS.map((c) => c.id).sort());
  });

  it("puts the closing hit just before the move leaves", () => {
    for (const kind of ["skill", "ultimate", "win"] as const) {
      const left = ABILITY_MS[kind].full / 1000 - STINGER_CLOSE_S[kind];
      expect(left).toBeGreaterThan(0.05);
      expect(left).toBeLessThan(0.6);
    }
  });

  for (const [id, set] of stingers) {
    for (const kind of ["skill", "ultimate", "win"] as const) {
      it(`${id}'s ${kind} closes with the ${ABILITY_MS[kind].full}ms move and has time to die away`, () => {
        const seconds = mp3Seconds(path.join("public", set![kind]));
        // The last hit is left at least a second to fade by itself (cut
        // sooner, it's heard as a mistake), and no phrase drags on.
        expect(seconds - STINGER_CLOSE_S[kind]).toBeGreaterThan(1);
        expect(seconds - STINGER_CLOSE_S[kind]).toBeLessThan(2.1);
      });
    }
  }
});
