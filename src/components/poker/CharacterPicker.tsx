"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, Lock, Play, Sparkles, X } from "lucide-react";
import { CHARACTERS, type Character, type CharacterId } from "@/lib/characters";
import { canPlay, isLocked, type Entitlement } from "@/lib/entitlements";
import { STAGES, gamesWon } from "@/lib/backRoom";
import { planAbility, planWin, type AbilityKind } from "@/lib/abilityDirector";
import { usePrefersReducedMotion, usePresentationPrefs } from "@/lib/presentationPrefs";
import { characterFontVars, warmCharacterFonts } from "@/lib/characterFonts";
import { warmCharacterArt } from "@/lib/characterAssets";
import { audioManager } from "@/audio/AudioManager";
import { useMusicMood } from "@/hooks/useAudioSettings";
import { useProgress } from "@/hooks/useBackRoom";
import { AbilityBoundary, AbilityShow, type AbilityCue } from "./abilities/AbilityShow";
import { PREMIUM_ENTRANCES } from "./club/premiumEntrances";
import { PlayingCard } from "./PlayingCard";
import { PremiumLock } from "./PremiumLock";
import { SafeImg } from "./SafeImg";
import type { Card } from "@/lib/types";
import { useT } from "@/lib/i18n/LanguageProvider";
import "./character-picker.css";

/** What a character can be seen doing here: the three moves, and for a
 * premium one, the entrance as well. */
type PreviewKind = AbilityKind | "entrance";

const BOARD: Card[] = [{ rank: "A", suit: "hearts" }, { rank: "A", suit: "spades" }, { rank: "K", suit: "hearts" }];

const NONE: readonly Entitlement[] = [];

function Portrait({ c, locked, won }: { c: Character; locked: boolean; won: number }) {
  const t = useT();
  const species = t.picker.chars[c.id]?.species ?? c.species;
  if (c.ready) {
    // One that has to be won is a shape in the dark until it is.
    const sunk = locked && c.earned;
    const src = `/characters/${c.id}/portrait${sunk ? "-dark" : ""}.svg`;
    return (
      <>
        <SafeImg src={src} alt={t.picker.portraitAlt(c.name, species)} />
        {/* Foil: light that passes over the character and nothing else. */}
        {c.premium && !locked && <i className="pick-sheen" style={{ "--art": `url(${src})` } as CSSProperties} />}
        {sunk && (
          <div className="pick-lock pick-sunk" data-testid="earned-lock">
            <strong>{t.picker.earned.tile(won, STAGES.length)}</strong>
            <small>{t.picker.earned.how}</small>
          </div>
        )}
        {locked && !sunk && (
          <div className="pick-lock" data-testid="premium-lock">
            <PremiumLock />
            <strong>{t.picker.lockedShort}</strong>
            <small>{t.picker.premiumOnly}</small>
          </div>
        )}
      </>
    );
  }
  return (
    <div className="pick-unmade">
      <Lock size={28} />
      <strong>{t.picker.inStudio}</strong>
      <span>{t.picker.comingSoon(species)}</span>
    </div>
  );
}

/**
 * A corner of a real table — pot, board and seats drawn with the same class
 * names as the game — where a move previews through the production
 * AbilityShow, so what you see here is exactly what plays at the table,
 * placed by the same rules (it never covers the cards, pot or seats).
 */
function Monitor({ c, take, mode }: { c: Character; take: { kind: AbilityKind; n: number } | null; mode: "full" | "lite" }) {
  const t = useT();
  const stageRef = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  // The node exists once mounted; the performance portals into it.
  useEffect(() => setStage(stageRef.current), []);
  const [done, setDone] = useState<string | null>(null);
  const cue: AbilityCue | null = take && c.ready ? {
    key: `${c.id}-${take.kind}-${take.n}`,
    playerId: "preview-you",
    playerName: t.picker.previewYou,
    self: false,
    character: c,
    kind: take.kind,
    plan: take.kind === "win"
      ? planWin(mode, false, { contested: true, allIn: false })!
      : planAbility(take.kind, mode, false, [], 0)!,
    caption: take.kind === "skill" ? t.picker.previewRaise : take.kind === "ultimate" ? t.picker.previewAllIn : t.picker.previewTake,
  } : null;
  const finish = useCallback((key: string) => setDone(key), []);
  const playing = cue && cue.key !== done ? cue : null;
  return (
    <div className="pick-monitor" ref={stageRef} data-ability-stage>
      <div className="monitor-felt table-dome-surface" aria-hidden />
      <div className="pot-display monitor-pot"><small>{t.picker.pot}</small> 750</div>
      <div className="community-board monitor-board">
        {BOARD.map((card, i) => <PlayingCard key={i} card={card} size="sm" />)}
      </div>
      <div className="player-seat monitor-seat" data-at="left"><div className="seat-panel"><i />Clover <b>2,350</b></div></div>
      <div className="player-seat monitor-seat" data-at="right"><div className="seat-panel"><i />Scout <b>2,350</b></div></div>
      <div className="player-seat monitor-seat" data-at="you" data-player-id="preview-you">
        <div className="seat-panel"><i />{t.picker.previewYou} <b>{playing?.kind === "ultimate" ? 0 : "2,050"}</b></div>
      </div>
      {stage && playing && createPortal(
        <div className="ability-layer">
          <AbilityBoundary key={playing.key} onError={() => finish(playing.key)}>
            <AbilityShow cue={playing} stage={stage} onDone={finish} />
          </AbilityBoundary>
        </div>,
        stage
      )}
      {!playing && <span className="monitor-hint">{t.picker.previewHint}</span>}
    </div>
  );
}

