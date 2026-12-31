"use client";

import type { CSSProperties } from "react";
import { Crown } from "lucide-react";
import { characterById } from "@/lib/characters";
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
  bigBlind,
}: {
  players: PublicPlayer[];
  meId: string | null;
  handInProgress?: boolean;
  bigBlind?: number;
}) {
  const t = useT();
  const sorted = [...players].sort((a, b) => (a.seat ?? 99) - (b.seat ?? 99));
  // Who's ahead: a crown on the one with the most (nobody, while it's level),
  // and under each name how their stack compares with that.
  const most = Math.max(0, ...players.map((p) => p.chips));
  const leaders = players.filter((p) => p.chips === most);
  const leader = most > 0 && leaders.length === 1 && players.length > 1 ? leaders[0].id : null;

  return (
    <div className="flex flex-col gap-2">
      <h3 className="px-1 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
        {t.players.title} <span>{players.length}</span>
      </h3>
      <div className="flex flex-col gap-1.5">
        {sorted.map((p) => {
          const fate = seatFate(p);
          const status = fate ? fateLine(fate, t) : statusFor(p, handInProgress, t);
          const blinds = bigBlind ? Math.floor(p.chips / bigBlind) : 0;
          return (
            <div
              key={p.id}
              className="player-row"
              data-testid="player-row"
              data-me={p.id === meId || undefined}
              data-leader={p.id === leader || undefined}
              style={{ "--share": most > 0 ? p.chips / most : 0, "--c": characterById(p.character)?.color ?? "var(--acid)" } as CSSProperties}
            >
              <PlayerAvatar name={p.displayName} size="sm" illustrated character={p.character} dimmed={!p.hasBoughtIn || (handInProgress && p.handStatus === "folded")} />
              <div className="player-row-who">
                <SeatName name={p.displayName} suffix={p.id === meId ? t.table.you : undefined} vip={p.vip}
                  className={cn("player-list-name text-[13px] text-[var(--text-primary)]", p.vip && "vip-name")} />
                <p className="player-row-line">
                  {/* What they're doing; between hands, who they are. (An AI
                      player is always ready: that isn't news.) */}
                  {handInProgress && status !== t.players.ready ? status
                    : p.bot ? (status === t.players.ready ? `${t.bots.tag} · ${p.bot.boss ? t.bots.boss : t.bots.levels[p.bot.difficulty]}` : status)
                    : p.isHost && status === t.players.ready ? t.common.host : status}
                </p>
              </div>
              <div className="player-row-chips">
                <span title={exactIfShort(p.chips)}>
                  {p.id === leader && <Crown role="img" aria-label={t.players.chipLeader} />}
                  {shortChips(p.chips)}
                </span>
                {blinds > 0 && <small>{shortChips(blinds)} BB</small>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
