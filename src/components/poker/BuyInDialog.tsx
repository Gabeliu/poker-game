"use client";

import { useState, type CSSProperties } from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatChips, shortChips } from "@/lib/format";
import { useT } from "@/lib/i18n/LanguageProvider";
import type { BuyInRequest, PublicPlayer, RoomSettings } from "@/lib/types";

/** The sizes people sit down with, in big blinds, as piles to pick from: the
 * room's own limits stand in for whichever fall outside them. */
export function buyInSizes(settings: Pick<RoomSettings, "bigBlind" | "minBuyIn" | "maxBuyIn">): number[] {
  const { bigBlind, minBuyIn, maxBuyIn } = settings;
  const within = (n: number) => Math.min(maxBuyIn ?? Infinity, Math.max(minBuyIn ?? 1, n));
  return [...new Set([50, 100, 200].map((blinds) => within(blinds * bigBlind)))];
}

interface BuyInDialogProps {
  player: PublicPlayer;
  settings: RoomSettings;
  pendingRequest: BuyInRequest | undefined;
  /** A hand is currently running — a request can still be made and
   * approved, but the chips can't touch an active stack, so they're queued
   * and applied automatically at the start of the next hand instead. */
  handInProgress: boolean;
  onRequest: (amount: number, type: "initial" | "topup") => Promise<{ ok: true } | { ok: false; error: string }>;
  children: React.ReactNode;
}

export function BuyInDialog({ player, settings, pendingRequest, handInProgress, onRequest, children }: BuyInDialogProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(() => String(settings.minBuyIn ?? settings.bigBlind * 100));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isTopUp = player.hasBoughtIn && player.chips > 0;
  const sizes = buyInSizes(settings);
  const typed = Number(amount.replace(/[,\s]/g, ""));

  const submit = async () => {
    const parsed = Number(amount.replace(/[,\s]/g, ""));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError(t.buyIn.invalid);
      return;
    }
    setSubmitting(true);
    setError(null);
    const res = await onRequest(parsed, isTopUp ? "topup" : "initial");
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error);
    } else {
      setOpen(false);
      // Asked for in the middle of a hand: say up front that the chips
      // can't be played until the next one, so nobody waits for a stack
      // that isn't going to change mid-hand.
      if (handInProgress) {
        toast(t.buyIn.sentNextHand(formatChips(parsed)));
      }
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent
        className="buyin-dialog max-h-[calc(100dvh-1rem)] overflow-y-auto sm:max-w-sm"
        // With piles to tap, a phone's keyboard needn't jump up over them.
        onOpenAutoFocus={(e) => {
          const dialog = e.currentTarget as HTMLElement;
          e.preventDefault();
          (window.matchMedia("(pointer: coarse)").matches ? dialog : dialog.querySelector("input") ?? dialog).focus();
        }}
      >
        {pendingRequest ? (
          <>
            <DialogHeader>
              <DialogTitle>{t.buyIn.requestedTitle}</DialogTitle>
            </DialogHeader>
            <div className="flex flex-col items-center gap-2 py-4 text-center">
              <span className="text-3xl font-bold text-[var(--accent-lime)] tabular-nums">
                {formatChips(pendingRequest.amount)}
              </span>
              <span className="text-sm text-muted-foreground">{t.common.chips}</span>
              <p className="mt-2 text-sm text-muted-foreground">
                {t.buyIn.waiting}
                {pendingRequest.deferredToNextHand && t.buyIn.waitingNextHand}
              </p>
            </div>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{isTopUp ? t.buyIn.topUpTitle : t.buyIn.title}</DialogTitle>
              <DialogDescription>
                {handInProgress ? t.buyIn.midHand : player.isHost ? t.buyIn.hostIntro : isTopUp ? t.buyIn.topUpIntro : t.buyIn.intro}
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-2 py-2">
              <div className="buyin-piles" role="group" aria-label={t.buyIn.quickPicks}>
                {sizes.map((size, i) => (
                  <button key={size} type="button" data-testid="buyin-pile" aria-pressed={typed === size} onClick={() => { setAmount(String(size)); setError(null); }}>
                    <span className="buyin-pile-chips" aria-hidden>
                      {(["lime", "coral", "cream"] as const).slice(0, i + 1).map((tone, k) => (
                        <span key={tone} className="chip-tower" data-tone={tone} style={{ "--n": 3 + i * 2 - k } as CSSProperties} />
                      ))}
                    </span>
                    <strong>{shortChips(size)}</strong>
                    <small>{t.buyIn.deep(shortChips(Math.floor(size / settings.bigBlind)))}</small>
                  </button>
                ))}
              </div>
              <Label htmlFor="buyin-amount">{t.buyIn.amount}</Label>
              <Input
                id="buyin-amount"
                inputMode="numeric"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="2,500"
              />
              {(settings.minBuyIn || settings.maxBuyIn) && (
                <p className="text-xs text-muted-foreground">
                  {settings.minBuyIn ? t.buyIn.min(formatChips(settings.minBuyIn)) : ""}
                  {settings.minBuyIn && settings.maxBuyIn ? " · " : ""}
                  {settings.maxBuyIn ? t.buyIn.max(formatChips(settings.maxBuyIn)) : ""}
                </p>
              )}
              {error && <p className="text-xs text-destructive">{error}</p>}
            </div>
            <DialogFooter>
              <Button
                onClick={submit}
                disabled={submitting}
                data-testid="buyin-submit"
                className="w-full bg-[var(--accent-lime)] text-[var(--accent-lime-foreground)] hover:bg-[var(--accent-lime)]/90"
              >
                {isTopUp ? t.buyIn.topUpTitle : t.buyIn.submit}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
