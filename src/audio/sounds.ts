import type { SoundBus, SoundEventName } from "./types";
import type { HouseId } from "@/lib/characters";
import { RUNOUT_FLOP_STAGGER_MS } from "@/lib/runoutReveal";

/**
 * Every table sound is synthesized at runtime with the Web Audio API rather
 * than played from sample files — there are no licensing concerns, nothing
 * to download, and each play can be given its own small random variation
 * (pitch/timing/level) so repeated actions don't sound robotic.
 *
 * The palette stays deliberately restrained: short filtered-noise bursts for
 * card stock and felt, short resonant clicks for chips, and plain sine/
 * triangle tones (no vibrato, no square/saw "arcade" tones) for
 * notifications. Nothing here runs longer than ~600ms, bar the heads-up
 * all-in, which takes a breath before its hit.
 */

let cachedNoiseBuffer: AudioBuffer | null = null;
let cachedNoiseCtx: BaseAudioContext | null = null;

function getNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  if (cachedNoiseBuffer && cachedNoiseCtx === ctx) return cachedNoiseBuffer;
  const length = Math.floor(ctx.sampleRate * 0.6);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  cachedNoiseBuffer = buffer;
  cachedNoiseCtx = ctx;
  return buffer;
}

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function connectOut(ctx: AudioContext, node: AudioNode, dest: AudioNode, pan?: number): void {
  if (pan && typeof ctx.createStereoPanner === "function") {
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    node.connect(panner);
    panner.connect(dest);
  } else {
    node.connect(dest);
  }
}

interface NoiseOpts {
  startTime: number;
  duration: number;
  filterType?: BiquadFilterType;
  freq: number;
  q?: number;
  peak?: number;
  attack?: number;
  pan?: number;
}

