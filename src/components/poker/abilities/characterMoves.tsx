"use client";

import type { CSSProperties } from "react";
import type { CharacterId } from "@/lib/characters";
import type { AbilityKind, AbilityVariant } from "@/lib/abilityDirector";
import { SafeImg } from "../SafeImg";
import { KrakenFx, KrakenLetters } from "./krakenMoves";
import { TycoonFx, TycoonLetters } from "./tycoonMoves";
import { useT } from "@/lib/i18n/LanguageProvider";

/**
 * Each Regular announces a move in their own hand:
 *  - Ace, the showman, deals the name out on playing-card tiles, in a heavy
 *    playbill slab.
 *  - Shark letters tall, cold and condensed, and the word is sliced through.
 *  - Riot sprays it on in marker, slams each word down on a beat, and the
 *    paint runs.
 *  - Zip's racing italics streak in from the start line and overshoot the
 *    mark, each word trailing a speed line.
 *  - Jinx's letters turn up in the wrong order, in everyone else's
 *    typefaces, then swap into place in Jinx's own.
 *  - Ghost's soft italic gathers out of a cloud of halftone dust.
 *  - Monarch sets a carved serif like a crest: two rules drawn out, the
 *    name slid in along them, dead straight.
 *  - Gremlin scribbles, on twitchy jumps, and leaves it crooked.
 *  - Tycoon has it struck in gold foil (tycoonMoves.tsx).
 *  - The Kraken's floats up a letter at a time (krakenMoves.tsx).
 * Anyone without their own lettering yet uses the plain stamp face.
 */
const TILT = [-6, 4, -2, 7, -4, 2, 5, -7];
/** Where each of Jinx's letters turns up before the swap, in letter widths. */
const SCRAMBLE = [2, -1, 3, -2, 1, -3, 2, -1, 1, -2];

export function Lettering({ character, text, small }: { character: CharacterId; text: string; small?: boolean }) {
  if (character === "tycoon" && !small) return <TycoonLetters text={text} />;
  if (character === "kraken" && !small) return <KrakenLetters text={text} />;
  if (character === "ace" && !small) {
    let n = 0;
    return (
      <strong className="letters letters-ace" aria-label={text}>
        {text.split(" ").map((word, w) => (
          <span className="word" key={w}>
            {[...word].map((ch) => {
              const i = n++;
              return <i key={i} style={{ "--i": i, "--r": TILT[i % TILT.length] + "deg" } as CSSProperties}>{ch}</i>;
            })}
          </span>
        ))}
      </strong>
    );
  }
  if (character === "shark" && !small) {
    return (
      <strong className="letters letters-shark" aria-label={text} style={{ "--chars": text.length } as CSSProperties}>
        <span className="half top">{text}</span>
        <span className="half bottom" aria-hidden>{text}</span>
      </strong>
    );
  }
  if (character === "jinx" && !small) {
    let n = 0;
    return (
      <strong className="letters letters-jinx" aria-label={text} style={{ "--chars": text.length } as CSSProperties}>
        {text.split(" ").map((word, w) => (
          <span className="word" key={w}>
            {[...word].map((ch) => {
              const i = n++;
              return <i key={i} style={{ "--i": i, "--s": SCRAMBLE[i % SCRAMBLE.length] } as CSSProperties}>{ch}</i>;
            })}
          </span>
        ))}
      </strong>
    );
  }
  if ((character === "riot" || character === "zip" || character === "ghost" || character === "monarch" || character === "gremlin") && !small) {
    return (
      <strong className={`letters letters-${character}`} aria-label={text} style={{ "--chars": text.length, "--long": Math.max(...text.split(" ").map((w) => w.length)) } as CSSProperties}>
        {text.split(" ").map((word, w) => (
          <span className="word" key={w} style={{ "--w": w } as CSSProperties}>{word}</span>
        ))}
      </strong>
    );
  }
  return (
    <strong className={`letters letters-plain letters-${character}`} style={{ "--chars": text.length, "--half": halfLength(text) } as CSSProperties}>
      {text}
    </strong>
  );
}

