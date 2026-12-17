"use client";

import { PlayingCard } from "./PlayingCard";
import { formatSignedChips } from "@/lib/format";
import { describeMadeHand } from "@/lib/madeHand";
import { cn } from "@/lib/utils";
import type { HandHistoryEntry, HandPhase } from "@/lib/types";

function timeAgo(ts: number): string {
  const seconds = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (seconds < 5) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ago`;
}

const FOLDED_ON: Partial<Record<HandPhase, string>> = {
  preflop: "Folded preflop",
  flop: "Folded on the flop",
  turn: "Folded on the turn",
  river: "Folded on the river",
};

/** How the hand ended for this player, in a few words. */
function outcome(entry: HandHistoryEntry): string | null {
  if (!entry.wasInHand) return (entry.foldedOn && FOLDED_ON[entry.foldedOn]) || "Folded";
  const board = entry.boards?.[0] ?? [];
  if (entry.showdown && board.length >= 3) return describeMadeHand(entry.holeCards, board);
  return entry.netChange > 0 ? "Took it down" : null;
}

export function HandHistoryPanel({ entries }: { entries: HandHistoryEntry[] }) {
  const recent = [...entries].reverse().slice(0, 12);

  return (
    <div className="flex flex-col gap-2">
      <h3 className="px-1 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
        Hand History
      </h3>
      {recent.length === 0 ? (
        <p className="px-1 text-xs text-[var(--text-secondary)]">No hands played yet.</p>
      ) : (
        <div className="flex flex-col gap-1">
          {recent.map((entry, i) => {
            const said = outcome(entry);
            const boards = entry.boards ?? [];
            return (
              <div
                key={`${entry.handNumber}-${i}`}
                data-testid="hand-history-entry"
                className="flex flex-col gap-1.5 rounded-lg border border-white/5 bg-black/20 px-2 py-2 hover:bg-white/[0.04]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex shrink-0 items-center gap-1">
                    {entry.holeCards.length > 0 ? (
                      entry.holeCards.map((card, ci) => <PlayingCard key={ci} card={card} size="xs" instant />)
                    ) : (
                      <span className="text-[10px] text-[var(--text-secondary)]">Sat out</span>
                    )}
                  </div>
                  {said && (
                    <span
                      className="line-clamp-2 min-w-0 flex-1 text-[10px] leading-tight text-[var(--text-primary)]"
                      data-testid="hand-history-outcome"
                      title={said}
                    >
                      {said}
                    </span>
                  )}
                  <div className="flex shrink-0 flex-col items-end">
                    <span
                      className={cn(
                        "text-xs font-bold tabular-nums",
                        entry.netChange > 0
                          ? "text-[var(--positive)]"
                          : entry.netChange < 0
                            ? "text-[var(--danger)]"
                            : "text-[var(--text-secondary)]"
                      )}
                    >
                      {formatSignedChips(entry.netChange)}
                    </span>
                    <span className="text-[9px] text-[var(--text-secondary)]">#{entry.handNumber} · {timeAgo(entry.createdAt)}</span>
                  </div>
                </div>
                {boards.map((board, bi) => (
                  <div
                    key={bi}
                    className="flex items-center gap-0.5"
                    data-testid="hand-history-board"
                    aria-label={boards.length > 1 ? `Board, run ${bi + 1}` : "Board"}
                  >
                    {boards.length > 1 && (
                      <span className="mr-1 w-6 text-[9px] font-semibold text-[var(--text-secondary)]">R{bi + 1}</span>
                    )}
                    {board.map((card, ci) => (
                      <PlayingCard key={ci} card={card} size="xs" instant />
                    ))}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
