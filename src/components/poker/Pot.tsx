"use client";

import { useState } from "react";
import { formatChips } from "@/lib/format";
import type { SidePot } from "@/lib/types";
import { PokerChip } from "./PokerChip";

interface PotProps {
  pots: SidePot[];
  liveTotal: number;
  /** Chips returned because no one could match them — shown apart from the
   * pot, never as a side pot. */
  uncalled?: { playerName: string; amount: number } | null;
}

export function Pot({ pots, liveTotal, uncalled }: PotProps) {
  const total = pots.length > 0 ? pots.reduce((s, p) => s + p.amount, 0) : liveTotal;

  // Show the exact total immediately. Only the chip stack reacts, so
  // counting up never reflows the fitted board or shows an interim price.
  const [initialTotal] = useState(total);
  const [changed, setChanged] = useState(false);
  if (!changed && total !== initialTotal) setChanged(true);

  if (total <= 0) return null;

  return (
    <div className="pot-display flex flex-col items-center gap-0.5">
      <span className="text-[11px] font-medium uppercase tracking-[0.2em] text-[var(--text-secondary)]">Pot</span>
      <span
        key={total}
        className="pot-count flex items-center gap-3 text-3xl font-bold tabular-nums sm:text-4xl"
      >
        <span data-bump={changed} className="pot-chips" aria-hidden>
          <PokerChip size={25} denomination={25} />
          <PokerChip size={25} denomination={100} />
          <PokerChip size={25} denomination={1000} />
        </span>
        {formatChips(total)}
      </span>
      {uncalled && uncalled.amount > 0 && (
        <span className="mt-1 text-[10px] font-medium text-[var(--accent-lime)]" data-testid="uncalled-bet">
          Uncalled {formatChips(uncalled.amount)} returned to {uncalled.playerName}
        </span>
      )}
      {pots.length > 1 && (
        <div className="mt-1 flex gap-2 text-[10px] text-[var(--text-secondary)]">
          {pots.map((p, i) => (
            <span key={p.id}>
              {i === 0 ? "Main" : `Side ${i}`} {formatChips(p.amount)}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