function playFilteredNoise(ctx: AudioContext, dest: AudioNode, opts: NoiseOpts): void {
  const { startTime, duration, filterType = "bandpass", freq, q = 1, peak = 1, attack = 0.004, pan } = opts;
  const source = ctx.createBufferSource();
  source.buffer = getNoiseBuffer(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.value = freq;
  filter.Q.value = q;
  const gain = ctx.createGain();
  // Shut from the start: without this a source beginning a sample before its
  // first volume event lets that sample out at full volume, a faint click.
  gain.gain.value = 0;
  gain.gain.setValueAtTime(0, startTime);
  gain.gain.linearRampToValueAtTime(peak, startTime + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  source.connect(filter);
  filter.connect(gain);
  connectOut(ctx, gain, dest, pan);

  source.start(startTime);
  source.stop(startTime + duration + 0.02);
}

interface ToneOpts {
  startTime: number;
  freq: number;
  endFreq?: number;
  duration: number;
  type?: OscillatorType;
  peak?: number;
  attack?: number;
  pan?: number;
}

function playTone(ctx: AudioContext, dest: AudioNode, opts: ToneOpts): void {
  const { startTime, freq, endFreq, duration, type = "sine", peak = 0.5, attack = 0.006, pan } = opts;
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, startTime);
  if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, startTime + duration);
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.gain.setValueAtTime(0, startTime);
  gain.gain.linearRampToValueAtTime(peak, startTime + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  osc.connect(gain);
  connectOut(ctx, gain, dest, pan);

  osc.start(startTime);
  osc.stop(startTime + duration + 0.02);
}

/** A short "chip click" — a tight noise tick plus a bright resonant tone, like a ceramic chip knocking against the stack. */
function playChipClick(ctx: AudioContext, dest: AudioNode, startTime: number, pan: number | undefined, peak: number): void {
  playFilteredNoise(ctx, dest, {
    startTime,
    duration: rand(0.02, 0.035),
    filterType: "highpass",
    freq: rand(1800, 2600),
    q: 0.7,
    peak: peak * 0.6,
    attack: 0.001,
    pan,
  });
  playTone(ctx, dest, {
    startTime: startTime + 0.002,
    freq: rand(1400, 2200),
    endFreq: rand(900, 1300),
    duration: rand(0.05, 0.09),
    type: "triangle",
    peak: peak * 0.5,
    attack: 0.002,
    pan,
  });
}

function playChipCluster(ctx: AudioContext, dest: AudioNode, startTime: number, count: number, pan: number | undefined, peakBase: number): void {
  for (let i = 0; i < count; i++) {
    playChipClick(ctx, dest, startTime + i * rand(0.026, 0.048), pan, peakBase * rand(0.85, 1.1));
  }
}

/** A soft card-stock slide/flick. `sharp` gives the brighter, quicker "flip" variant. */
function playCardSlide(ctx: AudioContext, dest: AudioNode, startTime: number, pan: number | undefined, sharp: boolean): void {
  playFilteredNoise(ctx, dest, {
    startTime,
    duration: sharp ? rand(0.07, 0.1) : rand(0.09, 0.14),
    filterType: "bandpass",
    freq: sharp ? rand(2600, 3400) : rand(1600, 2200),
    q: 0.9,
    peak: sharp ? 0.5 : 0.38,
    attack: sharp ? 0.002 : 0.01,
    pan,
  });
}

function playTableTap(ctx: AudioContext, dest: AudioNode, startTime: number, pan?: number): void {
  playTone(ctx, dest, {
    startTime,
    freq: rand(150, 190),
    endFreq: rand(90, 120),
    duration: rand(0.07, 0.1),
    type: "sine",
    peak: 0.32,
    attack: 0.002,
    pan,
  });
  playFilteredNoise(ctx, dest, {
    startTime,
    duration: 0.04,
    filterType: "lowpass",
    freq: 400,
    peak: 0.12,
    attack: 0.001,
    pan,
  });
}

/** The run-it stamp coming down and landing 0.185s later: air, then a
 * table knock with a deep drop under it. */
function playRunItSlam(ctx: AudioContext, dest: AudioNode, startTime: number, freq: number, pan: number | undefined): void {
  playFilteredNoise(ctx, dest, { startTime, duration: 0.19, filterType: "bandpass", freq: 900, q: 0.9, peak: 0.12, attack: 0.16, pan });
  const hit = startTime + 0.185;
  playTableTap(ctx, dest, hit, pan);
  playTone(ctx, dest, { startTime: hit, freq, endFreq: freq * 0.45, duration: 0.55, type: "sine", peak: 0.4, attack: 0.003, pan });
  playFilteredNoise(ctx, dest, { startTime: hit, duration: 0.25, filterType: "lowpass", freq: 600, peak: 0.28, attack: 0.002, pan });
}

/** Noise through a band-pass that sweeps from one pitch to another: air
 * moving past something thrown. */
function playSweptNoise(ctx: AudioContext, dest: AudioNode, t: number, duration: number, from: number, to: number, peak: number, pan: number | undefined): void {
  const source = ctx.createBufferSource();
  source.buffer = getNoiseBuffer(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.Q.value = 1.4;
  filter.frequency.setValueAtTime(from, t);
  filter.frequency.exponentialRampToValueAtTime(to, t + duration);
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(peak, t + duration * 0.55);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  source.connect(filter);
  filter.connect(gain);
  connectOut(ctx, gain, dest, pan);
  source.start(t);
  source.stop(t + duration + 0.02);
}

function playChime(ctx: AudioContext, dest: AudioNode, startTime: number, freqs: number[], pan: number | undefined, peak: number, noteGap = 0.09): void {
  freqs.forEach((freq, i) => {
    playTone(ctx, dest, {
      startTime: startTime + i * noteGap,
      freq,
      duration: 0.22,
      type: "sine",
      peak,
      attack: 0.012,
      pan,
    });
  });
}

/** D major pentatonic (D E F# A B) upward from D4: the scale a guzheng is tuned to. */
const PENTATONIC = [293.66, 329.63, 369.99, 440, 493.88, 587.33, 659.25, 739.99, 880, 987.77, 1174.66, 1318.51, 1479.98, 1760, 1975.53, 2349.32];

/** A plucked string: bright as it's struck, its higher harmonics dying away
 * first, with the pitch settling a hair after the pluck. */
function playPluck(ctx: AudioContext, dest: AudioNode, startTime: number, freq: number, peak: number, ring: number, pan: number | undefined): void {
  for (const [n, level] of [[1, 1], [2, 0.5], [3, 0.26], [4, 0.14], [6, 0.06]]) {
    if (freq * n > 9000) break;
    playTone(ctx, dest, { startTime, freq: freq * n * 1.006, endFreq: freq * n, duration: ring / Math.sqrt(n), type: "sine", peak: peak * level, attack: 0.003, pan });
  }
  playFilteredNoise(ctx, dest, { startTime, duration: 0.012, filterType: "highpass", freq: 3200, peak: peak * 0.35, attack: 0.001, pan });
}

export type SoundRecipe = (ctx: AudioContext, dest: AudioNode, variation: number, pan: number | undefined, startTime: number) => void;

interface SoundDefinition {
  bus: SoundBus;
  variations: number;
  recipe: SoundRecipe;
}

/** How each Regular mutters (lib/banter.ts): a register, a wave, how fast
 * the syllables come and how far they wander, and which way they end. */
interface Voice {
  low: number;
  high: number;
  type: OscillatorType;
  gap: number;
  length: number;
  syllables: readonly [min: number, max: number];
  /** Pitch at the end of the last syllable, times where it started. */
  end: number;
  peak: number;
}

const VOICES: Record<HouseId | "kraken", Voice> = {
  ace: { low: 300, high: 460, type: "triangle", gap: 0.085, length: 0.08, syllables: [4, 6], end: 1.35, peak: 0.13 },
  shark: { low: 105, high: 135, type: "triangle", gap: 0.15, length: 0.14, syllables: [2, 3], end: 0.8, peak: 0.2 },
  jinx: { low: 320, high: 820, type: "triangle", gap: 0.07, length: 0.06, syllables: [4, 7], end: 1.6, peak: 0.1 },
  ghost: { low: 420, high: 500, type: "sine", gap: 0.17, length: 0.2, syllables: [2, 3], end: 0.85, peak: 0.08 },
  riot: { low: 170, high: 290, type: "triangle", gap: 0.075, length: 0.075, syllables: [4, 6], end: 1.2, peak: 0.19 },
  monarch: { low: 215, high: 290, type: "triangle", gap: 0.115, length: 0.1, syllables: [3, 5], end: 0.75, peak: 0.13 },
  zip: { low: 480, high: 760, type: "triangle", gap: 0.052, length: 0.05, syllables: [5, 8], end: 1.45, peak: 0.1 },
  gremlin: { low: 620, high: 1050, type: "triangle", gap: 0.062, length: 0.052, syllables: [4, 7], end: 0.6, peak: 0.085 },
  // Slow, and from the chest: nobody hurries the owner.
  tycoon: { low: 118, high: 172, type: "triangle", gap: 0.19, length: 0.19, syllables: [3, 4], end: 0.72, peak: 0.21 },
  // Lower still, and round: it's been talking underwater for years.
  kraken: { low: 92, high: 148, type: "sine", gap: 0.13, length: 0.15, syllables: [4, 6], end: 0.78, peak: 0.34 },
};

/** A Regular saying something: short sung syllables, no words. */
function mutter(id: HouseId | "kraken"): SoundDefinition {
  const v = VOICES[id];
  return {
    bus: "game",
    variations: 3,
    recipe: (ctx, dest, _v, pan, t) => {
      const count = Math.round(rand(v.syllables[0], v.syllables[1]));
      for (let i = 0; i < count; i++) {
        const last = i === count - 1;
        const freq = rand(v.low, v.high);
        playTone(ctx, dest, {
          startTime: t + i * v.gap * rand(0.9, 1.15), freq, endFreq: freq * (last ? v.end : rand(0.88, 1.12)),
          duration: v.length * (last ? 1.6 : 1), type: v.type, peak: v.peak * (last ? 1 : rand(0.7, 0.95)), attack: 0.012, pan,
        });
      }
    },
  };
}

export const SOUND_LIBRARY: Record<SoundEventName, SoundDefinition> = {
  "mutter-ace": mutter("ace"),
  "mutter-shark": mutter("shark"),
  "mutter-jinx": mutter("jinx"),
  "mutter-ghost": mutter("ghost"),
  "mutter-riot": mutter("riot"),
  "mutter-monarch": mutter("monarch"),
  "mutter-zip": mutter("zip"),
  "mutter-gremlin": mutter("gremlin"),
  "mutter-tycoon": mutter("tycoon"),
  "mutter-kraken": mutter("kraken"),
  // A tell slipping out in the Back Room: two soft knocks and a rising
  // breath, small enough to miss if you weren't listening.
  tell: {
    bus: "game",
    variations: 2,
    recipe: (ctx, dest, _v, pan, t) => {
      playTone(ctx, dest, { startTime: t, freq: 740, endFreq: 700, duration: 0.07, type: "triangle", peak: 0.16, attack: 0.004, pan });
      playTone(ctx, dest, { startTime: t + 0.11, freq: 988, endFreq: 1040, duration: 0.16, type: "triangle", peak: 0.15, attack: 0.006, pan });
      playFilteredNoise(ctx, dest, { startTime: t + 0.02, duration: 0.22, filterType: "bandpass", freq: 2600, peak: 0.05, attack: 0.09, pan });
    },
  },
  "card-deal": {
    bus: "game",
    variations: 3,
    recipe: (ctx, dest, _v, pan, t) => playCardSlide(ctx, dest, t, pan, false),
  },
  "card-flip": {
    bus: "game",
    variations: 3,
    recipe: (ctx, dest, _v, pan, t) => playCardSlide(ctx, dest, t, pan, true),
  },
  fold: {
    bus: "game",
    variations: 2,
    recipe: (ctx, dest, _v, pan, t) => {
      playCardSlide(ctx, dest, t, pan, false);
      playFilteredNoise(ctx, dest, { startTime: t + 0.05, duration: 0.09, filterType: "lowpass", freq: 900, peak: 0.18, attack: 0.01, pan });
    },
  },
  check: {
    bus: "game",
    variations: 3,
    recipe: (ctx, dest, _v, pan, t) => playTableTap(ctx, dest, t, pan),
  },
  call: {
    bus: "game",
    variations: 3,
    recipe: (ctx, dest, _v, pan, t) => playChipClick(ctx, dest, t, pan, 0.5),
  },
  bet: {
    bus: "game",
    variations: 3,
    recipe: (ctx, dest, _v, pan, t) => playChipCluster(ctx, dest, t, 2 + Math.round(Math.random()), pan, 0.42),
  },
  raise: {
    bus: "game",
    variations: 2,
    recipe: (ctx, dest, _v, pan, t) => {
      playChipCluster(ctx, dest, t, 3 + Math.round(Math.random()), pan, 0.5);
      playTone(ctx, dest, { startTime: t, freq: 110, duration: 0.12, type: "sine", peak: 0.14, attack: 0.005, pan });
    },
  },
  "all-in": {
    bus: "game",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => {
      playChipCluster(ctx, dest, t, 5, pan, 0.5);
      playTone(ctx, dest, { startTime: t, freq: 95, duration: 0.2, type: "sine", peak: 0.2, attack: 0.008, pan });
    },
  },
  "pot-collect": {
    bus: "game",
    variations: 2,
    recipe: (ctx, dest, _v, pan, t) => playChipCluster(ctx, dest, t, 3, pan, 0.4),
  },
  "pot-win": {
    bus: "game",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => {
      playFilteredNoise(ctx, dest, { startTime: t, duration: 0.32, filterType: "bandpass", freq: 1800, q: 0.6, peak: 0.28, attack: 0.03, pan });
      playChime(ctx, dest, t + 0.22, [660, 880], pan, 0.24, 0.1);
    },
  },
  "your-turn": {
    bus: "notify",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => playTone(ctx, dest, { startTime: t, freq: 720, duration: 0.16, type: "sine", peak: 0.3, attack: 0.008, pan }),
  },
  "timer-low": {
    bus: "notify",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => playTone(ctx, dest, { startTime: t, freq: 900, duration: 0.06, type: "sine", peak: 0.16, attack: 0.003, pan }),
  },
  "player-join": {
    bus: "notify",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => playChime(ctx, dest, t, [520, 660], pan, 0.22, 0.08),
  },
  "player-leave": {
    bus: "notify",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => playTone(ctx, dest, { startTime: t, freq: 340, endFreq: 240, duration: 0.22, type: "sine", peak: 0.18, attack: 0.01, pan }),
  },
  "buyin-request": {
    bus: "notify",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => playChime(ctx, dest, t, [700, 560, 700], pan, 0.24, 0.07),
  },
  "buyin-approved": {
    bus: "notify",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => {
      playChipClick(ctx, dest, t, pan, 0.45);
      playTone(ctx, dest, { startTime: t + 0.05, freq: 740, duration: 0.18, type: "sine", peak: 0.22, attack: 0.01, pan });
    },
  },
  "buyin-rejected": {
    bus: "notify",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => playTone(ctx, dest, { startTime: t, freq: 260, duration: 0.2, type: "triangle", peak: 0.18, attack: 0.01, pan }),
  },
  "chat-message": {
    bus: "notify",
    variations: 2,
    recipe: (ctx, dest, _v, pan, t) => playTone(ctx, dest, { startTime: t, freq: rand(1000, 1200), duration: 0.045, type: "sine", peak: 0.12, attack: 0.002, pan }),
  },
  "ui-click": {
    bus: "notify",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => playFilteredNoise(ctx, dest, { startTime: t, duration: 0.02, filterType: "highpass", freq: 3000, peak: 0.1, attack: 0.001, pan }),
  },
  "hand-start": {
    bus: "game",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => {
      for (let i = 0; i < 6; i++) {
        playFilteredNoise(ctx, dest, {
          startTime: t + i * rand(0.045, 0.06),
          duration: rand(0.05, 0.08),
          filterType: "bandpass",
          freq: rand(1400, 2400),
          q: 1.2,
          peak: 0.22,
          attack: 0.004,
          pan,
        });
      }
    },
  },
  flop: {
    bus: "game",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => {
      for (let i = 0; i < 3; i++) playCardSlide(ctx, dest, t + i * 0.1, pan, true);
    },
  },
  turn: {
    bus: "game",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => playCardSlide(ctx, dest, t, pan, true),
  },
  river: {
    bus: "game",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => playCardSlide(ctx, dest, t, pan, true),
  },
  showdown: {
    bus: "game",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => {
      playCardSlide(ctx, dest, t, pan, false);
      playTone(ctx, dest, { startTime: t + 0.03, freq: 500, duration: 0.16, type: "sine", peak: 0.16, attack: 0.015, pan });
    },
  },
  winner: {
    bus: "game",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => playChime(ctx, dest, t, [523, 659, 784], pan, 0.24, 0.11),
  },
  // Two players, one all in, nothing left to bet: a rush of air as the two
  // sparks fly at the pot, then a deep hit and an unresolved low stab as
  // "ALL IN!" lands (timed to the stamp in table-club.css).
  "allin-showdown": {
    bus: "game",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => {
      playFilteredNoise(ctx, dest, { startTime: t, duration: 0.44, filterType: "bandpass", freq: 1500, q: 0.8, peak: 0.16, attack: 0.38, pan });
      const hit = t + 0.44;
      playTone(ctx, dest, { startTime: hit, freq: 82, endFreq: 38, duration: 0.6, type: "sine", peak: 0.42, attack: 0.004, pan });
      playFilteredNoise(ctx, dest, { startTime: hit, duration: 0.3, filterType: "lowpass", freq: 700, peak: 0.34, attack: 0.002, pan });
      playChipCluster(ctx, dest, hit, 4, pan, 0.4);
      playTone(ctx, dest, { startTime: hit + 0.02, freq: 196, duration: 0.5, type: "triangle", peak: 0.11, attack: 0.01, pan });
      playTone(ctx, dest, { startTime: hit + 0.02, freq: 277, duration: 0.5, type: "triangle", peak: 0.09, attack: 0.01, pan });
    },
  },
  // Your own once/twice click, the moment it's sent.
  "runit-lock": {
    bus: "game",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => {
      playChipClick(ctx, dest, t, pan, 0.5);
      playTone(ctx, dest, { startTime: t + 0.03, freq: 620, duration: 0.12, type: "sine", peak: 0.16, attack: 0.006, pan });
    },
  },
  // The other all-in player has asked to run it twice: two quick rising
  // taps, a nudge to look, distinct from your own click.
  "runit-ask": {
    bus: "game",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => {
      playTone(ctx, dest, { startTime: t, freq: 587, duration: 0.09, type: "sine", peak: 0.13, attack: 0.005, pan });
      playTone(ctx, dest, { startTime: t + 0.11, freq: 880, duration: 0.16, type: "sine", peak: 0.15, attack: 0.005, pan });
    },
  },
  // The decision resolving, with the stamp: a rush of air as it comes
  // down from high above, and a heavy slam as it lands (0.185s). Once
  // settles on two falling notes; for twice a second slam lands as the copy
  // peels out with the "×2" (0.7s), and the chime climbs.
  "runit-once": {
    bus: "game",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => {
      playRunItSlam(ctx, dest, t, 92, pan);
      playChime(ctx, dest, t + 0.24, [587, 440], pan, 0.17, 0.2);
    },
  },
  "runit-twice": {
    bus: "game",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => {
      playRunItSlam(ctx, dest, t, 92, pan);
      playRunItSlam(ctx, dest, t + 0.515, 118, pan);
      playChime(ctx, dest, t + 0.74, [587, 880, 1175], pan, 0.18, 0.11);
    },
  },
  // The wait for the last card of a run, and its peel: a slow heartbeat
  // that quickens, and a roll that swells right into the moment its face
  // shows (RIVER_SWEAT_SECONDS long).
  "river-sweat": {
    bus: "game",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => {
      [0, 0.8, 1.45, 2.0, 2.45, 2.82, 3.14, 3.42, 3.66, 3.86].forEach((beat, i) => {
        const peak = 0.12 + i * 0.03;
        playTone(ctx, dest, { startTime: t + beat, freq: 72, endFreq: 48, duration: 0.22, type: "sine", peak, attack: 0.004, pan });
        playTone(ctx, dest, { startTime: t + beat + 0.16, freq: 66, endFreq: 46, duration: 0.18, type: "sine", peak: peak * 0.7, attack: 0.004, pan });
      });
      for (let i = 0; i < 16; i++) {
        playFilteredNoise(ctx, dest, { startTime: t + 3.22 + i * 0.047, duration: 0.05, filterType: "bandpass", freq: 2200, q: 0.7, peak: 0.03 + i * 0.008, attack: 0.002, pan });
      }
    },
  },
  // A runout's flop, going down a card at a time (RUNOUT_FLOP_STAGGER_MS).
  "runout-flop": {
    bus: "game",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => {
      for (let i = 0; i < 3; i++) playCardSlide(ctx, dest, t + i * (RUNOUT_FLOP_STAGGER_MS / 1000), pan, true);
    },
  },
  // The peeled last card's face showing: a snap and a low thump.
  "river-peel": {
    bus: "game",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => {
      playFilteredNoise(ctx, dest, { startTime: t, duration: 0.06, filterType: "highpass", freq: 2600, q: 0.8, peak: 0.32, attack: 0.002, pan });
      playTone(ctx, dest, { startTime: t, freq: 118, endFreq: 44, duration: 0.42, type: "sine", peak: 0.36, attack: 0.004, pan });
    },
  },
  // The second board sliding in once run 1 has paid.
  "run-two": {
    bus: "game",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => {
      playFilteredNoise(ctx, dest, { startTime: t, duration: 0.26, filterType: "bandpass", freq: 2200, q: 0.7, peak: 0.2, attack: 0.12, pan });
      playTone(ctx, dest, { startTime: t + 0.08, freq: 440, endFreq: 660, duration: 0.2, type: "sine", peak: 0.14, attack: 0.02, pan });
    },
  },
  // A chip slapped down on a ticket.
  "club-call": {
    bus: "game",
    variations: 2,
    recipe: (ctx, dest, _v, pan, t) => {
      playChipClick(ctx, dest, t, pan, 0.4);
      playTone(ctx, dest, { startTime: t + 0.03, freq: 520, endFreq: 600, duration: 0.09, type: "triangle", peak: 0.12, attack: 0.004, pan });
    },
  },
  // Two bright notes up.
  "club-rep": {
    bus: "notify",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => playChime(ctx, dest, t, [880, 1320], pan, 0.2, 0.07),
  },
  // A little fanfare: up the chord and a chip shower.
  "club-dare": {
    bus: "notify",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => {
      playChime(ctx, dest, t, [660, 830, 990, 1320], pan, 0.22, 0.075);
      playChipCluster(ctx, dest, t + 0.3, 4, pan, 0.32);
    },
  },
  // Soft and wet: a low thump with a squelch on top.
  "throw-splat": {
    bus: "game",
    variations: 3,
    recipe: (ctx, dest, _v, pan, t) => {
      playTone(ctx, dest, { startTime: t, freq: rand(130, 160), endFreq: 60, duration: 0.12, type: "sine", peak: 0.3, attack: 0.003, pan });
      playFilteredNoise(ctx, dest, { startTime: t + 0.01, duration: 0.16, filterType: "lowpass", freq: rand(700, 1000), peak: 0.26, attack: 0.004, pan });
      playFilteredNoise(ctx, dest, { startTime: t + 0.07, duration: 0.1, filterType: "bandpass", freq: rand(1800, 2400), q: 2, peak: 0.08, attack: 0.01, pan });
    },
  },
  // Something light landing: a rose, a fish, a glass.
  "throw-soft": {
    bus: "game",
    variations: 2,
    recipe: (ctx, dest, _v, pan, t) => {
      playCardSlide(ctx, dest, t, pan, false);
      playChime(ctx, dest, t + 0.06, [rand(1100, 1250)], pan, 0.1);
    },
  },
  // Air past something thrown: rising, then gone.
  "throw-whoosh": {
    bus: "game",
    variations: 3,
    recipe: (ctx, dest, _v, pan, t) => playSweptNoise(ctx, dest, t, rand(0.3, 0.38), rand(420, 520), rand(1900, 2400), 0.16, pan),
  },
  // The till: a drawer clunk, a bright two-bell "ching", coins settling.
  "vip-cash": {
    bus: "game",
    variations: 2,
    recipe: (ctx, dest, _v, pan, t) => {
      playFilteredNoise(ctx, dest, { startTime: t, duration: 0.07, filterType: "lowpass", freq: 900, peak: 0.3, attack: 0.002, pan });
      playTone(ctx, dest, { startTime: t, freq: 150, endFreq: 90, duration: 0.09, type: "triangle", peak: 0.22, attack: 0.002, pan });
      for (const [i, f] of [2093, 2637].entries()) {
        playTone(ctx, dest, { startTime: t + 0.08 + i * 0.05, freq: f, duration: 0.55, type: "sine", peak: 0.13, attack: 0.003, pan });
        playTone(ctx, dest, { startTime: t + 0.08 + i * 0.05, freq: f * 2.76, duration: 0.25, type: "sine", peak: 0.035, attack: 0.003, pan });
      }
      for (let i = 0; i < 6; i++) {
        playTone(ctx, dest, { startTime: t + 0.22 + i * rand(0.04, 0.07), freq: rand(3200, 4600), duration: 0.06, type: "sine", peak: 0.05, attack: 0.001, pan });
      }
    },
  },
  // G-Money walks in: a bright brass-ish run up to a held chord.
  "vip-fanfare": {
    bus: "notify",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => {
      const notes = [392, 523.25, 659.25];
      notes.forEach((f, i) => {
        playTone(ctx, dest, { startTime: t + i * 0.09, freq: f, duration: 0.16, type: "sawtooth", peak: 0.045, attack: 0.01, pan });
        playTone(ctx, dest, { startTime: t + i * 0.09, freq: f, duration: 0.18, type: "triangle", peak: 0.1, attack: 0.01, pan });
      });
      for (const f of [523.25, 659.25, 783.99, 1046.5]) {
        playTone(ctx, dest, { startTime: t + 0.28, freq: f, duration: 0.9, type: "triangle", peak: 0.08, attack: 0.02, pan });
        playTone(ctx, dest, { startTime: t + 0.28, freq: f * 1.003, duration: 0.8, type: "sawtooth", peak: 0.022, attack: 0.03, pan });
      }
      playChime(ctx, dest, t + 0.3, [2093, 2637, 3136], pan, 0.05, 0.06);
    },
  },
  // Cindy comes down from the moon: a hand drawn down the strings (slowing
  // as she lands), a breath of wind, then a rolled chord and a few high bells.
  "fairy-descend": {
    bus: "notify",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => {
      playSweptNoise(ctx, dest, t, 1.3, 3200, 700, 0.035, pan);
      let at = t + 0.05;
      [...PENTATONIC].slice(2).reverse().forEach((f, i) => {
        playPluck(ctx, dest, at, f, 0.034 + i * 0.0024, 0.9, pan);
        at += 0.05 + i * 0.0052;
      });
      const land = t + 1.35;
      [146.83, 220, 293.66, 440, 587.33].forEach((f, i) => playPluck(ctx, dest, land + i * 0.085, f, 0.072, 2.1, pan));
      [880, 1174.66, 1479.98, 1760].forEach((f, i) => {
        playTone(ctx, dest, { startTime: land + 0.5 + i * 0.15, freq: f * 2, duration: 1.1, type: "sine", peak: 0.03, attack: 0.004, pan });
        playPluck(ctx, dest, land + 0.5 + i * 0.15, f, 0.042, 1.2, pan);
      });
    },
  },
  // Blossoms falling: a soft breath and a few high strings, never quite the
  // same twice.
  "fairy-petals": {
    bus: "game",
    variations: 3,
    recipe: (ctx, dest, _v, pan, t) => {
      playSweptNoise(ctx, dest, t, 0.4, 1400, 3600, 0.05, pan);
      let note = 12 + Math.floor(rand(0, 4));
      for (let i = 0; i < 5; i++) {
        playPluck(ctx, dest, t + i * rand(0.055, 0.085), PENTATONIC[note], 0.11, 0.7, pan);
        note = Math.max(5, note - 1 - Math.floor(rand(0, 2)));
      }
    },
  },
  // Something under the floor, against the boards: a dull thud and a rattle
  // of the ring on the hatch.
  "hatch-knock": {
    bus: "game",
    variations: 3,
    recipe: (ctx, dest, _v, pan, t) => {
      playTone(ctx, dest, { startTime: t, freq: rand(88, 98), endFreq: 46, duration: 0.2, type: "sine", peak: 0.5, attack: 0.003, pan });
      playFilteredNoise(ctx, dest, { startTime: t, duration: 0.09, filterType: "lowpass", freq: rand(520, 700), peak: 0.34, attack: 0.002, pan });
      for (let i = 0; i < 3; i++) playTone(ctx, dest, { startTime: t + 0.05 + i * 0.055, freq: rand(1450, 1700), duration: 0.05, type: "triangle", peak: 0.045 / (i + 1), attack: 0.001, pan });
    },
  },
  // The hatch goes: hinges, a slam against the boards behind, water.
  "hatch-open": {
    bus: "game",
    variations: 1,
    recipe: (ctx, dest, _v, pan, t) => {
      playTone(ctx, dest, { startTime: t, freq: 210, endFreq: 420, duration: 0.2, type: "sawtooth", peak: 0.05, attack: 0.02, pan });
      playTone(ctx, dest, { startTime: t + 0.2, freq: 110, endFreq: 38, duration: 0.42, type: "sine", peak: 0.55, attack: 0.003, pan });
      playFilteredNoise(ctx, dest, { startTime: t + 0.2, duration: 0.2, filterType: "lowpass", freq: 900, peak: 0.42, attack: 0.002, pan });
      playSweptNoise(ctx, dest, t + 0.3, 0.9, 500, 2600, 0.14, pan);
    },
  },
  // A clink, then frost crackling.
  "throw-ice": {
    bus: "game",
    variations: 2,
    recipe: (ctx, dest, _v, pan, t) => {
      playTone(ctx, dest, { startTime: t, freq: rand(2300, 2600), duration: 0.08, type: "sine", peak: 0.16, attack: 0.002, pan });
      for (let i = 0; i < 5; i++) {
        playFilteredNoise(ctx, dest, { startTime: t + 0.05 + i * rand(0.03, 0.05), duration: 0.02, filterType: "highpass", freq: rand(4000, 6500), peak: 0.07, attack: 0.001, pan });
      }
    },
  },
};
