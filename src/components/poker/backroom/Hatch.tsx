"use client";

import { audioManager } from "@/audio/AudioManager";
import { SafeImg } from "@/components/poker/SafeImg";
import { useProgress } from "@/hooks/useBackRoom";
import { useMyUnlocks } from "@/hooks/useRoomStore";
import { STAGES, beatEveryone, gamesWon, type Progress } from "@/lib/backRoom";
import type { CharacterId } from "@/lib/characters";
import { isLocked } from "@/lib/entitlements";
import { useT } from "@/lib/i18n/LanguageProvider";
import { storeCharacter } from "@/lib/presentationPrefs";
import "./hatch.css";

/**
 * What beating everyone in the Back Room wins: the Kraken, who's been living
 * under the floor the whole time. There's a hatch under the wall of
 * portraits that says so from the first visit; every win says how many are
 * left; and the last one opens it (KrakenReveal.tsx).
 */

/** The hatch on the wall page: an eye in the dark until it's won, and after
 * that, a way to play as whoever came up, or to hear it all again. */
export function Hatch({ mine, onOpen }: { mine: CharacterId | null; onOpen: () => void }) {
  const words = useT().backRoom.kraken;
  const progress = useProgress();
  const locked = isLocked("kraken", useMyUnlocks());
  const on = !locked && mine === "kraken";
  return (
    <section className="br-hatch" data-open={!locked || undefined} data-testid="back-room-kraken">
      <span className="hatch-hole" aria-hidden><SafeImg src={`/characters/kraken/${locked ? "head-dark" : "head"}.svg`} /></span>
      <div>
        <strong>{locked ? words.prize : words.yours}</strong>
        {locked
          ? <p>{words.prizeLine}</p>
          : <button type="button" className="hatch-again" onClick={onOpen} data-testid="back-room-hatch-again">{words.again}</button>}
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
