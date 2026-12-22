"use client";

import { useState } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { ArrowRight, Check, Copy, X } from "lucide-react";
import { audioManager } from "@/audio/AudioManager";
import { getProgress, handInTicket, takeTicket, useProgress, useTicket } from "@/hooks/useBackRoom";
import { STAGES, gamesWon } from "@/lib/backRoom";
import type { TicketError } from "@/lib/backRoomTicket";
import { useT } from "@/lib/i18n/LanguageProvider";

const click = () => audioManager.play("ui-click", { gain: 0.7 });

/**
 * The coat check by the door of the Back Room: leave your wins with the
 * house, get a paper ticket ("FOX-4821"), and hand it in on another device
 * to have them there too. How far you've got is on the button.
 */
export function CoatCheck() {
  const words = useT().backRoom;
  const t = words.coat;
  const progress = useProgress();
  const ticket = useTicket();
  const won = gamesWon(progress);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TicketError | null>(null);
  const [typed, setTyped] = useState("");
  const [back, setBack] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  const ask = async (work: () => Promise<TicketError | null>) => {
    if (busy) return;
    click();
    setBusy(true);
    setError(null);
    setBack(null);
    setCopied(false);
    const wrong = await work();
    setBusy(false);
    setError(wrong);
    return wrong === null;
  };
  const handIn = async () => {
    if (!typed.trim()) return;
    if (!(await ask(() => handInTicket(typed)))) return;
    setTyped("");
    setBack(gamesWon(getProgress()));
  };
  const copy = async () => {
    if (!ticket) return;
    click();
    // Without a clipboard it's there to be read, and can be selected.
    await navigator.clipboard?.writeText(ticket).then(() => setCopied(true), () => {});
  };

  return (
    <DialogPrimitive.Root onOpenChange={() => { click(); setError(null); setBack(null); setCopied(false); }}>
      <DialogPrimitive.Trigger
        className="br-coat"
        data-testid="coat-check"
        data-nudge={(won > 0 && !ticket) || undefined}
        aria-label={`${t.title} (${words.progressLong(won, STAGES.length)})`}
        title={t.title}
      >
        <span className="br-count" data-testid="back-room-progress">{words.progress(won, STAGES.length)}</span>
        <Hanger />
        <span className="br-coat-label">{t.title}</span>
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="coat-shade" />
        <DialogPrimitive.Content className="coat-check" data-testid="coat-dialog" aria-describedby="coat-line">
          <header>
            <Hanger />
            <DialogPrimitive.Title>{t.title}</DialogPrimitive.Title>
            <DialogPrimitive.Close className="coat-close" aria-label={t.close}><X /></DialogPrimitive.Close>
          </header>
          <p id="coat-line">{ticket ? t.keep : t.line}</p>
          {ticket ? (
            <div className="coat-ticket">
              <span>
                <small>{t.yours}</small>
                <strong data-testid="coat-code">{ticket}</strong>
              </span>
              <button type="button" onClick={() => void copy()} data-testid="coat-copy">
                {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
                <span aria-live="polite">{copied ? t.copied : t.copy}</span>
              </button>
            </div>
          ) : (
            <button type="button" className="coat-take" disabled={busy} onClick={() => void ask(takeTicket)} data-testid="coat-take">
              {t.take} <ArrowRight aria-hidden />
            </button>
          )}
          <form onSubmit={(e) => { e.preventDefault(); void handIn(); }}>
            <label htmlFor="coat-code">{ticket ? t.other : t.have}</label>
            <div>
              <input
                id="coat-code"
                value={typed}
                onChange={(e) => { setTyped(e.target.value); setError(null); }}
                placeholder="FOX-4821"
                autoComplete="off"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                maxLength={20}
                aria-invalid={error === "unknown" || undefined}
                data-testid="coat-input"
              />
              <button type="submit" disabled={busy || !typed.trim()} data-testid="coat-hand-in">{t.handIn}</button>
            </div>
          </form>
          <p className="coat-said" role="status" data-error={error ?? undefined} data-testid="coat-said">
            {error ? t.errors[error] : back !== null ? t.back(back, STAGES.length) : t.kept}
          </p>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function Hanger() {
  return (
    <svg className="coat-hanger" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M9.3 6.2a2.7 2.7 0 1 1 3.900 2.400c-.8.4-1.200.9-1.200 1.800L2.800 16.600c-1.100.8-.6 2.400.8 2.400h16.800c1.400 0 1.900-1.600.8-2.400L12 10.400" />
    </svg>
  );
}
