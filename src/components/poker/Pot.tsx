"use client";

import { useState } from "react";
import { BIG_POT_BLINDS } from "@/lib/club";
import { exactIfShort, shortChips } from "@/lib/format";
import { useT } from "@/lib/i18n/LanguageProvider";
import type { SidePot } from "@/lib/types";

/** The pot as physical chips: up to three towers — coral thousands, lime
 * hundreds, cream twenty-fives — each as tall as that part of the total
 * (capped so a huge pot stays on the table). Decorative, but it reads the
 * same way the number does: a bigger pot is a taller pile. */
function potTowers(total: number): { tone: string; count: number }[] {
  const thousands = Math.floor(total / 1000);
  const hundreds = Math.floor((total % 1000) / 100);
  const rest = Math.ceil((total % 100) / 25);
  return [
    { tone: "coral", count: Math.min(9, thousands) },
    { tone: "lime", count: Math.min(9, hundreds) },
    { tone: "cream", count: Math.min(4, rest) },
  ].filter((t) => t.count > 0);
}

/** Where a pot gets a bigger name, in big blinds. ("Big" is what Monarch's
 * mission asks for.) */
const HUGE_POT_BLINDS = 100;

interface PotProps {
  pots: SidePot[];
  liveTotal: number;
  bigBlind: number;
  /** Chips returned because no one could match them — shown apart from the
   * pot, never as a side pot. */
  uncalled?: { playerName: string; amount: number } | null;
}

export function Pot({ pots, liveTotal, bigBlind, uncalled }: PotProps) {
  const t = useT();
  const total = pots.length > 0 ? pots.reduce((s, p) => s + p.amount, 0) : liveTotal;

  // Show the new total immediately. Only the chip stack reacts, so
  // counting up never reflows the fitted board or shows an interim price.
  const [initialTotal] = useState(total);
  const [changed, setChanged] = useState(false);
  if (!changed && total !== initialTotal) setChanged(true);

  if (total <= 0) return null;
  const tier = total >= HUGE_POT_BLINDS * bigBlind ? "huge" : total >= BIG_POT_BLINDS * bigBlind ? "big" : undefined;

  return (
    <div className="pot-display flex flex-col items-center gap-0.5" data-tier={tier}>
      <span key={tier} className="pot-label">{tier === "huge" ? t.table.hugePot : tier === "big" ? t.table.bigPot : t.table.totalPot}</span>
      <span
        key={total}
        title={exactIfShort(total)}
        className="pot-count flex items-center gap-3 text-3xl font-bold tabular-nums sm:text-4xl"
      >
        <span data-bump={changed} className="pot-chips" aria-hidden>
          {potTowers(total).map((tower, i) => (
            <span
              key={tower.tone}
              className="chip-tower"
              data-tone={tower.tone}
              style={{ "--n": tower.count, "--i": i } as React.CSSProperties}
            />
          ))}
        </span>
        {shortChips(total)}
      </span>
      {uncalled && uncalled.amount > 0 && (
        <span className="pot-note" data-testid="uncalled-bet">
          {t.table.uncalled(shortChips(uncalled.amount), uncalled.playerName)}
        </span>
      )}
      {pots.length > 1 && (
        <div className="pot-note flex gap-2">
          {pots.map((p, i) => (
            <span key={p.id}>
              {i === 0 ? t.table.mainPot : t.table.sidePot(i)} {shortChips(p.amount)}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
