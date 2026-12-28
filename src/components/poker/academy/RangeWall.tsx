"use client";

import { OPENING, openingShare } from "@/lib/academyCharts";
import { useAcademyText } from "@/lib/i18n/academy";
import { handName } from "../assist/RangeGrid";
import { pct } from "./explain";

/** The Academy's wall: every starting hand there is, with the ones worth
 * raising first to act lit up. It's the coach's own book, for the table
 * that's being set. */
export function RangeWall({ players, stack, plain }: { players: number; stack: number | null; plain?: boolean }) {
  const a = useAcademyText(), chart = OPENING[players][stack ?? 100];
  return (
    <figure className="range-wall" data-plain={plain || undefined}>
      <div aria-hidden>{Array.from(chart, (digit, i) => <i key={i} style={{ "--w": Number(digit) / 9, "--at": (i % 13) + Math.floor(i / 13) } as React.CSSProperties}>{handName(i)}</i>)}</div>
      {!plain && <figcaption aria-live="polite">{a.page.wall(players, pct(openingShare(chart)))}</figcaption>}
    </figure>
  );
}
