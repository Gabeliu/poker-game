"use client";

import { useId, type CSSProperties } from "react";
import type { AbilityKind, AbilityVariant } from "@/lib/abilityDirector";
import { SafeImg } from "../SafeImg";

/**
 * Tycoon, the house dragon: a premium character (lib/entitlements.ts), so
 * everything of his is his own. The banner isn't coloured card like the
 * Regulars', it's a slab of red lacquer in a gold rim, and it takes damage:
 *  - Seal the deal: the house seal comes down on the corner, the lacquer
 *    cracks from it, and gold runs into every crack.
 *  - Go for broke: his eyes shatter into the pieces they're drawn on, and
 *    a dragon of solid gold winds round the name while they hang there.
 *  - Good as gold: nine pieces of a broken chip fly home one at a time,
 *    joined with gold, and the last one makes it whole.
 * His clock is everyone's (ABILITY_BEAT_MS): grander, never longer.
 * Styles in app/tycoon.css.
 */

/** Cracks running from the seal's corner across the slab (a 200×76 box, stretched to it). */
const CRACKS =
  "M176.6 5L167.4 17.4L155.8 14L143.6 13.8L131.8 22L116.8 27.4L102.3 20.9L92.8 29L78.9 37.4L69.1 41.7L56.9 36.1L69 42.2L79.2 38.1L93.5 30L102.4 22.6L116.7 29.7L132.8 24.1L144.6 17L155.1 18.2L169 20.9L179.4 7ZM154.6 16.2L156.1 31.6L141.8 38.8L141.3 55.9L132.6 68.9L141.7 56L142.4 39.2L157.1 32.2L156.2 16.1ZM156.4 31.6L151.8 34.5L147.3 34L142.8 35.9L147.4 34.3L151.9 35L156.8 32.2ZM131.6 22.8L124.6 40.3L121.2 55.6L113.7 66.7L121.7 55.8L125.4 40.6L133 23.4ZM124.8 40.3L122.3 43L117.5 44.6L112.9 43.9L117.5 44.8L122.5 43.3L125.1 40.6ZM116 28.5L115.1 44.9L108.8 57.5L92.3 62.2L109 57.8L115.7 45L117.4 28.6ZM68.9 41.9L63.1 53.3L60.1 63.7L63.3 71.8L60.2 63.7L63.4 53.4L69.2 42ZM176.5 4.3L167.6 13.8L154 17.2L134.3 17.5L120.3 28.6L107.7 28.6L89.7 28.2L72.5 32.3L89.7 28.7L107.7 29.6L120.8 29.9L135.1 19.9L154.3 20.2L168.8 16L179.5 7.7ZM120.3 28.9L114.7 33.6L103.6 34.9L98.3 39.3L103.8 35.2L114.8 34.1L120.9 29.6ZM114.9 33.8L114.3 31.3L113.7 28.9L112.2 25.7L113.6 28.9L114 31.3L114.6 33.8ZM107.3 29.2L110 39.6L111 52L116.4 59.6L111.2 52L110.4 39.6L108.1 29ZM110 39.6L110.2 44.3L113.6 46.3L115.3 50.2L113.7 46.3L110.3 44.3L110.3 39.6ZM111 52L110.4 56.2L107.4 57.4L104.2 60.6L107.5 57.4L110.5 56.3L111.2 52ZM89.5 28.6L95.1 39.3L93.6 53.2L102.6 66.4L93.8 53.2L95.4 39.3L89.9 28.4ZM93.7 53.3L100.2 54L101.7 57.7L105.2 58.2L101.7 57.6L100.2 53.9L93.7 53.2ZM176.6 6.3L180.2 19.7L178.1 29.9L179.7 45.1L182.2 59.4L178.4 76.6L183 59.5L181 45L179.7 30L182.4 19.6L179.4 5.7ZM179.8 45L178.5 52.8L185.6 64L197.2 69.9L185.7 63.8L179 52.7L180.8 45.2ZM185.6 63.8L182.9 66.1L184.1 70L185.3 73L184.1 70L183.1 66.1L185.7 63.9ZM182.4 59.7L191.3 66.8L195.1 77.4L193.7 88.9L195.3 77.3L191.6 66.5L182.8 59.2ZM176.7 6.4L181.3 19.2L195.1 30.1L194.3 45.5L193.9 61.7L194.9 45.5L196.3 29.5L183.2 17.8L179.3 5.6ZM194.6 45.8L202 46.2L207.6 45.5L214 45.8L207.6 45.3L202 45.8L194.6 45.2ZM177.8 4.7L163.3 7.2L153.4 8.8L138.5 18.1L127.7 11.8L113.7 4.6L127.5 12.2L138.6 19L153.8 9.8L163.5 8.8L178.2 7.3ZM153.9 9L150 5.2L145.3 4.2L143.5 -1.8L145.1 4.4L149.7 5.6L153.3 9.6Z";

