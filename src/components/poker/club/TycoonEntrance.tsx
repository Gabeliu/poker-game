"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { cn } from "@/lib/utils";
import { characterFontVars } from "@/lib/characterFonts";
import { SafeImg } from "../SafeImg";
import { findClearSpot } from "./clearSpot";
import { seeded } from "./seeded";

/** How long the owner's entrance is on screen (ms); the CSS (tycoon.css) and
 * its sound (tycoon-entrance.mp3) run on the same clock. */
export const TYCOON_MS = 4600;

/**
 * "The house is in": how Tycoon comes into a room. The lights drop, two
 * red palace doors slam shut across it, a seam of gold light runs down
 * between them, and they swing open on the dragon, with gold leaf falling
 * and the line struck underneath. Decorative: TableOverlay's layer takes no
 * input.
 *
 * Built like Cindy's (Fairy.tsx): with cards out (`busy`) it's a small plate
 * along the top edge instead, wherever there it covers no cards, chips or
 * names; and if the cards come out while the big one is up, it bows out.
 */
export function TycoonEntrance({ seed, line, vip, busy = false }: { seed: string; line: string; vip?: string; busy?: boolean }) {
  const [small] = useState(busy);
  const scene = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = scene.current;
    const stage = el?.closest<HTMLElement>(".table-stage");
    if (small && el && stage) findClearSpot(el, stage, ["full", "short"], ["middle", "left", "right", "low"], 2, ".dare-ticket");
  }, [small]);
  return (
    <div className={cn("vip-entrance ty-entrance", characterFontVars, small && "is-small", busy && !small && "is-away")} data-vip={vip} data-entrance="tycoon" data-testid="vip-entrance">
      {!small && <i className="ty-dark" />}
      <div ref={scene} className="ty-scene">
        {small ? <SafeImg className="ty-face" src="/characters/tycoon/head.svg" /> : (
          <div className="ty-gate">
            <i className="ty-light" />
            <i className="ty-beams" />
            <div className="ty-doors">
              <Door side="l" />
              <Door side="r" />
            </div>
            <i className="ty-seam" />
            <SafeImg className="ty-owner" src="/characters/tycoon/portrait.svg" />
          </div>
        )}
        <div className="ty-line ty-slab">
          <b data-word={line}><span>{line}</span></b>
        </div>
      </div>
      <GoldLeaf seed={seed} n={small ? 10 : 26} />
    </div>
  );
}

/** One leaf of the gate (the owner's own game uses it too:
 * backroom/Boss.tsx): nine rows of gold studs, as a palace door has. */
export function Door({ side }: { side: "l" | "r" }) {
  return (
    <div className={`ty-door ${side}`}>
      <i className="ty-studs" />
      <svg className="ty-knocker" viewBox="0 0 40 52">
        <circle cx="20" cy="17" r="15" fill="#f6c445" stroke="#1a0406" strokeWidth="2.500" />
        <circle cx="20" cy="17" r="8.500" fill="#c0761a" stroke="#1a0406" strokeWidth="1.500" />
        <path d="M16 14l4 3 4-3M15 20c3 3 7 3 10 0" fill="none" stroke="#1a0406" strokeWidth="1.800" strokeLinecap="round" />
        <circle cx="20" cy="34" r="12" fill="none" stroke="#1a0406" strokeWidth="6.500" />
        <circle cx="20" cy="34" r="12" fill="none" stroke="#ffdf86" strokeWidth="3" />
      </svg>
    </div>
  );
}

/** Gold leaf coming down over the whole stage. */
export function GoldLeaf({ seed, n }: { seed: string; n: number }) {
  const [flakes] = useState(() => {
    const rnd = seeded(seed);
    return Array.from({ length: n }, () => ({
      "--x": `${rnd() * 100}%`, "--d": `${1200 + rnd() * 1500}ms`, "--t": `${1500 + rnd() * 1000}ms`,
      "--rot": `${(rnd() - 0.5) * 700}deg`, "--sway": `${(rnd() - 0.5) * 80}px`, "--s": 0.6 + rnd() * 0.8,
    }) as CSSProperties);
  });
  return <div className="ty-leaves">{flakes.map((style, i) => <i key={i} style={style} />)}</div>;
}
