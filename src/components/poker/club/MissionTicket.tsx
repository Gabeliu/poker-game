"use client";

import { useLayoutEffect, useRef, type CSSProperties, type RefObject } from "react";
import { Check } from "lucide-react";
import { dareById, dareOutlook, repProgress, repTier } from "@/lib/club";
import { characterById } from "@/lib/characters";
import type { ClientRoomView } from "@/lib/types";
import { useT } from "@/lib/i18n/LanguageProvider";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SafeImg } from "../SafeImg";
import { findClearSpot } from "./clearSpot";

const WALL_SPOTS = ["tl", "top", "bl", "br"] as const;
const WALL_FITS = ["full", "compact", "mini"] as const;
/** Its lean there, in degrees (`.dare-ticket` in table-fun.css). */
const WALL_TILT = 2.5;
/** Room to leave round its corners. */
const WALL_GAP = 3;
/** On a phone it's a strip in a place of its own, whoever's sitting where:
 * always there, always with its words. Upright, that's a lane the stage keeps
 * above the table (`data-mission`, table-club.css); on its side, the rail
 * between the corner button and the seat straight across. */
const UPRIGHT = "(max-width: 767px) and (orientation: portrait), (max-width: 767px) and (min-height: 521px)";
const SIDEWAYS = "(orientation: landscape) and (max-height: 520px)";

/** On anything bigger it's pinned to the first free spot on the wall
 * (findClearSpot), tried again whenever the room or the window changes. */
function useWallSpot(ref: RefObject<HTMLElement | null>, version: number) {
  useLayoutEffect(() => {
    const el = ref.current;
    // (Not offsetParent: that is null while the ticket is hidden.)
    const stage = el?.closest<HTMLElement>(".table-stage") ?? null;
    if (!el || !stage) return;
    const upright = window.matchMedia(UPRIGHT), sideways = window.matchMedia(SIDEWAYS);
    const place = () => {
      const lane = sideways.matches ? "rail" : upright.matches ? "lane" : null;
      if (!lane) return findClearSpot(el, stage, WALL_FITS, WALL_SPOTS, WALL_GAP, WALL_TILT);
      el.dataset.fit = "strip";
      el.dataset.spot = lane;
    };
    place();
    // Again once the deal and the seats' own entrances have settled.
    const later = [setTimeout(place, 450), setTimeout(place, 1400)];
    const resize = new ResizeObserver(() => place());
    resize.observe(stage);
    return () => {
      later.forEach(clearTimeout);
      resize.disconnect();
    };
  }, [ref, version]);
}

/** Whether this table sets missions at all: nobody's there to earn Rep from
 * in the Back Room or at the Academy. The stage makes room for the ticket. */
export const hasMissions = (room: ClientRoomView) => !room.run && !room.academy;

/**
 * The hand's mission ("dare" in the code), set by one of the Regulars. Win a
 * pot the way it says for Rep. It turns lime once your own cards are what it
 * asks for, and gets stamped when someone does it. It never covers the game;
 * tap it for what counts, and how your night's Rep is going.
 */
export function DareTicket({ room }: { room: ClientRoomView }) {
  const t = useT();
  const ref = useRef<HTMLButtonElement>(null);
  const { hand } = room;
  const dare = room.club?.dare;
  const live = Boolean(dare && hand.handNumber > 0 && dare.handNumber === hand.handNumber);
  useWallSpot(ref, live ? room.stateVersion : -1);
  if (!dare || !live) return null;
  const def = dareById(dare.id);
  const patron = characterById(def?.patron);
  if (!def || !patron) return null;

  const me = room.players.find((p) => p.id === room.you.playerId);
  const doneBy = dare.doneBy.map((id) => room.players.find((p) => p.id === id)?.displayName).filter(Boolean);
  const outlook = dareOutlook(def.id, {
    done: Boolean(me && dare.doneBy.includes(me.id)),
    playing: me?.handStatus === "active" || me?.handStatus === "all-in",
    over: hand.phase === "hand-complete",
    hole: room.you.holeCards,
    boardCount: hand.communityCards.length,
    inBlind: me != null && me.seat !== null && (me.seat === hand.smallBlindSeat || me.seat === hand.bigBlindSeat),
    potBlinds: room.players.reduce((sum, p) => sum + p.totalCommittedThisHand, 0) / room.settings.bigBlind,
  });
  const words = t.club.dares[def.id] ?? def;
  const head = <SafeImg className="dare-head" src={`/characters/${patron.id}/${doneBy.length ? "head-win" : "head"}.svg`} alt="" />;
  const rep = (me && room.club?.rep[me.id]) || 0;
  const progress = repProgress(rep);
  const colours = { "--c": patron.color, "--d": patron.deep } as CSSProperties;

  return (
    <Popover key={dare.handNumber}>
      <PopoverTrigger asChild>
        <button
          ref={ref}
          type="button"
          className="dare-ticket"
          data-testid="dare-ticket"
          data-dare={def.id}
          data-outlook={doneBy.length ? "done" : outlook}
          style={colours}
          aria-label={[t.club.dareAria(patron.name, words.title, def.rep), doneBy.length ? t.club.doneBy(doneBy.join(t.common.listSep)) : outlook === "fits" ? t.club.dareFits : ""].filter(Boolean).join(" ")}
        >
          {head}
          <span className="dare-text">
            <span className="dare-kicker">
              {doneBy.length ? t.club.doneBy(doneBy.join(t.common.listSep)) : outlook === "fits" ? <><Check aria-hidden />{t.club.dareFits}</> : t.club.dareKicker(patron.name)}
            </span>
            <strong>{words.title}</strong>
            <span className="dare-line">{t.club.quote(words.line)}</span>
          </span>
          <b className="dare-prize">+{def.rep}★</b>
          {doneBy.length > 0 && <span className="dare-stamp">{t.club.dareCleared}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent side="bottom" sideOffset={10} collisionPadding={10} className="mission-card" data-testid="mission-card" style={colours}>
        <div className="mission-top">
          {head}
          <div>
            <span className="dare-kicker">{t.club.dareKicker(patron.name)}</span>
            <strong>{words.title}</strong>
          </div>
          <b className="dare-prize">+{def.rep}★</b>
        </div>
        <p className="mission-quote">{t.club.quote(words.line)}</p>
        {def.needsCards && <p className="mission-rule">{t.club.dareShow}</p>}
        <p className="mission-standing" data-outlook={outlook}>
          {outlook === "off" && doneBy.length ? t.club.doneBy(doneBy.join(t.common.listSep)) : t.club.dareOutlook[outlook]}
        </p>
        {me && (
          <div className="mission-rep">
            <p><b>★{rep}</b> {t.club.titles[repTier(rep)]}<small>{progress ? t.club.repNext(progress.toGo, t.club.titles[progress.next]) : t.club.repTop}</small></p>
            <span className="mission-bar" aria-hidden><i style={{ width: `${Math.round((progress?.share ?? 1) * 100)}%` }} /></span>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