/** The way the gold dragon goes round the name (200×100): what its body
 * (drake.svg) is drawn along, so it can be uncovered from tail to head. */
const WAY = "M52 101C54.3 99.7 60.7 93.9 66 93C71.3 92.1 77.7 95.9 84 95.5C90.3 95.1 97 90.6 104 90.5C111 90.4 118.7 95 126 95C133.3 95 141 90.5 148 90.5C155 90.5 161.8 95.1 168 95C174.2 94.9 180.8 93.2 185 90C189.3 86.8 192.8 80.7 193.5 76C194.3 71.3 189.3 66.8 189.5 62C189.7 57.2 194.3 52.3 194.5 47C194.8 41.7 193.6 35.3 191 30C188.4 24.7 183.7 18.5 179 15C174.3 11.5 168.2 9 163 9C157.8 9 152.7 14.4 148 15C143.3 15.6 139.3 11.8 135 12.5C130.7 13.2 124.2 17.9 122 19";

/** The eyes' slab, broken: each piece's outline (% of the slab), where it
 * ends up hanging (panel units) and its spin. Together they tile it. */
const SHARDS: { cut: string; at: string; x: string; y: string; r: string }[] = [
  { cut: "0 0, 27% 0, 21% 46%, 0 58%", at: "12% 26%", x: "-3cqw", y: "-15cqh", r: "-38deg" },
  { cut: "27% 0, 51% 0, 47% 30%, 21% 46%", at: "37% 20%", x: "14cqw", y: "-23cqh", r: "24deg" },
  { cut: "51% 0, 76% 0, 68% 38%, 47% 30%", at: "60% 18%", x: "11cqw", y: "-25cqh", r: "-20deg" },
  { cut: "76% 0, 100% 0, 100% 44%, 68% 38%", at: "86% 20%", x: "4cqw", y: "-14cqh", r: "44deg" },
  { cut: "0 58%, 21% 46%, 34% 100%, 0 100%", at: "14% 78%", x: "-4cqw", y: "16cqh", r: "30deg" },
  { cut: "21% 46%, 47% 30%, 56% 64%, 34% 100%", at: "39% 60%", x: "-34cqw", y: "2cqh", r: "-52deg" },
  { cut: "47% 30%, 68% 38%, 74% 100%, 34% 100%, 56% 64%", at: "60% 66%", x: "-8cqw", y: "26cqh", r: "36deg" },
  { cut: "68% 38%, 100% 44%, 100% 100%, 74% 100%", at: "86% 72%", x: "5cqw", y: "17cqh", r: "-34deg" },
];

/** The chip he mends, cut in nine: each piece's wedge, as a clip polygon
 * round the chip's middle, and where it comes flying in from. */
