"use client";

import { PlayerAvatar } from "./PlayerAvatar";
import { SeatName } from "./SeatName";
import { exactIfShort, shortChips } from "@/lib/format";
import { fateLine, seatFate } from "./SeatChanges";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n/LanguageProvider";
import type { Dict } from "@/lib/i18n";
import type { PublicPlayer } from "@/lib/types";

/** One line on where a player stands. During a hand that includes whether
 * they're still in it — the list used to say "Ready" next to someone who had
 * folded, or who was all-in with nothing left. */
function statusFor(p: PublicPlayer, handInProgress: boolean, t: Dict): string {
  const s = t.players;
  if (p.connectionStatus === "disconnected") return s.offline;
  if (handInProgress && p.handStatus === "all-in") return s.allIn;
  if (handInProgress && p.handStatus === "folded") return s.folded;
  if (p.sittingOut) return s.sittingOut;
  if (!p.hasBoughtIn) return s.awaitingBuyIn;
  if (p.chips <= 0 && p.handStatus !== "all-in" && p.handStatus !== "active") return s.outOfChips;
  if (handInProgress) return p.handStatus === "active" ? s.inHand : s.waitingNext;
  return s.ready;
}

export function PlayerListPanel({
  players,
  meId,
  handInProgress = false,
}: {
  players: PublicPlayer[];
  meId: string | null;
  handInProgress?: boolean;
}) {
  const t = useT();
  const sorted = [...players].sort((a, b) => (a.seat ?? 99) - (b.seat ?? 99));

  return (
    <div className="flex flex-col gap-2">
      <h3 className="px-1 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
        {t.players.title} <span className="text-[var(--text-secondary)]/60">{players.length}</span>
      </h3>
      <div className="flex flex-col gap-1">
        {sorted.map((p) => {
          const fate = seatFate(p);
          return (
          <div
            key={p.id}
            className={cn(
              "flex items-center gap-2 rounded-lg px-1.5 py-1.5",
              // Inset: the sidebar scrolls, and a scroll area clips anything drawn
              // outside its children — an outer ring lost its left and right edges.
              p.id === meId && "bg-[var(--accent-lime)]/8 ring-1 ring-inset ring-[var(--accent-lime)]/25"
            )}
          >
            <PlayerAvatar name={p.displayName} size="xs" dimmed={!p.hasBoughtIn} />
            <div className="min-w-0 flex-1">
              <SeatName name={p.displayName} suffix={p.id === meId ? t.table.you : undefined} vip={p.vip}
                className={cn("player-list-name text-xs font-medium text-[var(--text-primary)]", p.vip && "vip-name")} />
              <p className="text-[10px] tabular-nums text-[var(--text-secondary)]">
                {p.isHost ? `${t.common.host} · ` : ""}
                {p.bot ? `${t.bots.tag} · ${p.bot.boss ? t.bots.boss : t.bots.levels[p.bot.difficulty]} · ` : ""}
                {fate ? fateLine(fate, t) : statusFor(p, handInProgress, t)}
              </p>
            </div>
            <span className="text-xs tabular-nums text-[var(--text-primary)]" title={exactIfShort(p.chips)}>{shortChips(p.chips)}</span>
          </div>
          );
        })}
      </div>
    </div>
  );
}
