"use client";

import { PlayingCard } from "./PlayingCard";
import { exactIfShort, shortSignedChips } from "@/lib/format";
import { describeMadeHand } from "@/lib/madeHand";
import { cn } from "@/lib/utils";
import type { HandHistoryEntry } from "@/lib/types";
import { useT } from "@/lib/i18n/LanguageProvider";
import type { Dict } from "@/lib/i18n";

function timeAgo(ts: number, t: Dict): string {
  const seconds = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (seconds < 5) return t.history.justNow;
  if (seconds < 60) return t.history.secondsAgo(seconds);
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return t.history.minutesAgo(minutes);
  return t.history.hoursAgo(Math.floor(minutes / 60));
}

/** How the hand ended for this player, in a few words. */
function outcome(entry: HandHistoryEntry, t: Dict): string | null {
  if (!entry.wasInHand) return (entry.foldedOn && t.history.foldedOn[entry.foldedOn]) || t.history.folded;
  const board = entry.boards?.[0] ?? [];
  if (entry.showdown && board.length >= 3) return describeMadeHand(entry.holeCards, board, { words: t.hands });
  return entry.netChange > 0 ? t.history.tookIt : null;
}

export function HandHistoryPanel({ entries }: { entries: HandHistoryEntry[] }) {
  const t = useT();
  const recent = [...entries].reverse().slice(0, 12);
  const net = recent.reduce((sum, e) => sum + e.netChange, 0);

  return (
    <div className="flex flex-col gap-2">
      <h3 className="px-1 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
        {t.history.title}
      </h3>
      {recent.length > 1 && (
        // How it's been going: one mark a hand, oldest first, and the sum.
        <div className="history-run" data-testid="history-run" data-net={net}>
          <span className="history-run-label">{t.history.lastHands(recent.length)}</span>
          <span className="history-marks" aria-hidden>
            {[...recent].reverse().map((e, i) => <i key={i} data-went={e.netChange > 0 ? "up" : e.netChange < 0 ? "down" : "level"} />)}
          </span>
          <strong data-went={net > 0 ? "up" : net < 0 ? "down" : "level"} title={exactIfShort(net)}>{shortSignedChips(net)}</strong>
        </div>
      )}
      {recent.length === 0 ? (
        <p className="px-1 text-xs text-[var(--text-secondary)]">{t.history.empty}</p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {recent.map((entry, i) => {
            const said = outcome(entry, t);
            const boards = entry.boards ?? [];
            return (
              <div
                key={`${entry.handNumber}-${i}`}
                data-testid="hand-history-entry"
                data-went={entry.netChange > 0 ? "up" : entry.netChange < 0 ? "down" : "level"}
                className="history-row flex flex-col gap-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex shrink-0 items-center gap-1">
                    {entry.holeCards.length > 0 ? (
                      entry.holeCards.map((card, ci) => <PlayingCard key={ci} card={card} size="xs" instant />)
                    ) : (
                      <span className="text-[11px] text-[var(--text-secondary)]">{t.history.satOut}</span>
                    )}
                  </div>
                  {said && (
                    <span
                      className="min-w-0 flex-1 wrap-anywhere text-[11px] leading-tight text-[var(--text-primary)]"
                      data-testid="hand-history-outcome"
                      title={said}
                    >
                      {said}
                    </span>
                  )}
                  <div className="flex shrink-0 flex-col items-end">
                    <span
                      title={exactIfShort(entry.netChange)}
                      className={cn(
                        "text-sm font-bold tabular-nums",
                        entry.netChange > 0
                          ? "text-[var(--positive)]"
                          : entry.netChange < 0
                            ? "text-[var(--danger)]"
                            : "text-[var(--text-secondary)]"
                      )}
                    >
                      {shortSignedChips(entry.netChange)}
                    </span>
                    <span className="text-[10px] text-[var(--text-secondary)]">#{entry.handNumber} · {timeAgo(entry.createdAt, t)}</span>
                  </div>
                </div>
                {boards.map((board, bi) => (
                  <div
                    key={bi}
                    className="flex items-center gap-0.5"
                    data-testid="hand-history-board"
                    aria-label={boards.length > 1 ? t.history.boardRun(bi + 1) : t.history.board}
                  >
                    {boards.length > 1 && (
                      <span className="mr-1 w-6 text-[10px] font-semibold text-[var(--text-secondary)]">{t.dock.runTag(bi + 1)}</span>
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