const PIECES = Array.from({ length: 9 }, (_, i) => {
  const at = (d: number, k: number) => `${(50 + Math.sin((d * Math.PI) / 180) * k).toFixed(1)}% ${(50 - Math.cos((d * Math.PI) / 180) * k).toFixed(1)}%`;
  const a = i * 40 + 8;
  return {
    cut: `polygon(50% 50%, ${at(a, 72)}, ${at(a + 20, 72)}, ${at(a + 40, 72)})`,
    seam: a,
    // In no particular order, from all round the panel.
    x: ["-52cqw", "6cqw", "-30cqw", "5cqw", "-64cqw", "-18cqw", "8cqw", "-44cqw", "-8cqw"][i],
    y: ["-20cqh", "70cqh", "84cqh", "-26cqh", "44cqh", "-28cqh", "40cqh", "76cqh", "88cqh"][i],
    r: `${(i % 2 ? 1 : -1) * (160 + i * 24)}deg`,
    /** Which one lands when. */
    n: [0, 5, 2, 7, 4, 8, 1, 6, 3][i],
  };
});

/** Gold leaf: flakes that turn as they come down. */
function Leaf({ n }: { n: number }) {
  return Array.from({ length: n }, (_, i) => (
    <i key={i} className="leaf" style={{ "--i": i, "--x": `${(i * 37 + 9) % 97}cqw`, "--s": 0.7 + ((i * 7) % 5) * 0.16 } as CSSProperties} />
  ));
}

export function TycoonFx({ kind, variant }: { kind: AbilityKind; variant: AbilityVariant }) {
  const id = useId();
  const full = variant === "full";
  if (kind === "skill") {
    return (
      <div className="fx fx-tycoon-seal" data-variant={variant}>
        <svg className="cracks" viewBox="0 0 200 76" preserveAspectRatio="none">
          <path className="dark" d={CRACKS} />
          <path className="gold" d={CRACKS} />
        </svg>
        <i className="dust" />
        <SafeImg className="seal" src="/characters/tycoon/seal.svg" />
        {full && <Leaf n={5} />}
      </div>
    );
  }
  if (kind === "ultimate") {
    return (
      <div className="fx fx-tycoon-broke" data-variant={variant}>
        <i className="blaze" />
        {full && SHARDS.map((s, i) => (
          <i key={i} className="shard" style={{ clipPath: `polygon(${s.cut})`, transformOrigin: s.at, "--x": s.x, "--y": s.y, "--r": s.r, "--i": i } as CSSProperties} />
        ))}
        <svg className="drake" viewBox="0 0 200 100" preserveAspectRatio="none">
          <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="200" height="100">
            <path className="drake-way" pathLength={100} d={WAY} />
          </mask>
          <image href="/characters/tycoon/drake.svg" width="200" height="100" preserveAspectRatio="none" mask={`url(#${id})`} />
        </svg>
        <SafeImg className="drake-head" src="/characters/tycoon/drake-head.svg" />
      </div>
    );
  }
  return (
    <div className="fx fx-tycoon-mend" data-variant={variant}>
      <span className="chip">
        <i className="halo" />
        {PIECES.map((p, i) => (
          <i key={i} className="piece" style={{ clipPath: p.cut, "--x": p.x, "--y": p.y, "--r": p.r, "--n": p.n } as CSSProperties} />
        ))}
        {PIECES.map((p, i) => <b key={i} className="seam" style={{ rotate: `${p.seam}deg`, "--n": p.n } as CSSProperties} />)}
        <i className="shine" />
      </span>
      <Leaf n={full ? 12 : 6} />
    </div>
  );
}

/** His name for a move: struck in gold foil, a word at a time, like a die
 * coming down. The outline is a second copy behind, since see-through foil
 * can't carry its own. */
export function TycoonLetters({ text }: { text: string }) {
  return (
    <strong className="letters letters-tycoon" aria-label={text} style={{ "--chars": text.length } as CSSProperties}>
      {text.split(" ").map((word, w) => (
        <span className="word" key={w} data-word={word} style={{ "--w": w } as CSSProperties}><span className="foil">{word}</span></span>
      ))}
    </strong>
  );
}
