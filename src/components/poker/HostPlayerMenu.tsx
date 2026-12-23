"use client";

import { useState, type ReactElement } from "react";
import { ArrowLeftRight, Bot, Undo2, UserCheck, UserX } from "lucide-react";
import { toast } from "sonner";
import type { ClientRoomView, PublicPlayer } from "@/lib/types";
import { MAX_SEATS } from "@/lib/types";
import { useT } from "@/lib/i18n/LanguageProvider";
import { useRoomStore } from "@/hooks/useRoomStore";
import { useSeatPlacing } from "@/hooks/useSeatPlacing";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ConfirmRemoveDialog } from "./ConfirmRemoveDialog";
import { buyInLine } from "./BuyInsTable";
import { fateLine, seatFate } from "./SeatChanges";

/**
 * The host's menu for a player at the table, opened from their name (their
 * picture is for throwing things): another seat for them, or off the table.
 * Whatever can't happen while they're in a hand waits until it's over, and
 * can be taken back from here until then. A person is asked before they're
 * moved, and there's an "are you sure?" before they're removed.
 */
export function HostPlayerMenu({ room, player, trigger }: { room: ClientRoomView; player: PublicPlayer; trigger: ReactElement }) {
  const t = useT();
  const { removeBot, removePlayer, keepPlayer, moveSeat } = useRoomStore.getState();
  const placing = useSeatPlacing((s) => s.start);
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const dealtIn = room.status === "in-hand" && (player.handStatus === "active" || player.handStatus === "all-in" || player.handStatus === "folded");
  const fate = seatFate(player);
  const full = room.players.filter((p) => p.seat !== null).length >= MAX_SEATS;
  const boughtIn = buyInLine(room.buyIns?.find((b) => b.playerId === player.id), t);
  const run = async (act: Promise<{ ok: true } | { ok: false; error: string }>) => {
    setOpen(false);
    const res = await act;
    if (!res.ok) toast.error(res.error);
  };

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>{trigger}</PopoverTrigger>
        <PopoverContent side="top" sideOffset={6} collisionPadding={8} className="throw-menu seat-menu w-auto p-2" data-testid="player-menu">
          <p className="throw-menu-title seat-menu-name">
            {player.bot && <Bot aria-hidden />}
            {player.displayName}
            {player.bot && <small>{t.bots.levels[player.bot.difficulty]}</small>}
          </p>
          {boughtIn && <p className="throw-menu-hint seat-menu-buyin" data-testid="player-menu-buyin">{boughtIn}</p>}
          {fate && <p className="throw-menu-hint">{fateLine(fate, t)}</p>}
          {fate === "moving" || fate === "asked" ? (
            <button type="button" onClick={() => void run(moveSeat(player.id, null))} data-testid="player-menu-cancel-move">
              <Undo2 aria-hidden />{t.seats.cancelMove}
            </button>
          ) : fate !== "leaving" && (
            <button type="button" disabled={full} onClick={() => { setOpen(false); placing(player.id); }} data-testid="player-menu-move">
              <ArrowLeftRight aria-hidden />{t.seats.move}
            </button>
          )}
          {fate === "leaving" ? (
            <button type="button" onClick={() => void run(keepPlayer(player.id))} data-testid="player-menu-keep">
              <UserCheck aria-hidden />{t.seats.keep}
            </button>
          ) : (
            <button
              type="button"
              className="seat-menu-remove"
              onClick={() => {
                if (player.bot) return void run(removeBot(player.id));
                setOpen(false);
                setConfirming(true);
              }}
              data-testid="player-menu-remove"
            >
              <UserX aria-hidden />{t.common.remove}
            </button>
          )}
          {!fate && (dealtIn || full) && <p className="throw-menu-hint">{full ? t.seats.full : t.seats.waitsForHand}</p>}
        </PopoverContent>
      </Popover>
      {!player.bot && (
        <ConfirmRemoveDialog
          playerName={player.displayName}
          afterHand={dealtIn}
          open={confirming}
          onOpenChange={setConfirming}
          onConfirm={() => void run(removePlayer(player.id))}
        />
      )}
    </>
  );
}