/** The longer line of the most even two-line split, in characters: the
 * stamp's name may take two lines when one would make it too small. */
function halfLength(text: string): number {
  const words = text.split(" ");
  let best = text.length;
  for (let i = 1; i < words.length; i++) {
    best = Math.min(best, Math.max(words.slice(0, i).join(" ").length, words.slice(i).join(" ").length));
  }
  return best;
}

const SPADE = "M12 1C9 6 2 9 2 14a4.6 4.6 0 0 0 8 3l-1.5 5h7L14 17a4.6 4.6 0 0 0 8-3c0-5-7-8-10-13Z";
const HEART = "M12 22C6 16 1 12 1 7.5A5.5 5.5 0 0 1 12 5a5.5 5.5 0 0 1 11 2.5C23 12 18 16 12 22Z";

/** A real playing card in flight: a face and a back, so it reads as a
 * physical card when it turns over — not a flat sticker. */
function FlyCard({ rank, suit, i }: { rank: string; suit: "s" | "h"; i: number }) {
  return (
    <i className="fly-card" style={{ "--i": i } as CSSProperties}>
      <b className="face" data-suit={suit}>
        <span>{rank}</span>
        <svg viewBox="0 0 24 24"><path d={suit === "s" ? SPADE : HEART} /></svg>
      </b>
      <b className="back" />
    </i>
  );
}

const STORM: [string, "s" | "h"][] = [["A", "s"], ["K", "s"], ["Q", "h"], ["J", "s"], ["10", "h"], ["A", "h"], ["9", "s"], ["K", "h"]];

/** Riot's sprayed zigzag (a 200×50 box, stretched to the panel), and where
 * its paint runs from: the low corners, in panel units. */
const TAG = "M4 44L52 14 66 40 120 8 134 34 196 6";
const TAG_DRIPS = [["29.4cqw", "66.5cqh", "13cqh"], ["50.8cqw", "64cqh", "19cqh"], ["74.2cqw", "60cqh", "10cqh"]];
const BOLT = "M15 0 3 22h8L6 40 21 15h-8l6-15Z";

/** Zip's comet: a tapering tail behind a round head (200×60, heading right). */
const COMET_TAIL = "M178 12C130 12 60 20 0 30 60 40 130 48 178 48Z";
/** The three runners of Zip's ultimate: far (small, slow) to near (big, fast). */
const RUNNERS = [{ s: 0.45, y: "30cqh", t: 0.62 }, { s: 0.7, y: "40cqh", t: 0.46 }, { s: 1, y: "52cqh", t: 0.32 }];

/** Jinx's card back, and the joker: a lopsided diamond with a squint and a
 * grin (the near eye winks). 76×108, like the art. */
function CardBack() {
  return (
    <svg viewBox="0 0 76 108">
      <rect className="back" x="3" y="3" width="70" height="102" rx="8" />
      <rect className="inner" x="12" y="12" width="52" height="84" rx="4" />
      <path className="dia" d="M38 26 56 54 39 82 20 54Z" />
    </svg>
  );
}
function Joker({ className }: { className: string }) {
  return (
    <i className={className}>
      <svg viewBox="0 0 76 108">
        <rect className="face" x="3" y="3" width="70" height="102" rx="8" />
        <path className="pip" d="M40 18 64 50 42 90 14 56Z" />
        <path className="eye" d="M28 48l7 3" />
        <circle className="wink" cx="48" cy="44" r="4.5" />
        <path className="grin" d="M28 62C34 70 46 70 50 60" />
      </svg>
    </i>
  );
}
/** Where Jinx's shuffle throws the cards (panel units), before they collapse. */
const SCATTER = [["44cqw", "24cqh", "-24deg"], ["62cqw", "58cqh", "18deg"], ["30cqw", "60cqh", "-8deg"], ["78cqw", "28cqh", "30deg"], ["54cqw", "40cqh", "-40deg"]];
/** A moth's wing, side on: the shadow that passes over Ghost's skill. */
const WING = "M0 60C30 20 80 4 140 6 176 8 196 20 198 34 170 40 140 52 120 64 150 70 170 84 172 96 120 100 60 90 0 60Z";
/** Ghost's dust: motes that drift up through the hold (panel units). */
const MOTES = [["8cqw", "40cqh"], ["20cqw", "70cqh"], ["32cqw", "30cqh"], ["46cqw", "12cqh"], ["60cqw", "6cqh"], ["74cqw", "14cqh"], ["88cqw", "8cqh"]];

