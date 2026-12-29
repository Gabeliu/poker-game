"use client";

import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n/LanguageProvider";
import { characterById } from "@/lib/characters";
import { isTopCenterPosition, type ArcPosition } from "@/lib/seatLayout";
import type { Card, PublicPlayer } from "@/lib/types";
import type { PlayerRunResult } from "@/lib/handResultSummary";
import { PlayingCard } from "./PlayingCard";
import { PlayerAvatar } from "./PlayerAvatar";
import { ChipStack } from "./ChipStack";
import { SeatName } from "./SeatName";
import { TurnTimer } from "./TurnTimer";
import { useRoomStore } from "@/hooks/useRoomStore";
import { RunResultTags } from "./RunResultTags";
import { SeatOdds } from "./SeatOdds";
import { Bot, Crown, WifiOff } from "lucide-react";
import { MoodMark } from "./club/MoodMark";
import { SeatFateTag } from "./SeatChanges";

type BadgeKind = "D" | "SB" | "BB" | null;

interface PlayerSeatProps {
  player: PublicPlayer;
  position: ArcPosition;
  badge: BadgeKind;
  isActiveTurn: boolean;
  isWinner?: boolean;
  /** Reached showdown but won nothing on any board — dimmed once the hand
   * is fully resolved, distinct from folding (which dims immediately). */
  isLoser?: boolean;
  turnDeadline?: number | null;
  turnTimeLimitSeconds: number;
  dealKey: string;
  dealing: boolean;
  highlightCards: Card[];
  /** This player's net result and per-run outcome, once a hand this player
   * contributed to has finished — the full hand names live only in the
   * bottom result summary; the seat only shows a compact won/lost tag per
   * run (see `RunResultTags`), so the two never have to be kept in sync by
   * hand and the seat box never has to grow to fit a sentence. */
  runResult?: PlayerRunResult | null;
  /** Whether this hand ran it twice at all — controls whether the compact
   * per-run tags render, independent of whether Run 2 has resolved yet. */
  isRunItTwice?: boolean;
  /** Their share of the pot while a runout is dealt (0–1), if it's being
   * shown: it takes the stack's place. */
  odds?: number | null;
  /** The club's layer on the avatar (things thrown, Rep) and the button to
   * throw something: drawn inside the avatar's square. */
  avatarExtras?: React.ReactNode;
  /** They've won enough pots in a row to be on fire (lib/club, FIRE_AT). */
  onFire?: boolean;
  /** The host's menu for this player, opened from their name: given the
   * name, ready to be its trigger. */
  nameMenu?: (name: React.ReactElement) => React.ReactNode;
}