/** A premium character's entrance, over the whole screen as it would be over
 * a table. A tap anywhere (or Escape) ends it early. */
function EntrancePreview({ c, onDone }: { c: Character & { premium: NonNullable<Character["premium"]> }; onDone: () => void }) {
  const t = useT();
  const { Entrance, ms } = PREMIUM_ENTRANCES[c.premium.id];
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; });
  useEffect(() => {
    const ticket = audioManager.playEntrance(c.id);
    const timer = setTimeout(() => done.current(), ms);
    return () => {
      clearTimeout(timer);
      audioManager.stopStinger(ticket);
    };
  }, [c.id, ms]);
  return (
    <div className="pick-entrance" data-testid="entrance-preview" onClick={onDone}>
      <Entrance seed={c.id} line={t.picker.chars[c.id].entrance?.name ?? c.premium.entrance.name} />
    </div>
  );
}

/**
 * Choose your Regular. Purely cosmetic: a character changes how your moves
 * look and sound to everyone at the table, and nothing else. Opens over the
 * home page or the table; at the table a pick made mid-hand takes over at
 * the next deal.
 *
 * Premium characters are here for everyone to look at and preview; only a
 * player who has one unlocked can pick it (and the server checks again).
 * The same goes for one that has to be won (the Kraken), with how to and how
 * far off it is in place of the lock.
 */