/** Monarch's cut-paper chessmen, base centred on (0, 0). */
const PIECES = {
  king: "M-30 0H30L26 -12H18C14 -34 12 -58 20 -74H-20C-12 -58 -14 -34 -18 -12H-26ZM-24 -74H24L20 -86H-20ZM-14 -86C-18 -104 18 -104 14 -86ZM-4 -100V-112H-12V-120H-4V-128H4V-120H12V-112H4V-100Z",
  knight: "M-30 0H30L26 -12H18C24 -30 28 -54 20 -74C14 -88 4 -96 -6 -96L-2 -108L-14 -97C-24 -93 -32 -82 -36 -68C-38 -62 -34 -55 -27 -56C-21 -57 -16 -60 -10 -63C-18 -46 -22 -28 -18 -12H-26Z",
  pawn: "M-28 0H28L24 -12H14C10 -26 10 -38 14 -48H-14C-10 -38 -10 -26 -14 -12H-24ZM-12 -48C-24 -56 -20 -78 0 -78C20 -78 24 -56 12 -48Z",
  rook: "M-30 0H30L26 -12H18L14 -64H-14L-18 -12H-26ZM-20 -64H20V-88H12V-80H4V-88H-4V-80H-12V-88H-20Z",
};
function Piece({ kind, className, style }: { kind: keyof typeof PIECES; className: string; style?: CSSProperties }) {
  return <svg className={className} style={style} viewBox="-38 -132 76 136"><path d={PIECES[kind]} /></svg>;
}
/** Two antlers crossed under the name: Monarch's crest (200×120). */
const ANTLER = "M150 114C122 92 84 70 48 20M124 96L120 58M96 78L86 40M70 56L60 18";

/** A claw slash: a long, slightly curved sliver from (x0, y0) to (x1, y1). */
function slash(x0: number, y0: number, x1: number, y1: number, w: number) {
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, l = Math.hypot(x1 - x0, y1 - y0);
  const px = (-(y1 - y0) / l) * w, py = ((x1 - x0) / l) * w;
  return `M${x0} ${y0}Q${mx + px} ${my + py} ${x1} ${y1}Q${mx - px * 0.25} ${my - py * 0.25} ${x0} ${y0}Z`;
}
/** Gremlin's three claws (a 200×100 box, stretched to fit). */
const CLAW = [slash(20, 6, 150, 92, 9), slash(52, 2, 182, 84, 10), slash(84, 4, 196, 70, 8)];
/** Marker doodles: a star, a spiral, a moustache (40×40, the moustache 40×20). */
const STAR = "M20 3L24 15 37 15 27 23 31 36 20 28 9 36 13 23 3 15 16 15Z";
const SPIRAL = "M20 20C20 17 24 17 24 20C24 25 16 25 16 20C16 13 28 13 28 20C28 29 12 29 12 20C12 9 33 9 33 20";
const TACHE = "M20 7C16 1 8 3 6 9C4 13 0 11 1 7C2 15 12 17 20 10C28 17 38 15 39 7C40 11 36 13 34 9C32 3 24 1 20 7Z";
/** Where the thread flies when Gremlin bursts out. */
const THREADS = ["-160deg", "-132deg", "-104deg", "-78deg", "-52deg", "-24deg", "4deg"];
const THREAD = "M0 10C8 0 16 20 24 10S40 0 48 10 56 18 60 12";

