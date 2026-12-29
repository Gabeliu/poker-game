"use client";

import { Button } from "@/components/ui/button";
import { Copy, Link2, LogOut, Settings, Spade } from "lucide-react";
import { STAGES } from "@/lib/backRoom";
import { characterById } from "@/lib/characters";
import { isSolo } from "@/lib/solo";
import type { ClientRoomView } from "@/lib/types";
import { copyInviteLink, copyRoomCode } from "@/lib/invite";
import { shortChips } from "@/lib/format";
import { HostRequestsPanel } from "./HostRequestsPanel";
import { HostSettingsDialog } from "./HostSettingsDialog";
import { LedgerPanel } from "./LedgerPanel";
import { toast } from "sonner";
import { useRoomStore } from "@/hooks/useRoomStore";
import { RegularPickerButton } from "./RegularPickerButton";
import { LanguageKey } from "./LanguageToggle";
import { SoundControl } from "./SoundControl";
import { StrategistButton } from "./assist/StrategistButton";
import { useT } from "@/lib/i18n/LanguageProvider";
import { GAME_NAME } from "@/lib/brand";

interface RoomControlsProps {
  room: ClientRoomView;
  isHost: boolean;
  onResolveBuyIn: (requestId: string, approve: boolean) => void;
  onUpdateSettings: (settings: Partial<import("@/lib/types").RoomSettings>) => Promise<{ ok: true } | { ok: false; error: string }>;
  onRemovePlayer: (playerId: string) => void;
  onTransferOwnership: (playerId: string) => void;
  /** Leaves the table for the home page — tells the server too, so the seat
   * shows as away rather than staying "connected". */
  onLeave: () => void;
  /** Something else is using the floating corner under the header right now. */
  hideFloatingRequests?: boolean;
}

/** Thin, minimal top nav — logo left, room/blinds center, actions right.
 * Buy-in lives at the table/action dock instead (see ActionDock) — it's a
 * core gameplay action, not a settings-tier one, so it doesn't belong here
 * competing with invite/ledger/sound/settings for attention. */
export function RoomControls({
  room,
  isHost,
  onResolveBuyIn,
  onUpdateSettings,
  onRemovePlayer,
  onTransferOwnership,
  onLeave,
  hideFloatingRequests,
}: RoomControlsProps) {
  const t = useT();
  const me = room.players.find((p) => p.id === room.you.playerId);
  // A Back Room game (lib/backRoom.ts): nobody to invite, nothing to set.
  const run = room.run;
  const stage = run && STAGES[run.stage];
  const solo = isSolo(room);

  return (
    <header className="room-header relative flex items-center justify-between gap-2 px-3 py-2.5 sm:px-4">
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        <Spade className="h-4 w-4 shrink-0 text-[var(--accent-lime)] md:hidden" fill="currentColor" />
        <div className="table-wordmark hidden md:block" role="img" aria-label={GAME_NAME} />
      </div>

      <div className="room-title">
        <p className="room-title-name wrap-anywhere text-sm font-medium text-[var(--text-primary)]">{stage ? `${t.backRoom.game(run.stage + 1)} · ${stage.id === "house" ? t.backRoom.everyone : characterById(stage.id)?.name}` : room.academy ? t.academy.name : room.settings.roomName}</p>
        <p className="room-title-meta text-[10px] text-[var(--text-secondary)]">
          <span>
            {/* Jinx's blinds aren't known until the cards are out. */}
            {stage?.rule === "wild" && room.status !== "in-hand" ? "? / ?" : <>{shortChips(room.settings.smallBlind)} / {shortChips(room.settings.bigBlind)}</>}
            <span className="room-title-game">{t.room.game}</span>
          </span>
          {stage && <span className="run-blinds" data-testid="run-blinds">{t.backRoom.blindsUp(run.handsLeft)}</span>}
          {/* The code friends type on the home page to join — always on
              screen at the table, and one tap copies it. */}
          {!solo && <button
            type="button"
            className="room-code"
            data-testid="room-code"
            data-room-code={room.id}
            aria-label={t.room.codeAria(room.id.split("").join(" "))}
            title={t.room.copyCode}
            onClick={() => copyRoomCode(room.id)}
          >
            <span className="room-code-label" aria-hidden="true">{t.room.code}</span>
            <span className="room-code-value" aria-hidden="true">{room.id}</span>
            <Copy aria-hidden="true" />
          </button>}
        </p>
      </div>

      {/* Where a winner's show plays (and every move on a phone): over the
          name plate, under the approval card and everything that opens. */}
      <div className="ability-banner" data-testid="ability-banner" aria-hidden="true" />

      <div className="flex flex-1 shrink-0 items-center justify-end gap-1 sm:gap-1.5">
        {!solo && <Button
          variant="ghost"
          size="sm"
          className="gap-1.5 px-2 text-[var(--text-secondary)] hover:bg-white/8 hover:text-[var(--text-primary)] sm:px-3"
          aria-label={t.room.invite}
          onClick={() => copyInviteLink(room.id)}
        >
          <Link2 className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{t.room.invite}</span>
        </Button>}

        {me && !room.academy && <LedgerPanel entries={room.ledger.filter((e) => e.playerId === me.id)} currentChips={me.chips} buyIns={isHost ? room.buyIns : undefined} meId={me.id} />}

        {isHost && !solo && <HostRequestsPanel requests={room.buyInRequests} players={room.players} onResolve={onResolveBuyIn} hideFloating={hideFloatingRequests} />}

        {!room.academy && <StrategistButton room={room} />}

        <LanguageKey />
        <SoundControl />

        {isHost && !solo && (
          <HostSettingsDialog
            settings={room.settings}
            players={room.players}
            buyIns={room.buyIns}
            hostPlayerId={room.hostPlayerId}
            onUpdateSettings={onUpdateSettings}
            onRemovePlayer={onRemovePlayer}
            onTransferOwnership={onTransferOwnership}
          >
            <Button
              variant="ghost"
              size="icon"
              data-testid="host-settings-trigger"
              aria-label={t.room.settings}
              className="text-[var(--text-secondary)] hover:bg-white/8 hover:text-[var(--text-primary)]"
            >
              <Settings className="h-4 w-4" />
            </Button>
          </HostSettingsDialog>
        )}

        {me && (
          <RegularPickerButton
            variant="table"
            name={me.displayName}
            current={me.character ?? null}
            pending={me.pendingCharacter ?? null}
            // An AI player's Regular isn't taken: picking it moves the AI player
            // to another. (On your own, it's who you're playing.)
            taken={Object.fromEntries(room.players.flatMap((p) => (p.id !== me.id && p.character && (solo || !p.bot) ? [[p.character, p.displayName]] : [])))}
            yourTurn={room.hand.activePlayerId === me.id}
            onChoose={async (id) => {
              const res = await useRoomStore.getState().setCharacter(id);
              if (!res.ok) toast.error(res.error);
            }}
          />
        )}

        <Button
          variant="ghost"
          size="icon"
          className="text-[var(--text-secondary)] hover:bg-[var(--danger)]/10 hover:text-[var(--danger)]"
          aria-label={t.room.leave}
          onClick={onLeave}
        >
          <LogOut className="h-4 w-4" />
        </Button>
      </div>
    </header>
  );
}
