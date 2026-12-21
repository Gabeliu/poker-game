"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n/LanguageProvider";
import { isTopCenterPosition, type ArcPosition } from "@/lib/seatLayout";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Armchair, Bot, Link2, Plus } from "lucide-react";

interface EmptySeatProps {
  position: ArcPosition;
  /** The viewer hasn't sat down yet — this seat is a real, clickable invitation to sit. */
  canSit: boolean;
  /** Takes this seat: to sit down, or to move here from another one. */
  onSit: () => void;
  /** Seated already: they can move here, but not while a hand is running. */
  canMove: boolean;
  moveBlocked: boolean;
  /** Anyone already seated (host or not) — a quieter "invite someone here"
   * affordance that copies the table's invite link. */
  canInvite: boolean;
  onInvite: () => void;
  /** The host's "add an AI player here" menu, given a way to close the
   * seat's menu; absent for everyone else. */
  botMenu?: (close: () => void) => React.ReactNode;
}

/** An unoccupied seat — subtle and recessive compared to an occupied one,
 * but never fully invisible, so the table always reads as a real room with
 * open chairs rather than an empty oval. */
export function EmptySeat({ position, canSit, onSit, canMove, moveBlocked, canInvite, onInvite, botMenu }: EmptySeatProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  // The seat's menu, or (for the host) the AI player menu it leads to.
  const [view, setView] = useState<"menu" | "bot">("menu");
  const interactive = canSit || canInvite;
  const label = canSit ? t.table.sitHere : canInvite && !canMove ? t.table.invitePlayer : t.table.openSeat;
  // Every open seat shares the same recessive, ghosted look so the table
  // reads as one unified surface — the exception is a viewer who hasn't sat
  // down yet, whose "Sit Here" seats are the primary call to action.
  const recessive = !canSit;
  // The top-center ring position sits almost exactly where the pot display
  // renders, so that one ghosted seat fades a little further to keep the pot
  // total legible underneath it. ("Sit Here" seats stay uniformly solid.)
  const nearPot = recessive && Math.abs(position.xPct - 50) < 3 && position.yPct < 20;
  const fadeClass = cn(recessive && "empty-seat-recessive", nearPot && "empty-seat-near-pot");

  const content = (
    <>
      <span
        className={cn(
          "empty-avatar flex items-center justify-center rounded-full transition-colors",
          interactive && "group-hover:border-[var(--accent-lime)]/50 group-hover:text-[var(--accent-lime)]"
        )}
      >
        <Plus className="h-3.5 w-3.5" />
      </span>
      {label && (
        <span className="empty-label text-[10px] font-medium transition-colors group-hover:text-[var(--accent-lime)]">
          {label}
        </span>
      )}
    </>
  );

  const style = { left: `${position.xPct}%`, top: `${position.yPct}%`, transform: "translate(-50%, -50%)" } as const;

  if (!interactive) {
    return (
      <div
        className={cn("empty-seat pointer-events-none absolute flex flex-col items-center gap-1", fadeClass)}
        style={style}
        data-testid="empty-seat"
      >
        {content}
      </div>
    );
  }

  if (canMove) {
    const choose = (act: () => void) => () => {
      setOpen(false);
      act();
    };
    return (
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setView("menu");
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            className={cn("empty-seat group absolute flex flex-col items-center gap-1", fadeClass)}
            style={style}
            title={t.table.openSeatMenu}
            aria-label={t.table.openSeatMenu}
            data-testid="empty-seat"
            data-seat-action="menu"
          >
            {content}
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          sideOffset={8}
          collisionPadding={8}
          className={cn("throw-menu seat-menu w-auto p-2", view === "bot" && "seat-menu-bot")}
          data-testid="seat-menu"
        >
          {view === "bot" && botMenu ? (
            botMenu(() => {
              setOpen(false);
              setView("menu");
            })
          ) : (
            <>
              <button type="button" disabled={moveBlocked} onClick={choose(onSit)} data-testid="seat-move">
                <Armchair aria-hidden />{t.table.moveHere}
              </button>
              <button type="button" onClick={choose(onInvite)} data-testid="seat-invite">
                <Link2 aria-hidden />{t.table.invitePlayer}
              </button>
              {botMenu && (
                <button type="button" onClick={() => setView("bot")} data-testid="seat-add-bot">
                  <Bot aria-hidden />{t.bots.add}
                </button>
              )}
              {moveBlocked && <p className="throw-menu-hint">{t.table.moveAfterHand}</p>}
            </>
          )}
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <button
      onClick={canSit ? onSit : onInvite}
      className={cn("empty-seat group absolute flex flex-col items-center gap-1", fadeClass)}
      style={style}
      title={canSit ? t.table.takeSeat : t.table.inviteToSeat}
      data-testid="empty-seat"
      data-seat-action={canSit ? "sit" : "invite"}
      // A solid "Sit Here" button straight across the table sits right on top
      // of whatever is drawn in the middle; the board layout steers round it
      // the same way it does for a player sitting there (see useBoardFit).
      data-top-seat-button={canSit && isTopCenterPosition(position) ? "" : undefined}
    >
      {content}
    </button>
  );
}
