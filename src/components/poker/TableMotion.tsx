"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import type { ClientRoomView } from "@/lib/types";
import { handWinner, tableCues, type HandWinner, type TableCue } from "@/lib/tableMotion";
import { ringPositionForSeat } from "@/lib/seatLayout";
import { shortChips } from "@/lib/format";
import { useT } from "@/lib/i18n/LanguageProvider";
import type { Dict } from "@/lib/i18n";
import { characterById, type Character, type CharacterId } from "@/lib/characters";
import { abilityBeat, abilityLength, planAbility, planWin, type AbilityKind, type AbilityPlan } from "@/lib/abilityDirector";
import { usePrefersReducedMotion, usePresentationPrefs } from "@/lib/presentationPrefs";
import { warmCharacterFonts } from "@/lib/characterFonts";
import { warmCharacterArt } from "@/lib/characterAssets";
import { audioManager } from "@/audio/AudioManager";
import { PokerChip } from "./PokerChip";
import { AbilityBoundary, AbilityShow, type AbilityCue } from "./abilities/AbilityShow";
import { PlacedCue } from "./PlacedCue";
import { useStudioOverrides } from "./studioOverrides";

interface Cue {
  key: string;
  event: TableCue;
  /** A pot stamp cut short: it plays a quick exit, then waits out its life unseen. */
  leaving?: boolean;
  /** Chips that land as a street is dealt: no burst on the pot, where the cards fly. */
  quiet?: boolean;
}

/** Burst lines around lettering. `half` keeps only the left side: your own
 * lettering sits to the left of your cards, and bursts away from them. */
function Impact({ large = false, half = false }: { large?: boolean; half?: boolean }) {
  return (
    <svg className={half ? "impact impact-half" : "impact"} viewBox={half ? "0 0 50 60" : "0 0 100 60"} fill="currentColor">
      <path d="M22 24 5 17 9 12ZM78 24 91 12 95 17ZM20 32 6 37 5 33ZM80 32 95 33 94 37Z" />
      {large && <path d="M33 15 20 3 29 5ZM67 15 71 5 80 3ZM13 41Q14 49 21 49Q14 50 13 59Q12 50 5 49Q12 49 13 41M87 41Q88 49 95 49Q88 50 87 59Q86 50 79 49Q86 49 87 41" />}
    </svg>
  );
}

/** Actions that put chips in under pressure get an exclamation mark. */
const SHOUTED = new Set(["Raise", "Bet", "All in"]);

/** Stamps that land on the pot. A newer one replaces an older one. */
const ON_POT = new Set<TableCue["kind"]>(["showdown", "faceoff", "runit"]);

const SPARK = "M12 0 14.6 9.4 24 12 14.6 14.6 12 24 9.4 14.6 0 12 9.4 9.4Z";

function tier(rank: number) {
  return rank >= 6 ? "crown" : rank >= 3 ? "star" : "snap";
}

/** The face-off's burst: rays, and a spark from each player meeting on the
 * pot. Drawn beneath the board and the seats. */
function FaceoffBurst({ sparks }: { sparks: CSSProperties[] }) {
  return (
    <>
      <div className="faceoff-rays" />
      {sparks.map((style, i) => (
        <i key={i} className="faceoff-spark" style={style}>
          <svg viewBox="0 0 24 24" fill="currentColor"><path d={SPARK} /></svg>
        </i>
      ))}
    </>
  );
}

