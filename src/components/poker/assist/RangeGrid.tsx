"use client";

import { useState } from "react";
import { useT } from "@/lib/i18n/LanguageProvider";
import "./range-grid.css";

const RANKS = "AKQJT98765432";
/** Pairs run corner to corner, suited hands above, the rest below. */
export function handName(i: number): string {
  const row = Math.floor(i / 13), col = i % 13;
  return row === col ? RANKS[row] + RANKS[row] : col > row ? `${RANKS[row]}${RANKS[col]}s` : `${RANKS[col]}${RANKS[row]}o`;
}

/** What someone might hold, as the 169 kinds of starting hand: the brighter,
 * the likelier. `rest`: what to say while none's picked out. */
export function RangeGrid({ grid, rest }: { grid: number[]; rest: string }) {
  const { cell } = useT().assist;
  const [at, setAt] = useState<number | null>(null);
  const w = at === null ? 0 : grid[at];
  return (
    <>
      <div className="range-grid" data-testid="range-grid" onPointerLeave={() => setAt(null)}>
        {grid.map((v, i) => (
          <i
            key={i} style={{ "--w": v < 0.02 ? 0 : 0.12 + v * 0.88 } as React.CSSProperties} data-at={at === i || undefined}
            onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)}
          >{i % 14 === 0 ? RANKS[i / 14] : ""}</i>
        ))}
      </div>
      <p className="range-read">
        {at === null ? rest : <><b>{handName(at)}</b> {w >= 0.6 ? cell.likely : w >= 0.2 ? cell.possible : w >= 0.02 ? cell.rare : cell.none}</>}
      </p>
    </>
  );
}
