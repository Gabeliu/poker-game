"use client";

import type { CSSProperties } from "react";
import type { AbilityKind, AbilityVariant } from "@/lib/abilityDirector";
import { SafeImg } from "../SafeImg";

/**
 * The Kraken, who has to be won (lib/entitlements.ts): an octopus captain
 * from under the Back Room's floor. The banner is water, lit from above:
 *  - Ink cloud: one blot spreads until the water's black, and the name
 *    floats up out of it with the bubbles.
 *  - All hands on deck: arms come up over the near edge, one after another,
 *    and all land at once; whatever chips are lying about jump.
 *  - Clean sweep: one long arm reaches out along the bottom, hooks the
 *    chips and drags the lot home.
 * The clock is everyone's (ABILITY_BEAT_MS). Styles in app/kraken.css.
 */

/** The arms over the side: where each stands along the edge (% of the
 * panel's width), how tall (% of its height), which way it bends, and its
 * turn. The first three do for a small panel. */
const ARMS = [
  { x: 50, h: 62, flip: 1, n: 1 },
  { x: 72, h: 74, flip: -1, n: 0 },
  { x: 90, h: 66, flip: 1, n: 2 },
  { x: 61, h: 50, flip: -1, n: 3 },
  { x: 82, h: 54, flip: 1, n: 4 },
];

const each = (n: number) => Array.from({ length: n }, (_, i) => i);

export function KrakenFx({ kind, variant }: { kind: AbilityKind; variant: AbilityVariant }) {
  const full = variant === "full";
  if (kind === "skill") {
    return (
      <div className="fx fx-kraken-ink" data-variant={variant}>
        <span className="water">
          <SafeImg className="blot" src="/characters/kraken/ink.svg" />
          <SafeImg className="blot late" src="/characters/kraken/ink.svg" />
          {each(full ? 7 : 4).map((i) => <i key={i} className="bubble" style={{ "--i": i, "--k": (i * 3) % 5, "--x": `${40 + ((i * 23) % 56)}cqw` } as CSSProperties} />)}
        </span>
        {each(full ? 5 : 3).map((i) => <i key={i} className="drop" style={{ "--i": i, "--k": (i * 2) % 3 } as CSSProperties} />)}
      </div>
    );
  }
  if (kind === "ultimate") {
    return (
      <div className="fx fx-kraken-hands" data-variant={variant}>
        {(full ? ARMS : ARMS.slice(0, 3)).map((a, i) => (
          <span key={i} className="arm" style={{ "--x": `${a.x}cqw`, "--h": `${a.h}cqh`, "--f": a.flip, "--n": a.n } as CSSProperties}>
            <SafeImg src="/characters/kraken/arm.svg" />
          </span>
        ))}
        {each(full ? 5 : 3).map((i) => <i key={i} className="wchip" data-tone={i % 3} style={{ "--i": i, "--k": (i * 7) % 4 } as CSSProperties} />)}
      </div>
    );
  }
  return (
    <div className="fx fx-kraken-sweep" data-variant={variant}>
      <span className="reach">
        <SafeImg src="/characters/kraken/sweep.svg" />
        {each(full ? 5 : 3).map((i) => <i key={i} className="wchip" data-tone={i % 3} style={{ "--k": i % 3, "--row": Math.floor(i / 3) } as CSSProperties} />)}
      </span>
    </div>
  );
}

/** The name for a move, in a ship's-log blackletter: each letter bobs up on
 * its own and rides the swell for as long as the name's there. */
export function KrakenLetters({ text }: { text: string }) {
  let n = 0;
  return (
    <strong className="letters letters-kraken" aria-label={text} style={{ "--chars": text.length } as CSSProperties}>
      {text.split(" ").map((word, w) => (
        <span className="word" key={w}>
          {[...word].map((ch) => {
            const i = n++;
            return <i key={i} style={{ "--i": i } as CSSProperties}>{ch}</i>;
          })}
        </span>
      ))}
    </strong>
  );
}