/** The lettering of a cue: what is kept off the cards (see PlacedCue). */
function Lettering({ event, character, self = false }: { event: TableCue; character?: Character; self?: boolean }) {
  const t = useT();
  if (event.kind === "action") {
    return (
      <>
        {event.label === "All in" && <div className="allin-slashes"><i /><i /><i /></div>}
        {/* A bet is the restrained one: the callout simply wears the
            bettor's colour and mark. */}
        <div className="callout" data-action={event.label} data-char={character?.id}
          style={character ? { "--char": character.color } as CSSProperties : undefined}>
          {event.label === "All in" && <Impact large half={self} />}
          {character && event.label === "Bet" && <i className="callout-mark" />}
          <strong>{t.actions.cue[event.label]}{SHOUTED.has(event.label) && t.actions.shout}</strong>
        </div>
      </>
    );
  }
  if (event.kind === "faceoff") {
    return (
      <>
        <div className="allin-slashes"><i /><i /><i /></div>
        <div className="hand-stamp faceoff-stamp" data-testid="allin-faceoff">
          <Impact large />
          <strong>{t.motion.allIn}</strong>
          <em className="faceoff-tag">{t.motion.showdown}</em>
        </div>
      </>
    );
  }
  if (event.kind === "runit") {
    const twice = event.runs === 2;
    return (
      <div className="hand-stamp runit-stamp" data-runs={event.runs} data-testid="runit-stamp">
        {twice && <strong className="runit-ghost" />}
        <Impact large />
        <strong>{twice ? t.motion.runTwice : t.motion.runOnce}</strong>
        {twice && <em className="runit-x2">×2</em>}
      </div>
    );
  }
  if (event.kind === "showdown") {
    return (
      <div className="hand-stamp" data-tier={tier(event.rank)}>
        <Impact large={event.rank >= 3} />
        {event.rank >= 6 && <svg viewBox="0 0 48 26" fill="currentColor"><path d="M7 23 1 4 16 12 24 0 32 12 47 4 41 23Z"/></svg>}
        <strong>{event.run > 0 && <small>{t.dock.runTag(event.run)} </small>}{event.title === "Royal Flush" ? t.hands.royalFlush : t.hands.categories[event.rank] ?? event.title}</strong>
      </div>
    );
  }
  if (event.kind === "win") {
    return (
      <div className="payout" data-testid="win-float" data-tier={tier(event.rank)}>
        <Impact large={event.rank >= 3} half={self} />
        {/* Chips collected from the pot — not profit, which is what the
            result card's +/− shows. */}
        <strong><small>{t.motion.takes}</small> {shortChips(event.amount)}</strong>
      </div>
    );
  }
  return null;
}

/** The parts of a cue that travel on their own: chips, mucked cards. */
function Loose({ event }: { event: TableCue }) {
  if (event.kind === "action") {
    // Folded cards flick toward the middle; the faded copies trailing them
    // are the motion trail.
    return event.label === "Fold" ? <div className="muck"><i /><i /><i /><i /><i /><i /></div> : null;
  }
  if (event.kind !== "bet" && event.kind !== "win") return null;
  const win = event.kind === "win";
  const count = win ? 4 : event.heavy ? 5 : event.amount >= 100 ? 3 : 2;
  return (
    <>
      <div className="chip-volley" data-heavy={!win && event.heavy}>
        {Array.from({ length: count }, (_, i) => (
          <div className="chip-path" key={i} style={{
            "--index": i,
            "--fan": ((i % 2 ? -1 : 1) * i * (win ? 4 : 3)) + "px",
          } as CSSProperties}>
            <PokerChip size={22} denomination={i === 0 ? event.amount : [25, 100, 1000][i % 3]} />
          </div>
        ))}
      </div>
      {!win && <div className="pot-hit"><Impact large={event.heavy} /></div>}
    </>
  );
}

/** "takes 1,250" — what the winner collected, over both runs. */
function winCaption(won: HandWinner, self: boolean, t: Dict): string {
  return t.motion.winCaption(self, shortChips(won.amount));
}

interface Shows {
  current: AbilityCue | null;
  /** The one just replaced, playing a very short exit. Never more than one. */
  leaving: AbilityCue | null;
  /** When recent performances started (server time), newest last. */
  starts: number[];
}
const NO_SHOWS: Shows = { current: null, leaving: null, starts: [] };

/**
 * An isolated presentation layer. It only ever reacts to the difference
 * between two consecutive authoritative views, and never feeds anything
 * back: React only adds and removes cues, CSS draws every frame, and
 * nothing here can delay, block or reorder what the game does.
 *
 * Remounted (keyed by session) whenever the client resyncs, so the first
 * view after a refresh, reconnect or tab switch only seeds the diff: past
 * actions are never replayed.
 */
