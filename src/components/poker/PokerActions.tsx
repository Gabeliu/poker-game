"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { betPresets } from "@/lib/betPresets";
import { shortChips } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ActionRequest, ClientRoomView, PokerAction } from "@/lib/types";
import { getLegalActions } from "@/server/engine/betting";
import { useRoomStore } from "@/hooks/useRoomStore";
import { useStrategistStore } from "@/hooks/useStrategist";
import { turnKey } from "@/lib/assist";
import { audioManager } from "@/audio/AudioManager";
import type { SoundEventName } from "@/audio/types";
import { BetControls } from "./BetControls";
import { TurnTimer } from "./TurnTimer";
import { useT } from "@/lib/i18n/LanguageProvider";

export const ACTION_SOUND: Record<PokerAction, SoundEventName> = {
  fold: "fold",
  check: "check",
  call: "call",
  bet: "bet",
  raise: "raise",
  "all-in": "all-in",
};

interface PokerActionsProps {
  room: ClientRoomView;
  onAction: (action: ActionRequest) => Promise<{ ok: true } | { ok: false; error: string }>;
}

/** The minimal Fold / Check|Call / Raise row shown when it's the viewer's turn. */
export function PokerActions({ room, onAction }: PokerActionsProps) {
  const t = useT();
  const [raising, setRaising] = useState(false);
  const [pending, setPending] = useState(false);
  const clockOffset = useRoomStore((s) => s.clockOffset);
  const turnEndsAt = room.hand.turnDeadline == null ? null : room.hand.turnDeadline - clockOffset;

  const myPlayer = room.players.find((p) => p.id === room.you.playerId);
  const isMyTurn = Boolean(myPlayer) && room.hand.activePlayerId === myPlayer!.id;
  const info = myPlayer ? getLegalActions(myPlayer, room.hand, room.settings.bigBlind) : null;
  // Betting only means something while someone else can still respond to
  // it. Once every other player left in the hand is all-in, a raise could
  // only ever be handed straight back, so it isn't offered.
  const someoneCanRespond = room.players.some((p) => p.id !== myPlayer?.id && p.handStatus === "active");
  const canBetOrRaise =
    Boolean(info) && someoneCanRespond && (info!.legalActions.includes("bet") || info!.legalActions.includes("raise"));
  // Calling takes the whole stack: that *is* going all-in, so it's one
  // button saying so, not a "Call" and an "All In" that do the same thing.
  const callIsAllIn = Boolean(info && myPlayer) && info!.legalActions.includes("call") && info!.callAmount >= myPlayer!.chips;
  const raiseVerb = info?.legalActions.includes("bet") ? "Bet" : "Raise";
  const potTotal = room.players.reduce((s, p) => s + p.totalCommittedThisHand, 0);
  // The server answers an action before it sends the turn on, so for one
  // round trip the room still says it's this player's go. The turn that was
  // answered is remembered and the bar stays gone for it: before, the
  // buttons came back to life for that moment (and the raise panel shut
  // onto them), so a quick second tap, easy on a phone, went off as a stray
  // action the server then refused. A turn that really comes back to this
  // player (someone raised) has a new bet to face and a new clock, so it is
  // live again.
  const turnId = `${room.hand.handNumber}|${room.hand.phase}|${room.hand.turnDeadline}|${room.hand.currentBetAmount}`;
  const [spentTurn, setSpentTurn] = useState<string | null>(null);
  const spent = spentTurn === turnId;

  // A raise tapped in the strategist's line opens the panel on that amount;
  // whether to make it is still a press away.
  const wish = useStrategistStore((s) => s.wish);
  const wished = wish && wish.turn === turnKey(room.hand) ? wish : null;
  const [taken, setTaken] = useState(wish);
  if (wished && wished !== taken) {
    setTaken(wished);
    if (canBetOrRaise) setRaising(true);
  }

  const run = async (action: ActionRequest) => {
    setPending(true);
    const res = await onAction(action);
    setPending(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    setSpentTurn(turnId);
    setRaising(false);
    // Fired here (the moment we know the server accepted it) rather than
    // inferred from the next room broadcast — an action that completes a
    // betting round advances the street in that same broadcast, so the
    // intermediate "just checked/called" state a diff would need is never
    // actually sent to the client. This is the one authoritative place that
    // always knows exactly what the viewer just did.
    audioManager.play(ACTION_SOUND[action.action]);
  };

  // Keyboard shortcuts: F(old), C(heck/all), R(aise) — only live on your turn,
  // and only for a bare key press aimed at the table itself:
  //  - not with Ctrl/Cmd/Alt held (Ctrl+F to search the page folded the hand,
  //    Ctrl+C to copy the room code called, Ctrl+R to reload opened a raise);
  //  - not while typing in a field, or with a dialog, menu or popover open;
  //  - not while the raise panel is open (it has its own buttons), and not
  //    from a key being held down.
  useEffect(() => {
    if (!isMyTurn || !info || pending || raising || spent) return;
    const handler = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')) return;
      const key = e.key.toLowerCase();
      if (key === "f") run({ action: "fold" });
      else if (key === "c") {
        if (info.legalActions.includes("check")) run({ action: "check" });
        else if (info.legalActions.includes("call")) run({ action: "call" });
      } else if (key === "r") {
        if (canBetOrRaise) setRaising(true);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMyTurn, info, pending, canBetOrRaise, raising, spent]);

  if (!isMyTurn || !myPlayer || !info || spent) return null;

  // Own countdown, visible right above your controls on every screen size —
  // not just the small ring on other players' avatars or the desktop-only
  // "Your Turn!" pill.
  // (At the Academy there's no clock, and the coach says whose turn it is.)
  const timerBar = !room.academy && (
    <div className="turn-timer-stack flex w-full flex-col items-center gap-2">
      <TurnTimer key={`label-${room.hand.turnDeadline ?? 0}`} durationSeconds={room.settings.turnTimeLimitSeconds} endsAt={turnEndsAt} variant="pill" />
      <TurnTimer
        key={room.hand.turnDeadline ?? 0}
        durationSeconds={room.settings.turnTimeLimitSeconds}
        endsAt={turnEndsAt}
        variant="bar"
        className="w-full max-w-xs"
      />
    </div>
  );

  if (raising && canBetOrRaise) {
    const minAmount = info.minRaiseToAmount ?? room.settings.bigBlind;
    const maxAmount = info.maxRaiseToAmount ?? myPlayer.chips;
    const presets = betPresets({
      phase: room.hand.phase,
      bigBlind: room.settings.bigBlind,
      smallBlind: room.settings.smallBlind,
      pot: potTotal,
      currentBet: room.hand.currentBetAmount,
      myBet: myPlayer.currentBet,
      min: minAmount,
      max: maxAmount,
    });
    return (
      <div className="raise-panel flex w-full max-w-md flex-col items-center gap-1.5">
        {timerBar}
        <BetControls
          key={wished?.to}
          startAt={wished?.to}
          minAmount={minAmount}
          maxAmount={maxAmount}
          presets={presets}
          actionLabel={raiseVerb}
          currentBetAmount={room.hand.currentBetAmount}
          playerChips={myPlayer.chips}
          playerCurrentBet={myPlayer.currentBet}
          step={room.settings.bigBlind}
          onCancel={() => setRaising(false)}
          onConfirm={(amount) => run({ action: raiseVerb === "Bet" ? "bet" : "raise", amount })}
        />
      </div>
    );
  }

  return (
    <div className="poker-actions flex flex-col items-center gap-1.5">
      {timerBar}
      <div className="poker-actions-row flex items-center gap-2 sm:gap-2.5">
        <ActionButton
          testId="action-fold"
          label={t.actions.fold}
          shortcut="F"
          disabled={pending}
          onClick={() => run({ action: "fold" })}
          tone="danger"
        />

        {info.legalActions.includes("check") && (
          <ActionButton
            testId="action-check"
            label={t.actions.check}
            shortcut="C"
            disabled={pending}
            onClick={() => run({ action: "check" })}
            tone="neutral"
          />
        )}
        {info.legalActions.includes("call") && (
          <ActionButton
            testId="action-call"
            label={callIsAllIn ? t.actions.callAllIn(shortChips(info.callAmount)) : t.actions.callAmount(shortChips(info.callAmount))}
            shortcut="C"
            disabled={pending}
            onClick={() => run({ action: "call" })}
            tone={callIsAllIn ? "positive" : "neutral"}
          />
        )}

        {canBetOrRaise ? (
          <ActionButton
            testId="action-raise"
            label={raiseVerb === "Bet" ? t.actions.bet : t.actions.raise}
            shortcut="R"
            disabled={pending}
            onClick={() => setRaising(true)}
            tone="positive"
          />
        ) : (
          info.legalActions.includes("all-in") && !info.legalActions.includes("call") && (
            <ActionButton
              testId="action-allin"
              // Total committed this street after shoving — matches BetControls'
              // own ALL-IN preset amount (currentBet + chips), not just the
              // chips still behind, so the number means the same thing everywhere.
              label={t.actions.allInAmount(shortChips(myPlayer.currentBet + myPlayer.chips))}
              shortcut="R"
              disabled={pending}
              onClick={() => run({ action: "all-in" })}
              tone="positive"
            />
          )
        )}
      </div>
    </div>
  );
}

function ActionButton({
  testId,
  label,
  shortcut,
  onClick,
  disabled,
  tone,
}: {
  testId: string;
  label: string;
  shortcut: string;
  onClick: () => void;
  disabled?: boolean;
  tone: "danger" | "neutral" | "positive";
}) {
  return (
    <button
      data-testid={testId}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "poker-action relative flex items-center justify-center gap-1.5 rounded-xl px-5 py-2.5 text-sm font-bold transition-all duration-100 disabled:opacity-50",
        `poker-action-${tone}`
      )}
    >
      {label}
      <kbd className="hidden rounded border border-current/25 px-1 text-[9px] font-normal opacity-60 sm:inline">
        {shortcut}
      </kbd>
    </button>
  );
}