export function CharacterPicker({ open, current, last = null, pending, taken = {}, unlocks = NONE, onEarn, onChoose, onClose }: {
  open: boolean;
  /** What this player currently plays as. */
  current: CharacterId | null;
  /** Their previous pick, before they've sat down anywhere (the picker that
   * stands before a table): it opens there, ready to keep or change. */
  last?: CharacterId | null;
  /** A pick waiting for the next deal (at a table, mid-hand). */
  pending?: CharacterId | null;
  /** Regulars someone else at the table already plays, each with who (or
   * "" when the picker isn't told). One Regular per player: these can be
   * looked at and previewed, not picked. */
  taken?: Partial<Record<CharacterId, string>>;
  /** The premium characters this player has, as the server said. */
  unlocks?: readonly Entitlement[];
  /** Off to where a character that has to be won is won. Not at a table:
   * it would mean leaving it. */
  onEarn?: () => void;
  onChoose: (id: CharacterId) => void;
  onClose: () => void;
}) {
  const t = useT();
  const won = gamesWon(useProgress());
  const isTaken = (id: CharacterId) => taken[id] !== undefined && id !== current && id !== pending;
  // Opens on their own Regular, else their last pick, else the first free
  // one, and never on one they can't play.
  const [opening] = useState<CharacterId>(
    () => [current, pending, last, ...CHARACTERS.filter((x) => x.ready).map((x) => x.id)].find(
      (id): id is CharacterId => !!id && canPlay(id, unlocks) && !isTaken(id)
    ) ?? current ?? last ?? "ace"
  );
  const [focus, setFocus] = useState<CharacterId>(opening);
  /** Taps on a locked card: the lock rattles each time. */
  const [rattle, setRattle] = useState(0);
  const [take, setTake] = useState<{ kind: PreviewKind; n: number } | null>(null);
  const roster = useRef<HTMLElement>(null);
  const prefs = usePresentationPrefs();
  const reducedMotion = usePrefersReducedMotion();
  const index = CHARACTERS.findIndex((x) => x.id === focus);
  const c = CHARACTERS[index];
  useMusicMood(open ? "select" : null, "overlay");

  useEffect(() => {
    if (!open) return;
    warmCharacterFonts();
    warmCharacterArt(CHARACTERS.filter((x) => x.ready).map((x) => x.id));
    audioManager.preloadCharacters(CHARACTERS.filter((x) => x.ready).map((x) => x.id));
    // The Regular it opens on (Ace by default) announces itself too.
    if (CHARACTERS.find((x) => x.id === opening)?.ready) audioManager.playStinger(opening, "select");
    // Only on opening, not when the saved pick changes underneath.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const choose = useCallback((id: CharacterId) => {
    setFocus(id);
    setTake(null);
    if (CHARACTERS.find((x) => x.id === id)?.ready) audioManager.playStinger(id, "select");
    else audioManager.play("ui-click", { gain: 0.6 });
  }, []);

  // On a phone the roster is a strip: keep whoever's in focus in sight.
  useEffect(() => {
    const strip = roster.current;
    const tile = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!strip || !tile || strip.scrollWidth <= strip.clientWidth) return;
    strip.scrollTo({ left: tile.offsetLeft - (strip.clientWidth - tile.offsetWidth) / 2, behavior: reducedMotion ? "auto" : "smooth" });
  }, [focus, reducedMotion]);

  // Arrow keys walk the roster like a pad on a select screen; Escape closes.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (take?.kind === "entrance") setTake(null);
        else onClose();
        return;
      }
      const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      choose(CHARACTERS[(index + step + CHARACTERS.length) % CHARACTERS.length].id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, index, choose, onClose, take]);

  if (!open) return null;
  const confirmed = (pending ?? current) === c.id;
  const takenHere = isTaken(c.id);
  const locked = isLocked(c.id, unlocks);
  /** Not theirs yet, and there's a way to change that from here. */
  const toEarn = locked && c.earned && onEarn;
  const onMonitor = take?.kind === "entrance" ? null : (take as { kind: AbilityKind; n: number } | null);
  const holder = taken[c.id];
  const nameOf = (id: CharacterId) => CHARACTERS.find((x) => x.id === id)?.name ?? "";
  const status = pending
    ? t.picker.takesOver(nameOf(pending))
    : current
      ? t.picker.playingAs(nameOf(current))
      : last
        ? t.picker.lastTime(nameOf(last))
        : t.picker.looksOnly;
  const words = t.picker.chars[c.id];
  const card = (kind: PreviewKind) => {
    const move = words[kind];
    return move && (
      <article key={kind} data-kind={kind} aria-current={take?.kind === kind || undefined}>
        <small>{t.picker.moveKind[kind]}</small>
        <h3>{move.name}</h3>
        {move.line && <p>{move.line}</p>}
        <button
          type="button"
          disabled={!c.ready}
          data-testid={`preview-${kind}`}
          onClick={() => {
            setTake((was) => ({ kind, n: (was?.n ?? 0) + 1 }));
            if (kind === "entrance") return;
            audioManager.playStinger(c.id, kind);
            // On a phone the monitor is below the fold: bring it up.
            document.querySelector(".pick-monitor")?.scrollIntoView({
              block: "nearest",
              behavior: reducedMotion ? "auto" : "smooth",
            });
          }}
        >
          <Play size={14} fill="currentColor" />{t.picker.preview}
        </button>
      </article>
    );
  };

  return createPortal(
    <div
      className={`pick ${characterFontVars}`}
      role="dialog"
      aria-modal="true"
      aria-label={t.picker.title}
      data-testid="character-picker"
      data-char={c.id}
      style={{ "--c": c.color, "--d": c.deep } as CSSProperties}
    >
      <div className="pick-bg" aria-hidden>
        <div className="pick-slab" key={c.id} />
        <div className="pick-motif" />
        <div className="pick-names">
          {[0, 1, 2].map((row) => <span key={row}>{Array.from({ length: 6 }, () => c.name).join(" · ")} · </span>)}
        </div>
      </div>

      <header className="pick-top">
        <h1>{t.picker.title}</h1>
        <span className="pick-step" data-testid="character-picker-status">{status}</span>
        <button type="button" className="pick-close" aria-label={t.common.close} onClick={onClose} data-testid="character-picker-close">
          <X size={20} strokeWidth={3} />
        </button>
      </header>

      <section className="pick-hero">
        <div className="pick-portrait" key={c.id} data-locked={(locked && !c.earned) || undefined}>
          <Portrait c={c} locked={locked} won={won} />
        </div>

        <div className="pick-info" key={"i" + c.id} data-premium={c.premium ? "" : undefined} data-earned={c.earned ? "" : undefined}>
          {c.earned && <p className="pick-no" data-testid="character-earned">{locked ? t.picker.earned.edition : t.picker.earned.won}</p>}
          {c.premium && <p className="pick-no pick-edition" data-testid="character-edition"><Sparkles size={13} aria-hidden />{t.picker.edition(c.premium.copies)}</p>}
          <h2>{c.name}</h2>
          <p className="pick-kind">{words.species} <i /> {words.role}</p>
          <p className="pick-blurb">
            {words.blurb}
            {c.premium && <em>{locked ? <><Lock size={12} strokeWidth={3} aria-hidden /> {t.picker.lockedTo(c.premium.copies)}</> : t.picker.unlockedTo}</em>}
            {c.earned && <em>{locked ? <><Lock size={12} strokeWidth={3} aria-hidden /> {t.picker.earned.line(won, STAGES.length)}</> : t.picker.earned.yours}</em>}
          </p>
          <p className="pick-band"><small>{t.picker.houseBand}</small>{words.instrument}</p>

          <div className="pick-moves">{(["skill", "ultimate", "win"] as const).map(card)}</div>
          {c.premium && <div className="pick-moves pick-extra">{card("entrance")}</div>}

          <Monitor c={c} take={c.ready && !reducedMotion ? onMonitor : null} mode={prefs.abilityMode === "lite" ? "lite" : "full"} />

          <button
            type="button"
            className="pick-go"
            data-testid="character-picker-confirm"
            data-locked={(locked && !toEarn) || undefined}
            disabled={!c.ready || takenHere || (locked && !toEarn)}
            aria-pressed={confirmed}
            onClick={() => {
              if (toEarn) return onEarn();
              if (!c.ready || takenHere || locked) return;
              audioManager.playConfirm();
              onChoose(c.id);
            }}
          >
            {!c.ready
              ? t.picker.notPlayable
              : toEarn
                ? <>{t.picker.earned.go} <ArrowRight size={18} strokeWidth={3} aria-hidden /></>
              : locked
                ? <><Lock size={18} strokeWidth={3} aria-hidden /> {t.picker.locked(c.name)}</>
              : takenHere
                ? holder ? t.picker.plays(holder, c.name) : t.picker.taken(c.name)
                : confirmed ? t.picker.selected : t.picker.playAs(c.name)}
          </button>
        </div>
      </section>

      <nav className="pick-roster" aria-label={t.picker.roster} ref={roster}>
        {CHARACTERS.map((r) => {
          const shut = isLocked(r.id, unlocks);
          return (
          <button
            type="button"
            key={r.id}
            aria-pressed={r.id === focus}
            aria-label={!shut ? undefined : r.earned ? t.picker.earned.aria(r.name, won, STAGES.length) : `${r.name}. ${t.picker.locked(r.name)}`}
            data-ready={r.ready}
            data-taken={isTaken(r.id) || undefined}
            data-premium={r.premium ? "" : undefined}
            data-earned={r.earned ? "" : undefined}
            data-locked={shut || undefined}
            data-char={r.id}
            data-testid={`roster-${r.id}`}
            style={{ "--c": r.color, "--d": r.deep } as CSSProperties}
            onClick={() => {
              if (shut) setRattle((n) => n + 1);
              choose(r.id);
            }}
          >
            {r.ready
              ? <SafeImg className="tile-face" src={`/characters/${r.id}/head${shut && r.earned ? "-dark" : ""}.svg`} />
              : <span className="tile-face tile-unmade"><Lock size={16} /></span>}
            <strong>{r.name}</strong>
            {(pending ?? current) === r.id
              ? <em>{t.common.you}</em>
              : isTaken(r.id)
                ? <em className="tile-taken" title={taken[r.id] ? t.picker.plays(taken[r.id]!, r.name) : t.picker.taken(r.name)}>{taken[r.id] || t.picker.takenShort}</em>
                : !current && !pending && last === r.id && <em>{t.picker.last}</em>}
            {r.premium && (
              <span className="tile-premium">
                {shut ? <Lock size={10} strokeWidth={3} aria-hidden /> : <Sparkles size={10} aria-hidden />}
                {t.picker.premium}
              </span>
            )}
            {shut && r.earned && <span className="tile-earned"><Lock size={10} strokeWidth={3} aria-hidden />{t.picker.earned.tile(won, STAGES.length)}</span>}
            {shut && !r.earned && <PremiumLock key={rattle} className={rattle ? "is-rattled" : ""} />}
          </button>
          );
        })}
      </nav>
      {take?.kind === "entrance" && c.premium && (
        <EntrancePreview key={take.n} c={{ ...c, premium: c.premium }} onDone={() => setTake(null)} />
      )}
    </div>,
    document.body
  );
}