export function TableMotion({ room }: { room: ClientRoomView }) {
  const t = useT();
  const [previous, setPrevious] = useState(room);
  const [queue, setQueue] = useState<Cue[]>([]);
  const [shows, setShows] = useState<Shows>(NO_SHOWS);
  const studio = useStudioOverrides();
  const prefs = usePresentationPrefs();
  const systemReducedMotion = usePrefersReducedMotion();
  const mode = studio.mode ?? prefs.abilityMode;
  const reducedMotion = studio.reducedMotion ?? systemReducedMotion;

  const characterOf = (playerId: string): Character | undefined => {
    const c = characterById(room.players.find((p) => p.id === playerId)?.character);
    return c?.ready ? c : undefined;
  };

  if (previous !== room) {
    setPrevious(room);
    const events = tableCues(previous, room);

    // Character performances: at most one at a time, the newest wins. A new
    // one replaces whatever is playing (which gets a 110ms exit), so a burst
    // of raises never queues up behind itself.
    const visible = typeof document === "undefined" || document.visibilityState === "visible";
    // The server's clock when it sent this view: how far apart two moves
    // really were, whatever the network did, and the same on every client.
    const now = room.serverNow;
    let next: AbilityCue | null = null;
    if (visible) {
      events.forEach((event, i) => {
        if (event.kind !== "action") return;
        const kind: AbilityKind | null = event.label === "All in" ? "ultimate" : event.label === "Raise" ? "skill" : null;
        const character = kind && characterOf(event.player);
        const player = room.players.find((p) => p.id === event.player);
        if (!kind || !character || !player || player.seat === null) return;
        let plan = planAbility(kind, mode, reducedMotion, shows.starts, now);
        if (!plan) return;
        // Motion Studio only: a forced size, and a stretched or squeezed clock.
        if (studio.variant) plan = { variant: studio.variant, ms: abilityLength(kind, studio.variant), beat: abilityBeat(kind, studio.variant) };
        if (studio.timeScale) plan = { ...plan, ms: Math.round(plan.ms * studio.timeScale), beat: Math.round(plan.beat * studio.timeScale) };
        const bet = player.currentBet || player.totalCommittedThisHand;
        next = {
          key: `${room.stateVersion}-a${i}`,
          playerId: player.id,
          playerName: player.id === room.you.playerId ? t.common.you : player.displayName,
          self: player.id === room.you.playerId,
          character,
          kind,
          plan,
          timeScale: studio.timeScale,
          caption: kind === "ultimate" ? t.motion.captionAllIn(shortChips(bet)) : t.motion.captionRaise(shortChips(player.currentBet)),
        };
      });

      // The hand is over: the biggest winner's Regular celebrates, taking
      // over from anything still playing. It's the hand's last word.
      const won = handWinner(previous, room);
      const winner = won ? room.players.find((p) => p.id === won.player) : undefined;
      const winnerCharacter = won ? characterOf(won.player) : undefined;
      if (won && winner && winner.seat !== null && winnerCharacter) {
        let plan: AbilityPlan | null = planWin(mode, reducedMotion, { contested: won.contested, allIn: won.allIn });
        if (plan && studio.variant) plan = { variant: studio.variant, ms: abilityLength("win", studio.variant), beat: abilityBeat("win", studio.variant) };
        if (plan && studio.timeScale) plan = { ...plan, ms: Math.round(plan.ms * studio.timeScale), beat: Math.round(plan.beat * studio.timeScale) };
        if (plan) {
          const self = winner.id === room.you.playerId;
          next = {
            key: `${room.stateVersion}-win`,
            playerId: winner.id,
            playerName: self ? t.common.you : winner.displayName,
            self,
            character: winnerCharacter,
            kind: "win",
            plan,
            timeScale: studio.timeScale,
            caption: winCaption(won, self, t),
          };
        }
      }
    }
    if (next) {
      const cue: AbilityCue = next;
      setShows({
        current: cue,
        leaving: shows.current,
        starts: [...shows.starts.filter((t) => now - t < 10_000), now].slice(-6),
      });
    } else if (shows.current && shows.current.kind !== "win" && previous.hand.handNumber !== room.hand.handNumber) {
      // A move belongs to its hand. A win plays out: its strip is clear of
      // the new deal, and a host quick on the button used to cut it off.
      setShows({ ...shows, current: null, leaving: shows.current });
    }

    // A street being dealt clears the pot: whatever is still stamped there
    // gets out of the way before the cards fly through.
    const dealt = previous.hand.handNumber === room.hand.handNumber && (
      room.hand.communityCards.length > previous.hand.communityCards.length ||
      (room.hand.secondBoard?.communityCards.length ?? 0) > (previous.hand.secondBoard?.communityCards.length ?? 0));
    const fresh: Cue[] = events.map((event, i) => ({ event, key: room.stateVersion + "-" + i, quiet: dealt && event.kind === "bet" }));
    let retained = previous.hand.handNumber === room.hand.handNumber
      ? queue.filter(({ event }) => !("player" in event) ||
          room.players.some(p => p.id === event.player && p.seat !== null))
      : [];
    // Two stamps never pile up on the pot: a decision made quickly cuts the
    // face-off short, and the result cuts a run-it stamp short.
    if (events.some(e => ON_POT.has(e.kind))) {
      retained = retained.filter(({ event }) => event.kind !== "faceoff" && event.kind !== "runit");
    }
    if (events.length) {
      retained = retained.filter(({ event }) => event.kind !== "action" ||
        (!room.hand.result && !events.some(e => e.kind === "action" && e.player === event.player)));
    }
    if (dealt) {
      retained = retained.map((cue) =>
        ON_POT.has(cue.event.kind) && !cue.leaving ? { ...cue, leaving: true }
        : cue.event.kind === "bet" && !cue.quiet ? { ...cue, quiet: true }
        : cue);
    }
    // A player's cards turning face up clears their seat at once: nothing
    // still playing there is left over the cards as they flip.
    const revealed = new Set(room.players
      .filter((p) => p.id !== room.you.playerId && p.holeCardsRevealed &&
        !previous.players.find((q) => q.id === p.id)?.holeCardsRevealed)
      .map((p) => p.id));
    if (revealed.size) retained = retained.filter(({ event }) => !("player" in event) || !revealed.has(event.player));
    if (fresh.length || retained.length !== queue.length || retained.some((cue, i) => cue !== queue[i])) setQueue([...retained, ...fresh]);
  }

  // The character's instrument plays under their performance — over the
  // music, never instead of it (see AudioManager.playStinger).
  const playing = shows.current;
  const withAudio = studio.audio ?? true;
  const stinger = useRef<{ key: string; ticket: number } | null>(null);
  useEffect(() => {
    if (playing && withAudio) {
      stinger.current = { key: playing.key, ticket: audioManager.playStinger(playing.character.id, playing.kind, playing.plan.variant) };
    }
    // Once per performance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing?.key]);

  const finish = useCallback((key: string) => {
    // A show that ends (early or on time) takes its instrument with it; one
    // replaced by the next show has already handed over.
    if (stinger.current?.key === key) {
      audioManager.stopStinger(stinger.current.ticket);
      stinger.current = null;
    }
    setShows((s) => {
      if (s.current?.key === key) return { ...s, current: null };
      if (s.leaving?.key === key) return { ...s, leaving: null };
      return s;
    });
  }, []);

  // Decode the seated Regulars' art before their first move.
  const castKey = [...new Set(room.players.flatMap((p) => (p.character ? [p.character] : [])))].sort().join(",");
  useEffect(() => {
    if (castKey) warmCharacterArt(castKey.split(",") as CharacterId[]);
  }, [castKey]);

  // The performance layer lives on the stage (outside the scaled table), so
  // it can use the free space around the table as well as on it.
  const anchor = useRef<HTMLSpanElement>(null);
  const [stage, setStage] = useState<HTMLElement | null>(null);
  // The dare ticket steps aside while a Regular performs: on a phone the
  // show often has to use the same strip of table.
  const performing = !!shows.current;
  useEffect(() => {
    if (stage) stage.toggleAttribute("data-ability-on", performing);
  }, [stage, performing]);
  useEffect(() => {
    const el = anchor.current?.closest<HTMLElement>(".table-stage, [data-ability-stage]") ?? null;
    // Found once the table is in the document.
    setStage(el);
    warmCharacterFonts();
  }, []);

  // What is playing on the table, for the stylesheet: "showdown", "allin"...
  // An attribute rather than :has() rules, which would make every element
  // added anywhere on the page restyle the whole page.
  const cueKinds = [...new Set(queue.flatMap(({ event }) =>
    event.kind === "action" && event.label === "All in" ? ["action", "allin"] : [event.kind]))].sort().join(" ");
  useLayoutEffect(() => {
    const table = anchor.current?.closest<HTMLElement>(".poker-table");
    if (!table) return;
    if (cueKinds) table.dataset.cues = cueKinds;
    else delete table.dataset.cues;
  }, [cueKinds]);
  useLayoutEffect(() => {
    const table = anchor.current?.closest<HTMLElement>(".poker-table");
    return () => { if (table) delete table.dataset.cues; };
  }, []);

  const mySeat = room.players.find(p => p.id === room.you.playerId)?.seat ?? null;
  return <>
    <span ref={anchor} hidden />
    {/* Where PlacedCue measures lettering: always there, empty but for that
        instant, and outside every size container (the stage is one), so
        measuring restyles nothing else. It wears the game's class so the
        lettering inside it is styled exactly as at the table. */}
    {stage && createPortal(<div className="game-client cue-sandbox" aria-hidden="true" />, document.body)}
    {stage && createPortal(<>
      <div className="ability-layer" data-testid="ability-layer">
        {shows.leaving && (
          <AbilityBoundary key={shows.leaving.key} onError={() => finish(shows.leaving!.key)}>
            <AbilityShow cue={shows.leaving} stage={stage} leaving onDone={finish} />
          </AbilityBoundary>
        )}
        {shows.current && (
          <AbilityBoundary key={shows.current.key} onError={() => finish(shows.current!.key)}>
            <AbilityShow cue={shows.current} stage={stage} onDone={finish} />
          </AbilityBoundary>
        )}
      </div>
    </>, stage)}
    {queue.map(({ key, event, leaving, quiet }) => {
    const id = "player" in event ? event.player : null;
    const seat = room.players.find(p => p.id === id)?.seat;
    if (id && seat == null) return null;
    const self = id !== null && id === room.you.playerId;
    const at = (playerId: string) => {
      const s = room.players.find(p => p.id === playerId)?.seat;
      return playerId === room.you.playerId || s == null ? { xPct: 50, yPct: 91 } : ringPositionForSeat(s, mySeat);
    };
    const pos = self || seat == null ? { xPct: 50, yPct: 91 } : ringPositionForSeat(seat, mySeat);
    const done = () => setQueue(q => q.filter(item => item.key !== key));
    if (ON_POT.has(event.kind)) {
      // The face-off's sparks start at each player and travel to the pot.
      const sparks = event.kind === "faceoff" ? event.players.map((playerId) => {
        const from = at(playerId);
        return {
          "--from-x": `calc(${from.xPct}cqw - 50cqw)`,
          "--from-y": `calc(${from.yPct}cqh - var(--pot-y, 38cqh))`,
          "--spark": characterOf(playerId)?.color,
        } as CSSProperties;
      }) : null;
      return (
        <PlacedCue key={key} role="pot" kind={event.kind} leaving={leaving} onDone={done} under={sparks && <FaceoffBurst sparks={sparks} />}>
          <Lettering event={event} />
        </PlacedCue>
      );
    }
    const seatStyle = { "--seat-x": pos.xPct + "cqw", "--seat-y": pos.yPct + "cqh" } as CSSProperties;
    const character = id ? characterOf(id) : undefined;
    if (event.kind === "bet") {
      // Just chips: nothing to keep off the cards.
      return (
        <div key={key} className="table-cue" aria-hidden="true" data-cue={event.kind} data-self={self}
          data-quiet={quiet || undefined} style={seatStyle}
          onAnimationEnd={e => {
            if (e.target === e.currentTarget) done();
          }}>
          <Loose event={event} />
        </div>
      );
    }
    // Someone whose cards are face up: their lettering starts below them.
    const cardsUp = !self && !!room.players.find(p => p.id === id)?.holeCardsRevealed;
    return (
      <PlacedCue key={key} role="seat" kind={event.kind} style={seatStyle} onDone={done}
        attrs={{ "data-at": id ?? undefined, "data-self": String(self), "data-cards-up": cardsUp || undefined }}
        loose={<Loose event={event} />}>
        <Lettering event={event} character={character} self={self} />
      </PlacedCue>
    );
    })}
  </>;
}
