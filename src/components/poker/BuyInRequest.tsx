"use client";

import { formatChips } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n/LanguageProvider";
import type { CharacterId } from "@/lib/characters";
import { DocumentFlag } from "./DocumentFlag";
import { PlayerAvatar } from "./PlayerAvatar";

interface BuyInRequestProps {
  playerName: string;
  character?: CharacterId | null;
  amount: number;
  type: "initial" | "topup";
  /** A hand is currently in progress — approving this won't touch the
   * player's active stack, it'll queue the chips for the next hand instead. */
  deferred?: boolean;
  onApprove: () => void;
  onReject: () => void;
  className?: string;
}

/** A single buy-in/top-up request, styled as a compact floating notification. */
export function BuyInRequest({ playerName, character, amount, type, deferred, onApprove, onReject, className }: BuyInRequestProps) {
  const t = useT();
  return (
    <div
      data-buyin-request
      data-kind={type}
      className={cn(
        "animate-in slide-in-from-top-2 fade-in w-72 rounded-2xl border border-white/10 bg-black/70 p-3.5 shadow-[0_16px_40px_rgba(0,0,0,0.55)] backdrop-blur-xl duration-200",
        className
      )}
    >
      <DocumentFlag name="asking" />
      <div className="flex items-center justify-between gap-2">
        <p className="request-kind">{type === "topup" ? t.buyIn.topUpRequest : t.buyIn.request}</p>
        {deferred && (
          <span
            data-testid="buyin-deferred-badge"
            className="request-when"
          >
            {t.common.nextHand}
          </span>
        )}
      </div>
      <div className="mt-2 flex items-center gap-2.5">
        <PlayerAvatar name={playerName} size="md" illustrated character={character} />
        <div className="min-w-0">
          <p className="wrap-anywhere text-sm font-semibold leading-tight text-[var(--text-primary)]">{playerName}</p>
          <p className="text-xl font-bold tabular-nums text-[var(--accent-lime)]">
            {formatChips(amount)} <span className="text-xs font-normal text-[var(--text-secondary)]">{t.common.chips}</span>
          </p>
        </div>
      </div>
      <div className="request-keys">
        <button onClick={onReject}>{t.common.reject}</button>
        <button data-yes onClick={onApprove}>{t.common.approve}</button>
      </div>
    </div>
  );
}
