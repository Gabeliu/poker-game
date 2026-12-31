"use client";

import { useEffect } from "react";
import { ArrowRight } from "lucide-react";
import { audioManager } from "@/audio/AudioManager";
import { SafeImg } from "@/components/poker/SafeImg";
import { useProgress } from "@/hooks/useBackRoom";
import { useMyUnlocks } from "@/hooks/useRoomStore";
import { STAGES, beatEveryone, gamesWon, type Progress } from "@/lib/backRoom";
import { characterFontVars } from "@/lib/characterFonts";
import type { CharacterId } from "@/lib/characters";
import { isLocked } from "@/lib/entitlements";
import { useT } from "@/lib/i18n/LanguageProvider";
import { getPresentationPrefs, storeCharacter } from "@/lib/presentationPrefs";
import { cn } from "@/lib/utils";
import "./hatch.css";

/**
 * What beating everyone in the Back Room wins: the Kraken, who's been living
 * under the floor the whole time. There's a hatch under the wall of
 * portraits that says so from the first visit; every win says how many are
 * left; and the last one opens it.
 */

/** The hatch on the wall page: an eye in the dark until it's won, and after
 * that, a way to play as whoever came up. */
export function Hatch({ mine }: { mine: CharacterId | null }) {
  const words = useT().backRoom.kraken;
  const progress = useProgress();
  const locked = isLocked("kraken", useMyUnlocks());
  const on = !locked && mine === "kraken";
  return (
    <section className="br-hatch" data-open={!locked || undefined} data-testid="back-room-kraken">
      <span className="hatch-hole" aria-hidden><SafeImg src={`/characters/kraken/${locked ? "head-dark" : "head"}.svg`} /></span>
      <div>
        <strong>{locked ? words.prize : words.yours}</strong>
        <p>{locked ? words.prizeLine : words.yoursLine}</p>
      </div>
      {locked
        ? <b className="hatch-left">{words.toGo(STAGES.length - gamesWon(progress))}</b>
        : (
          <button
            type="button"
            className="hatch-play"
            aria-pressed={on}
            data-testid="back-room-play-kraken"
            onClick={() => {
              if (on) return;
              storeCharacter("kraken");
              audioManager.playStinger("kraken", "select");
            }}
          >
            {on ? words.playing : words.play}
          </button>
        )}
    </section>
  );
}

/** After a game: whether this win opened the hatch, or else how many are
 * still to beat (0 when that's nobody's business: they have it already). */
export function useHatch(before: Progress, won: boolean): { opened: boolean; left: number } {
  const progress = useProgress();
  const locked = isLocked("kraken", useMyUnlocks());
  if (!won || !locked || beatEveryone(before)) return { opened: false, left: 0 };
  return { opened: beatEveryone(progress), left: STAGES.length - gamesWon(progress) };
}

/** On a win that wasn't the last: how far off the Kraken is. */
export function CloserLine({ left }: { left: number }) {
  const words = useT().backRoom.kraken;
  if (!left) return null;
  return <p className="oc-kraken" data-testid="outcome-kraken"><SafeImg src="/characters/kraken/head-dark.svg" />{words.closer(left)}</p>;
}

/** The hatch goes: three knocks from below, the lid flies back, arms come
 * over the edge, and the captain after them. */
export function KrakenReveal({ onDone }: { onDone: () => void }) {
  const t = useT(), words = t.backRoom.kraken, who = t.picker.chars.kraken;
  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const at of still ? [] : [0.35, 0.75, 1.0]) audioManager.play("hatch-knock", { delaySeconds: at });
    if (!still) audioManager.play("hatch-open", { delaySeconds: 1.4 });
    let ticket: number | undefined;
    const timer = setTimeout(() => { ticket = audioManager.playStinger("kraken", "win"); }, still ? 0 : 1_700);
    return () => {
      clearTimeout(timer);
      if (ticket !== undefined) audioManager.stopStinger(ticket);
    };
  }, []);
  const play = () => {
    storeCharacter("kraken");
    audioManager.playConfirm();
    onDone();
  };
  return (
    <section className={cn("br-outcome kr-reveal", characterFontVars)} role="dialog" aria-modal aria-labelledby="kr-reveal-title" data-testid="kraken-reveal">
      <div className="kr-room" aria-hidden>
        <i className="kr-floor" />
        <svg className="kr-hole" viewBox="0 0 600 130"><path d="M78 8H522L596 122H4Z" /></svg>
        <span className="kr-lid" data-way="back"><i /></span>
        <span className="kr-rise">
          <SafeImg className="kr-arm" src="/characters/kraken/arm.svg" />
          <SafeImg className="kr-arm" src="/characters/kraken/arm.svg" />
          <SafeImg className="kr-arm" src="/characters/kraken/arm.svg" />
          <SafeImg className="kr-captain" src="/characters/kraken/portrait.svg" />
        </span>
        <span className="kr-lid" data-way="shut"><i /></span>
      </div>
      <div className="kr-words">
        <p className="br-game">{who.species} · {who.role}</p>
        <h1 id="kr-reveal-title">{words.yours}</h1>
        <blockquote className="br-says">{words.says}</blockquote>
        <p className="kr-line">{words.reveal}</p>
        <div className="oc-keys">
          <button type="button" autoFocus className="opening-action" onClick={play} data-testid="kraken-reveal-play">
            {getPresentationPrefs().character === "kraken" ? words.playing : words.play} <ArrowRight />
          </button>
          <button type="button" className="opening-action opening-join" onClick={onDone} data-testid="kraken-reveal-later">{words.later}</button>
        </div>
      </div>
    </section>
  );
}