function Comet({ className, style }: { className: string; style?: CSSProperties }) {
  return (
    <svg className={className} style={style} viewBox="0 0 200 60">
      <path className="tail" d={COMET_TAIL} />
      <path className="core" d="M178 22C140 22 90 26 40 30 90 34 140 38 178 38Z" />
      <circle className="head" cx="178" cy="30" r="20" />
    </svg>
  );
}

/** A comic impact burst, drawn by hand rather than a perfect star. */
function Burst({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 100 100">
      <path d="M50 2 57 33 83 9 67 40 98 38 70 54 96 74 63 66 66 98 50 72 33 97 36 64 4 76 30 55 2 37 34 41 16 10 44 32Z" />
    </svg>
  );
}

/** Ace's curtain call: the royal flush, thrown up and coming down. */
const BOW: [string, "s" | "h"][] = [["10", "s"], ["J", "s"], ["Q", "s"], ["K", "s"], ["A", "s"]];
/** Riot's confetti: where each scrap peaks (from the panel's centre) and its spin. */
const CONFETTI: [string, string, string][] = [
  ["-44cqw", "8cqh", "220deg"], ["-30cqw", "22cqh", "-160deg"], ["-18cqw", "4cqh", "300deg"], ["-6cqw", "30cqh", "-260deg"],
  ["6cqw", "10cqh", "180deg"], ["18cqw", "26cqh", "-320deg"], ["30cqw", "6cqh", "240deg"], ["42cqw", "20cqh", "-200deg"],
  ["-38cqw", "36cqh", "160deg"], ["-24cqw", "12cqh", "-280deg"], ["-12cqw", "40cqh", "200deg"], ["0cqw", "2cqh", "-180deg"],
  ["12cqw", "36cqh", "260deg"], ["24cqw", "14cqh", "-240deg"], ["36cqw", "34cqh", "320deg"], ["46cqw", "4cqh", "-300deg"],
];
/** The medal catching the light: five flicks of the pen (40×40, from the middle). */
const GLINT = "M0.9 -6L2.1 -12 0 -20 -2.1 -12 -0.9 -6ZM5.3 -3L10.7 -5.7 12.6 -9.9 8.2 -9 4.2 -4.4ZM5.5 2.5L11 5.3 18.3 5.2 12.1 1.3 6 0.8ZM-4.2 -4.4L-8.2 -9 -12.6 -9.9 -10.7 -5.7 -5.3 -3ZM-6 0.8L-12.1 1.3 -18.3 5.2 -11 5.3 -5.5 2.5Z";
/** A moth, wings open, seen from above (40×30). */
const MOTH = "M20 8C16 2 6 0 2 6C0 12 8 16 18 15C10 18 6 24 10 28C14 30 18 24 20 18C22 24 26 30 30 28C34 24 30 18 22 15C32 16 40 12 38 6C34 0 24 2 20 8Z";
/** Gremlin's tally: four claw strokes and the one through them (100×60). */
const TALLY = ["M12 4C14 22 12 40 14 56", "M32 4C34 22 32 40 34 56", "M52 4C54 22 52 40 54 56", "M72 4C74 22 72 40 74 56"];
const TALLY_STRIKE = "M2 44C30 30 60 20 96 10";

/** The winner's celebration: one per Regular, in their own hand. The pose,
 * the "Winner" tag and the lettering come from AbilityShow; this is what
 * happens around them. Lite keeps the idea with fewer pieces. */
