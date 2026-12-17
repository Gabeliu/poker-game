import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ABILITY_MS } from "@/lib/abilityDirector";
import { STINGERS } from "@/audio/music";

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

describe("a Regular's instrument lasts as long as their move is on screen", () => {
  const stingers = Object.entries(STINGERS);

  it("covers every Regular", () => {
    expect(stingers.length).toBe(8);
  });

  for (const [id, set] of stingers) {
    for (const kind of ["skill", "ultimate", "win"] as const) {
      it(`${id}'s ${kind} runs the full ${ABILITY_MS[kind].full}ms, and no longer`, () => {
        const seconds = mp3Seconds(path.join("public", set![kind]));
        // Never ends before the move does; any extra is the encoder's tail.
        expect(seconds).toBeGreaterThanOrEqual(ABILITY_MS[kind].full / 1000);
        expect(seconds).toBeLessThan(ABILITY_MS[kind].full / 1000 + 0.25);
      });
    }
  }
});
