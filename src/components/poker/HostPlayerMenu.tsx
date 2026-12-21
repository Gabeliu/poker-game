"use client";

import { useState, type ReactElement } from "react";
import { Bot, UserX } from "lucide-react";
import { toast } from "sonner";
import type { ClientRoomView, PublicPlayer } from "@/lib/types";
import { useT } from "@/lib/i18n/LanguageProvider";
import { useRoomStore } from "@/hooks/useRoomStore";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ConfirmRemoveDialog } from "./ConfirmRemoveDialog";

/**
 * The host's menu for a player at the table, opened from their name (their
 * picture is for throwing things). An AI player goes at once, or when the
 * hand they're in is over. A person goes between hands only, after an "are
 * you sure?", as from Room settings.
 */
export function HostPlayerMenu({ room, player, trigger }: { room: ClientRoomView; player: PublicPlayer; trigger: ReactElement }) {
  const t = useT();
  const removeBot = useRoomStore((s) => s.removeBot);
  const removePlayer = useRoomStore((s) => s.removePlayer);
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const handOn = room.status === "in-hand";
  const dealtIn = handOn && (player.handStatus === "active" || player.handStatus === "all-in" || player.handStatus === "folded");
  const leaving = Boolean(player.bot?.leaving);
  const blocked = player.bot ? leaving : handOn;
  const hint = player.bot
    ? leaving ? t.bots.leaving : dealtIn ? t.host.botLeavesAfterHand : null
    : handOn ? t.host.removeAfterHand : null;

  const remove = async () => {
    setOpen(false);
    if (!player.bot) {
      setConfirming(true);
      return;
    }
    const res = await removeBot(player.id);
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
          <button type="button" className="seat-menu-remove" disabled={blocked} onClick={() => void remove()} data-testid="player-menu-remove">
            <UserX aria-hidden />{t.common.remove}
          </button>
          {hint && <p className="throw-menu-hint">{hint}</p>}
        </PopoverContent>
      </Popover>
      {!player.bot && (
        <ConfirmRemoveDialog
          playerName={player.displayName}
          open={confirming}
          onOpenChange={setConfirming}
          onConfirm={async () => {
            const res = await removePlayer(player.id);
            if (!res.ok) toast.error(res.error);
          }}
        />
      )}
    </>
  );
}