function WinFx({ character, variant }: { character: CharacterId; variant: AbilityVariant }) {
  const full = variant === "full";
  const each = (n: number) => Array.from({ length: n }, (_, i) => i);
  switch (character) {
    case "ace":
      // A spotlight finds him and the flush comes down like a curtain call.
      return (
        <div className="fx fx-ace-bow" data-variant={variant}>
          <i className="spot" />
          {(full ? BOW : BOW.slice(2)).map(([rank, suit], i) => <FlyCard key={i} rank={rank} suit={suit} i={i} />)}
        </div>
      );
    case "shark":
      // The stack climbs on the edge of the panel, one chip at a time.
      return (
        <div className="fx fx-shark-stack" data-variant={variant}>
          {each(full ? 7 : 4).map((i) => <i key={i} className="wchip" data-tone={i % 3} style={{ "--i": i } as CSSProperties} />)}
          {full && each(6).map((i) => <i key={i} className="bubble" style={{ "--i": i } as CSSProperties} />)}
        </div>
      );
    case "riot":
      // Two cymbal crashes and the confetti cannon.
      return (
        <div className="fx fx-riot-confetti" data-variant={variant}>
          {full && <><Burst className="crash a" /><Burst className="crash b" /></>}
          {CONFETTI.slice(0, full ? 16 : 8).map(([x, y, r], i) => (
            <i key={i} className="conf" data-tone={i % 4} style={{ "--x": x, "--y": y, "--r": r, "--i": i } as CSSProperties} />
          ))}
        </div>
      );
    case "zip":
      // The flag waves, and a comet laps the banner: under it, round the
      // back, and under it again.
      return (
        <div className="fx fx-zip-lap" data-variant={variant}>
          {full && <i className="flag" />}
          <Comet className="lap near" />
          {full && <Comet className="lap far" />}
          {each(3).map((i) => <svg key={i} className="glint" viewBox="-20 -20 40 40" style={{ "--i": i } as CSSProperties}><path d={GLINT} /></svg>)}
        </div>
      );
    case "jinx":
      // Three cards land face down on the edge; every one turns up the joker.
      return (
        <div className="fx fx-jinx-called" data-variant={variant}>
          {each(full ? 3 : 2).map((i) => (
            <i key={i} className="flip" style={{ "--i": i } as CSSProperties}>
              <i className="side down"><CardBack /></i>
              <Joker className="side up" />
            </i>
          ))}
        </div>
      );
    case "ghost":
      // The lamp's glow, moths coming to it, and the hush: rings that close
      // in to nothing.
      return (
        <div className="fx fx-ghost-hush" data-variant={variant}>
          <i className="glow" />
          {full && each(3).map((i) => <i key={i} className="hush" style={{ "--i": i } as CSSProperties} />)}
          {each(full ? 3 : 2).map((i) => (
            <svg key={i} className="moth" viewBox="0 0 40 30" style={{ "--i": i } as CSSProperties}><path d={MOTH} /></svg>
          ))}
          {MOTES.slice(0, full ? 7 : 4).map(([x, y], i) => <i key={i} className="mote" style={{ "--x": x, "--y": y, "--i": i } as CSSProperties} />)}
        </div>
      );
    case "monarch":
      // Three boxes ticked off, and the other king, stood on the edge,
      // goes over.
      return (
        <div className="fx fx-monarch-plan" data-variant={variant}>
          {full && <i className="floor" />}
          <Piece kind="king" className="fallen" />
          {each(3).map((i) => (
            <svg key={i} className="tick" viewBox="0 0 30 30" style={{ "--i": i } as CSSProperties}>
              <rect x="2" y="2" width="26" height="26" rx="3" /><path d="M7 15l6 6L24 7" />
            </svg>
          ))}
        </div>
      );
    case "gremlin":
      // Another win scratched on the tally, and the stray chips hopping
      // back onto the pile.
      return (
        <div className="fx fx-gremlin-mine" data-variant={variant}>
          <svg className="tally" viewBox="0 0 100 60">
            {TALLY.map((d, i) => <path key={i} d={d} style={{ "--i": i } as CSSProperties} />)}
            <path className="strike" d={TALLY_STRIKE} style={{ "--i": 4 } as CSSProperties} />
          </svg>
          {each(full ? 3 : 2).map((i) => <i key={i} className="wchip" data-tone={i % 3} style={{ "--i": i } as CSSProperties} />)}
          {full && <svg className="doodle star" viewBox="0 0 40 40"><path d={STAR} /></svg>}
        </div>
      );
    case "tycoon":
      return <TycoonFx kind="win" variant={variant} />;
    case "kraken":
      return <KrakenFx kind="win" variant={variant} />;
  }
}

