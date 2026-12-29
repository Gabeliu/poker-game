"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Minus, Plus } from "lucide-react";
import type { BetPreset } from "@/lib/betPresets";
import { formatChips, shortChips } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n/LanguageProvider";
import { DocumentFlag } from "./DocumentFlag";

interface BetControlsProps {
  minAmount: number;
  maxAmount: number;
  /** The quick sizes (see betPresets): "raise to" totals, already in range. */
  presets: BetPreset[];
  actionLabel: string; // "Bet" or "Raise"
  /** The live bet the viewer is up against this street (0 when opening a fresh bet). */
  currentBetAmount: number;
  /** The viewer's total chips and what they've already put in this street —
   * used to show "you'll have $X behind" for the amount being considered. */
  playerChips: number;
  playerCurrentBet: number;
  /** How much the − / + buttons move the amount (the big blind). */
  step: number;
  /** What to start on, instead of the smallest there is. */
  startAt?: number;
  onConfirm: (amount: number) => void;
  onCancel: () => void;
}

/** The slide-out amount picker shown when Raise/Bet is selected. */
export function BetControls({
  minAmount,
  maxAmount,
  presets,
  actionLabel,
  currentBetAmount,
  playerChips,
  playerCurrentBet,
  step,
  startAt,
  onConfirm,
  onCancel,
}: BetControlsProps) {
  const t = useT();
  // actionLabel is "Bet" or "Raise", the engine's word; this is the player's.
  const actionWord = actionLabel === "Raise" ? t.actions.raise : t.actions.bet;
  const confirmWord = actionLabel === "Raise" ? t.bet.raiseTo : actionWord;
  const presetWord = (label: string) =>
    label.replace("All-in", t.actions.allIn).replace("Pot", t.bet.presetPot).replace("Min", t.bet.presetMin);
  const [amount, setAmount] = useState(startAt === undefined ? minAmount : Math.min(maxAmount, Math.max(minAmount, startAt)));
  // What's being typed in the amount field, kept separate from `amount` so a
  // player can freely type/clear digits without every keystroke being clamped
  // from under them — null while the field isn't focused, and clamping only
  // happens on blur or when a slider/preset/stepper sets the value directly.
  const [draft, setDraft] = useState<string | null>(null);
  const clamp = (v: number) => Math.min(maxAmount, Math.max(minAmount, Math.round(v)));
  const setClamped = (v: number) => setAmount(clamp(v));

  // − / + move by one step; holding either keeps going, so a big change
  // doesn't take a dozen clicks.
  const nudge = (dir: 1 | -1) => setAmount((prev) => clamp(prev + dir * step));
  const hold = useRef<{ delay?: ReturnType<typeof setTimeout>; repeat?: ReturnType<typeof setInterval> }>({});
  const stopHold = () => {
    clearTimeout(hold.current.delay);
    clearInterval(hold.current.repeat);
  };
  const startHold = (dir: 1 | -1) => {
    stopHold();
    nudge(dir);
    hold.current.delay = setTimeout(() => {
      hold.current.repeat = setInterval(() => nudge(dir), 80);
    }, 400);
  };
  useEffect(() => stopHold, []);

  // Enter bets the amount shown, Escape backs out — from anywhere in the
  // panel except a button (Enter there presses that button). In the amount
  // field, Enter takes a typed amount that's in range; one that isn't is
  // corrected first, so what goes in is always what was on screen.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return;
      const target = e.target as HTMLElement | null;
      if (e.key === "Escape") onCancel();
      else if (e.key === "Enter" && target?.tagName !== "BUTTON" && target?.tagName !== "INPUT" && target?.tagName !== "TEXTAREA") onConfirm(amount);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [amount, onConfirm, onCancel]);

  const stepButton = (dir: 1 | -1, disabled: boolean) => {
    const Icon = dir === 1 ? Plus : Minus;
    return (
      <button
        type="button"
        data-testid={dir === 1 ? "betcontrols-plus" : "betcontrols-minus"}
        aria-label={t.bet.step(dir === 1, actionWord, formatChips(step))}
        title={`${dir === 1 ? "+" : "−"}${formatChips(step)}`}
        disabled={disabled}
        onPointerDown={(e) => {
          if (e.button === 0) startHold(dir);
        }}
        onPointerUp={stopHold}
        onPointerLeave={stopHold}
        onPointerCancel={stopHold}
        // Pointer presses already stepped on pointerdown; a click with no
        // pointer behind it (detail 0) is the keyboard.
        onClick={(e) => {
          if (e.detail === 0) nudge(dir);
        }}
        className="flex h-11 w-11 shrink-0 touch-none items-center justify-center rounded-lg border border-white/15 bg-white/5 text-[var(--text-primary)] transition-colors hover:border-white/25 hover:bg-white/10 active:scale-[0.95] disabled:pointer-events-none disabled:opacity-30 sm:h-10 sm:w-10"
      >
        <Icon className="h-4 w-4" />
      </button>
    );
  };
  const behind = playerChips - (amount - playerCurrentBet);
  const along = maxAmount > minAmount ? (amount - minAmount) / (maxAmount - minAmount) : 1;

  return (
    // Two groups — choosing the amount, and the shortcuts + confirm — stacked
    // by default; on a short desktop window the stylesheet sets them side by
    // side, and on a phone in four tight rows (see .bet-controls), so the
    // panel doesn't take the table's room.
    <div data-shove={amount === maxAmount}
      className="bet-controls flex w-full min-w-[17.5rem] max-w-md flex-col gap-2.5 rounded-2xl border border-white/10 bg-black/55 p-3 shadow-[0_12px_32px_rgba(0,0,0,0.5)] backdrop-blur-xl duration-200">
      <DocumentFlag name="raising" />
      <div className="bet-controls-group flex flex-col gap-2.5">
      <p className="bet-info text-xs text-[var(--text-secondary)]">
        {currentBetAmount > 0 && (
          <>
            {t.bet.toCall} <span className="text-[var(--text-primary)]">{formatChips(currentBetAmount)}</span>
            {" · "}
          </>
        )}
        {actionLabel === "Raise" ? t.bet.minRaise : t.bet.minBet} <span className="text-[var(--text-primary)]">{formatChips(minAmount)}</span>
        {/* (On a phone, where the line below has no room.) */}
        <span className="bet-keep">{t.bet.keep(<strong>{shortChips(Math.max(0, behind))}</strong>)}</span>
      </p>

      <div className="bet-stepper flex items-center gap-2">
        {stepButton(-1, amount <= minAmount)}
        <input
          type="text"
          inputMode="numeric"
          value={draft ?? String(amount)}
          onFocus={(e) => {
            setDraft(String(amount));
            e.target.select();
          }}
          onChange={(e) => {
            const digitsOnly = e.target.value.replace(/[^\d]/g, "");
            setDraft(digitsOnly);
            if (digitsOnly) setAmount(Number(digitsOnly));
          }}
          onBlur={() => {
            setClamped(Number(draft) || minAmount);
            setDraft(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              const typed = Number(draft ?? amount);
              (e.target as HTMLInputElement).blur();
              if (typed >= minAmount && typed <= maxAmount) onConfirm(typed);
            }
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              setDraft(null);
              nudge(e.key === "ArrowUp" ? 1 : -1);
            }
          }}
          aria-label={t.bet.amount(actionWord)}
          className="w-0 min-w-0 flex-1 rounded-md border border-white/15 bg-black/40 px-2 py-1.5 text-center text-xl font-bold tabular-nums text-[var(--accent-lime)] outline-none focus:border-[var(--accent-lime)]/50"
        />
        {stepButton(1, amount >= maxAmount)}
      </div>

      <input
        aria-label={t.bet.slider}
        type="range"
        min={minAmount}
        max={Math.max(minAmount, maxAmount)}
        value={amount}
        onChange={(e) => setClamped(Number(e.target.value))}
        style={{ "--along": along } as CSSProperties}
        className="bet-slider w-full cursor-pointer"
      />
      </div>

      <div className="bet-controls-group flex flex-col gap-2.5">
      <div className="bet-presets flex gap-1.5">
        {presets.map((opt) => (
          <button
            key={opt.key}
            type="button"
            data-testid={opt.key === "allin" ? "betcontrols-allin-preset" : `betcontrols-preset-${opt.key}`}
            aria-pressed={amount === opt.amount}
            title={`${confirmWord} ${formatChips(opt.amount)}`}
            onClick={() => {
              setDraft(null);
              setClamped(opt.amount);
            }}
            className="flex-1 whitespace-nowrap rounded-lg border border-white/10 bg-white/5 py-2 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-white/20 hover:bg-white/10 hover:text-[var(--text-primary)] active:scale-[0.97] sm:py-1.5"
          >
            {presetWord(opt.label)}
          </button>
        ))}
      </div>

      <p className="bet-controls-behind text-center text-xs text-[var(--text-secondary)]">
        {t.bet.behind(<span className="font-semibold text-[var(--text-primary)]">{formatChips(Math.max(0, behind))}</span>)}
      </p>

      <div className="bet-keys flex gap-2">
        <button
          onClick={onCancel}
          className="min-h-[46px] rounded-lg border border-white/10 px-4 text-sm text-[var(--text-secondary)] transition-colors hover:bg-white/5 sm:min-h-0 sm:py-2"
        >
          {t.common.cancel}
        </button>
        <button
          data-testid="betcontrols-confirm"
          onClick={() => onConfirm(amount)}
          className={cn(
            "min-h-[52px] flex-1 rounded-lg bg-[var(--accent-lime)] text-sm font-semibold text-black transition-transform active:scale-[0.98] sm:min-h-0 sm:py-2"
          )}
        >
          {confirmWord} {formatChips(amount)}
        </button>
      </div>
      </div>
    </div>
  );
}