export function PlayerSeat({
  player,
  position,
  badge,
  isActiveTurn,
  isWinner,
  isLoser,
  turnDeadline,
  turnTimeLimitSeconds,
  dealKey,
  dealing,
  highlightCards,
  runResult,
  isRunItTwice,
  odds,
  avatarExtras,
  onFire,
  nameMenu,
}: PlayerSeatProps) {
  const t = useT();
  const clockOffset = useRoomStore((s) => s.clockOffset);
  // From the deck: where it is comes from the table's CSS (--deck-x/--deck-y,
  // in % of the table), as phones place it differently.
  const dealFrom = { x: `calc((var(--deck-x, 69) - ${position.xPct}) * 1cqw)`, y: `calc((var(--deck-y, 30) - ${position.yPct}) * 1cqh + 60px)` };
  const folded = player.handStatus === "folded";
  const allIn = player.handStatus === "all-in";
  const sittingOut = player.sittingOut || player.handStatus === "sitting-out" || !player.hasBoughtIn;
  const who = characterById(player.character)?.color;
  const showCardBacks = player.hasHoleCards && !player.holeCardsRevealed && !folded;
  const showRevealedCards = player.hasHoleCards && player.holeCardsRevealed;

  return (
    <div
      className={cn("player-seat group absolute flex flex-col items-center", isActiveTurn && "seat-active", isWinner && "seat-winner", isLoser && "seat-loser", folded && "seat-folded", sittingOut && "seat-out")}
      data-testid="player-seat"
      data-player-id={player.id}
      data-player-name={player.displayName}
      data-vip={player.vip || undefined}
      data-character={player.character ?? undefined}
      data-player-chips={player.chips}
      data-player-status={player.handStatus}
      data-fire={onFire || undefined}
      data-bet-edge={position.yPct > 65 ? "bottom" : isTopCenterPosition(position) ? "top-center" : position.yPct < 35 ? "top" : position.xPct < 50 ? "left" : "right"}
      data-bet-side={position.xPct < 50 ? "left" : "right"}
      style={{
        left: `${position.xPct}%`,
        top: `${position.yPct}%`,
        transform: "translate(-50%, -50%)",
        // The edge of their plate (table-club.css).
        ...(who && { "--who": who }),
      } as React.CSSProperties}
    >
      <div className="seat-panel relative">

        {/* Small card backs (or revealed showdown cards) peeking behind the
            avatar. Face-down they overlap like a held hand; turned over at
            showdown they spread side by side, so the left card's rank and
            suit are never hidden under the right one. The compact per-run tags
            (run-it-twice only) sit right under the cards, inside this same
            absolutely-positioned block, so they never add height to the seat
            panel itself — only the seat's avatar/name/stack/badges live in
            that normal flow; full hand names belong to the bottom summary. */}
        {(showCardBacks || showRevealedCards) && (
          <div className={cn("opponent-cards", showRevealedCards && "opponent-cards-revealed")} data-testid="opponent-cards">
            <div key={dealKey} className="flex gap-0.5">
              {[0, 1].map(i => {
                const card = showRevealedCards ? player.holeCards[i] : undefined;
                const winner = highlightCards.some(c => c.rank === card?.rank && c.suit === card.suit);
                return <PlayingCard
                  key={i}
                  card={card}
                  faceDown={!showRevealedCards}
                  size="sm"
                  instant={!dealing}
                  dealFrom={dealFrom}
                  dealDelayMs={(player.seat ?? 0) * 26 + i * 210}
                  revealDelayMs={i * 90}
                  rotationDeg={(i ? 1 : -1) * (showRevealedCards ? 4 : 8)}
                  className={cn(!showRevealedCards && (i ? "-ml-2" : "-mr-2"), winner && "card-winning")}
                />;
              })}
            </div>
            {showRevealedCards && <RunResultTags result={runResult ?? null} isRunItTwice={Boolean(isRunItTwice)} />}
          </div>
        )}

        {/* The name plate: avatar tile on the left, name and stack on the
            right, drawn as a slanted card in table-club.css. */}
        <div className="seat-avatar relative">
          <PlayerAvatar
            name={player.displayName}
            size="table"
            illustrated
            dimmed={folded || sittingOut}
            character={player.character}
            expression={isWinner ? "win" : isLoser ? "lose" : "neutral"}
            arrives
          />
          {avatarExtras}
          {player.isHost && (
            <Crown className="seat-crown absolute -top-2 -left-1.5 h-3.5 w-3.5 text-[var(--accent-lime)]" fill="currentColor" />
          )}
          {/* An AI player: the corner a dropped connection would use (they never drop). */}
          {player.bot && (
            <span
              className="seat-bot-tag"
              title={t.bots.label(player.bot.boss ? t.bots.boss : t.bots.levels[player.bot.difficulty])}
              aria-label={t.bots.label(player.bot.boss ? t.bots.boss : t.bots.levels[player.bot.difficulty])}
              data-testid="seat-bot-tag"
              data-difficulty={player.bot.difficulty}
            >
              <Bot aria-hidden />
            </span>
          )}
          {player.bot?.mood && <MoodMark mood={player.bot.mood} />}
          {player.connectionStatus === "disconnected" && (
            <WifiOff className="absolute -top-1 -right-1 h-3.5 w-3.5 rounded-full bg-black/70 p-0.5 text-[var(--danger)]" />
          )}
          <SeatFateTag player={player} />
        </div>

        <div className="seat-info">
          {nameMenu ? nameMenu(
            <SeatName
              name={player.displayName}
              className="seat-name seat-name-menu"
              role="button"
              tabIndex={0}
              data-testid="seat-name-menu"
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  e.currentTarget.click();
                }
              }}
            />
          ) : (
            <SeatName name={player.displayName} className="seat-name" />
          )}
          {odds != null ? (
            <SeatOdds share={odds} />
          ) : allIn ? (
            <span className="seat-allin">{t.table.allIn}</span>
          ) : sittingOut ? (
            <span className="seat-note">
              {!player.hasBoughtIn || player.chips <= 0 ? t.table.noChips : t.table.sittingOut}
            </span>
          ) : (
            <ChipStack amount={player.chips} variant="stack" />
          )}
        </div>

        {badge && (
          <span className={cn("dealer-puck seat-badge", badge !== "D" && "blind-puck")}>{badge}</span>
        )}

        {/* Their clock: a fuse along the bottom of the plate. */}
        {isActiveTurn && !folded && (
          <div className="seat-fuse">
            <TurnTimer
              key={turnDeadline ?? 0}
              durationSeconds={turnTimeLimitSeconds}
              endsAt={turnDeadline == null ? null : turnDeadline - clockOffset}
              variant="bar"
            />
          </div>
        )}

        {player.currentBet > 0 && (
          <ChipStack amount={player.currentBet} variant="bet" className="seat-bet" />
        )}
      </div>
    </div>
  );
}