export function CharacterFx({ character, kind, variant }: { character: CharacterId; kind: AbilityKind; variant: AbilityVariant }) {
  const TAPE = useT().motion.tape;
  if (kind === "win") return <WinFx character={character} variant={variant} />;
  if (character === "tycoon") return <TycoonFx kind={kind} variant={variant} />;
  if (character === "kraken") return <KrakenFx kind={kind} variant={variant} />;
  if (character === "ace") {
    if (kind === "skill") {
      return (
        <div className="fx fx-ace-cut">
          <FlyCard rank="A" suit="s" i={0} />
          <svg className="cut-line" viewBox="0 0 200 20" preserveAspectRatio="none">
            <path d="M0 12C60 9 130 7 200 2 136 10 66 13 0 14Z" />
          </svg>
        </div>
      );
    }
    const cards = variant === "full" ? STORM : STORM.slice(0, 4);
    return (
      <div className="fx fx-ace-storm">
        <Burst className="snap" />
        {cards.map(([rank, suit], i) => <FlyCard key={i} rank={rank} suit={suit} i={i} />)}
      </div>
    );
  }
  if (character === "shark") {
    if (kind === "skill") {
      return (
        <div className="fx fx-shark-cut">
          <svg className="wake" viewBox="0 0 200 40" preserveAspectRatio="none">
            <path d="M0 30C50 27 110 22 168 14 180 12 190 12 196 14 186 20 170 25 150 28 100 34 48 34 0 30Z" />
          </svg>
          <svg className="fin" viewBox="0 0 60 50"><path d="M4 48C14 30 24 12 46 2 40 18 42 34 56 48Z" /></svg>
          <svg className="slash" viewBox="0 0 200 30" preserveAspectRatio="none">
            <path d="M0 24C70 18 140 10 200 1 150 12 80 22 0 27Z" />
          </svg>
        </div>
      );
    }
    return (
      <div className="fx fx-shark-flood" data-variant={variant}>
        <svg className="surge" viewBox="0 0 200 60" preserveAspectRatio="none">
          <path d="M0 22C20 10 34 30 54 18S88 4 106 18 142 30 160 14 188 8 200 16V60H0Z" />
        </svg>
        {variant === "full" && (
          <>
            <svg className="shadow" viewBox="0 0 200 40"><path d="M8 20C30 6 60 10 74 16 82 6 92 4 100 14 130 8 170 12 196 20 170 28 130 32 100 26 92 36 82 34 74 24 60 30 30 34 8 20Z" /></svg>
            <svg className="jaws top" viewBox="0 0 200 20" preserveAspectRatio="none"><path d="M0 0H200V4L190 18 180 4 170 18 160 4 150 18 140 4 130 18 120 4 110 18 100 4 90 18 80 4 70 18 60 4 50 18 40 4 30 18 20 4 10 18 0 4Z" /></svg>
            <svg className="jaws bottom" viewBox="0 0 200 20" preserveAspectRatio="none"><path d="M0 20H200V16L190 2 180 16 170 2 160 16 150 2 140 16 130 2 120 16 110 2 100 16 90 2 80 16 70 2 60 16 50 2 40 16 30 2 20 16 10 2 0 16Z" /></svg>
          </>
        )}
      </div>
    );
  }
  if (character === "riot") {
    if (kind === "skill") {
      return (
        <div className="fx fx-riot-tag">
          <svg className="tag" viewBox="0 0 200 50" preserveAspectRatio="none">
            <path className="halo" d={TAG} vectorEffect="non-scaling-stroke" />
            <path className="edge" d={TAG} vectorEffect="non-scaling-stroke" />
            <path className="paint" d={TAG} vectorEffect="non-scaling-stroke" />
          </svg>
          {TAG_DRIPS.map(([x, y, h], i) => <i key={i} className="drip" style={{ "--x": x, "--y": y, "--h": h, "--i": i } as CSSProperties} />)}
          <svg className="can" viewBox="0 0 30 50">
            <circle className="mist" cx="3" cy="47" r="5" />
            <path className="nozzle" d="M9 9h6v5H9Z" />
            <path className="cap" d="M7 14C8 10 22 10 23 14Z" />
            <rect className="body" x="6" y="14" width="18" height="34" rx="4" />
            <path className="label" d="M6 24h18v12H6Z" />
            <path className="mark" d={BOLT} transform="translate(11 25) scale(.3)" />
          </svg>
        </div>
      );
    }
    const scraps = variant === "full" ? 7 : 4;
    return (
      <>
        <div className="fx fx-riot-tear" data-variant={variant}>
          <Burst className="punch" />
          <svg className="bolt a" viewBox="0 0 24 40"><path d={BOLT} /></svg>
          <svg className="bolt b" viewBox="0 0 24 40"><path d={BOLT} /></svg>
          {Array.from({ length: scraps }, (_, i) => <i key={i} className="scrap" data-tone={i % 3 === 1 ? "print" : undefined} style={{ "--i": i } as CSSProperties} />)}
        </div>
        {variant === "full" && (
          <div className="fx fx-riot-poster">
            <i className="half l" />
            <i className="half r" />
          </div>
        )}
      </>
    );
  }
  if (character === "jinx") {
    if (kind === "skill") {
      return (
        <div className="fx fx-jinx-shuffle">
          {SCATTER.map(([x, y, r], i) => (
            <i key={i} className="jcard" style={{ "--x": x, "--y": y, "--r": r, "--i": i } as CSSProperties}><CardBack /></i>
          ))}
          <Joker className="joker" />
        </div>
      );
    }
    return (
      <div className="fx fx-jinx-trick" data-variant={variant}>
        {variant === "full" && <><i className="gutter a" /><i className="gutter b" /></>}
        {[0, 1, 2].map((i) => <i key={i} className={`shell s${i}`} style={{ "--i": i } as CSSProperties}><CardBack /></i>)}
        <Joker className="joker" />
        <i className="tongue" />
      </div>
    );
  }
  if (character === "ghost") {
    if (kind === "skill") {
      return (
        <div className="fx fx-ghost-veil">
          <svg className="shade" viewBox="0 0 200 100" preserveAspectRatio="none"><path d={WING} /></svg>
          {MOTES.map(([x, y], i) => <i key={i} className="mote" style={{ "--x": x, "--y": y, "--i": i } as CSSProperties} />)}
        </div>
      );
    }
    const puffs = variant === "full" ? 6 : 3;
    return (
      <div className="fx fx-ghost-lamp" data-variant={variant}>
        {Array.from({ length: puffs }, (_, i) => <i key={i} className="puff" style={{ "--i": i } as CSSProperties} />)}
      </div>
    );
  }
  if (character === "monarch") {
    if (kind === "skill") {
      return (
        <div className="fx fx-monarch-gambit">
          <i className="board">
            {Array.from({ length: 8 }, (_, i) => <i key={i} className="rank" style={{ "--i": i } as CSSProperties} />)}
            <i className="rule r0" /><i className="rule r1" /><i className="rule r2" /><i className="rule r3" />
            <i className="diag" />
            <i className="ring" />
            <Piece kind="knight" className="knight" />
          </i>
        </div>
      );
    }
    return (
      <div className="fx fx-monarch-mate" data-variant={variant}>
        {variant === "full" && (
          <svg className="crest" viewBox="0 0 200 120">
            <path className="under" d={ANTLER} /><path className="under" d={ANTLER} transform="matrix(-1 0 0 1 200 0)" />
            <path d={ANTLER} /><path d={ANTLER} transform="matrix(-1 0 0 1 200 0)" />
          </svg>
        )}
        <i className="floor" />
        {(["rook", "pawn", "knight"] as const).map((k, i) => <Piece key={k} kind={k} className="piece" style={{ "--i": i } as CSSProperties} />)}
        <Piece kind="king" className="king" />
        {variant === "full" && <svg className="glint" viewBox="-50 -50 100 100"><path d="M0 -48L8 -8 48 0 8 8 0 48 -8 8 -48 0 -8 -8Z" /></svg>}
      </div>
    );
  }
  if (character === "gremlin") {
    if (kind === "skill") {
      return (
        <div className="fx fx-gremlin-scratch">
          <svg className="rip" viewBox="0 0 200 100" preserveAspectRatio="none">
            {CLAW.map((d, i) => <path key={i} d={d} style={{ "--i": i } as CSSProperties} />)}
          </svg>
          <svg className="doodle star" viewBox="0 0 40 40" style={{ "--i": 0 } as CSSProperties}><path d={STAR} /></svg>
          <svg className="doodle spiral" viewBox="0 0 40 40" style={{ "--i": 1 } as CSSProperties}><path d={SPIRAL} /></svg>
          <svg className="doodle tache" viewBox="0 0 40 20" style={{ "--i": 2 } as CSSProperties}><path d={TACHE} /></svg>
        </div>
      );
    }
    return (
      <div className="fx fx-gremlin-seams" data-variant={variant}>
        <svg className="claws" viewBox="0 0 200 100" preserveAspectRatio="none">
          {CLAW.map((d, i) => <path key={i} d={d} style={{ "--i": i } as CSSProperties} />)}
        </svg>
        {variant === "full" && <i className="bulge" />}
        {Array.from({ length: 12 }, (_, i) => <i key={i} className="stitch" style={{ "--i": i } as CSSProperties} />)}
        {variant === "full" && (
          <>
            {THREADS.map((a, i) => (
              <svg key={i} className="thread" viewBox="0 0 60 20" style={{ "--a": a, "--i": i } as CSSProperties}><path d={THREAD} /></svg>
            ))}
            <SafeImg className="face f1" src="/characters/gremlin/head.svg" />
            <SafeImg className="face f2" src="/characters/gremlin/head-win.svg" />
            <i className="restitch" />
          </>
        )}
      </div>
    );
  }
  if (character === "zip") {
    if (kind === "skill") {
      return (
        <div className="fx fx-zip-dash">
          {["34cqh", "48cqh", "66cqh", "78cqh"].map((y, i) => <i key={i} className="line" style={{ "--y": y, "--i": i } as CSSProperties} />)}
          <Comet className="comet" />
        </div>
      );
    }
    const runners = variant === "full" ? RUNNERS : RUNNERS.slice(-1);
    return (
      <div className="fx fx-zip-finish" data-variant={variant}>
        {variant === "full" && <i className="strip" />}
        {runners.map((r, i) => (
          <Comet key={i} className="runner" style={{ "--s": r.s, "--y": r.y, "--t": r.t, "--i": i } as CSSProperties} />
        ))}
        <i className="tape l">{TAPE}</i>
        <i className="tape r">{TAPE}</i>
        {variant === "full" && <i className="shot"><b /><b /><b /><b /></i>}
      </div>
    );
  }
  return null;
}
