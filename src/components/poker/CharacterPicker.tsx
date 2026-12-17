"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Lock, Play, X } from "lucide-react";
import { CHARACTERS, type Character, type CharacterId } from "@/lib/characters";
import { planAbility, planWin, type AbilityKind } from "@/lib/abilityDirector";
import { usePrefersReducedMotion, usePresentationPrefs } from "@/lib/presentationPrefs";
import { characterFontVars, warmCharacterFonts } from "@/lib/characterFonts";
import { warmCharacterArt } from "@/lib/characterAssets";
import { audioManager } from "@/audio/AudioManager";
import { useMusicMood } from "@/hooks/useAudioSettings";
import { AbilityBoundary, AbilityShow, type AbilityCue } from "./abilities/AbilityShow";
import { PlayingCard } from "./PlayingCard";
import { SafeImg } from "./SafeImg";
import type { Card } from "@/lib/types";
import "./character-picker.css";

const BOARD: Card[] = [{ rank: "A", suit: "hearts" }, { rank: "A", suit: "spades" }, { rank: "K", suit: "hearts" }];

function Portrait({ c }: { c: Character }) {
  if (c.ready) return <SafeImg src={`/characters/${c.id}/portrait.svg`} alt={`${c.name} the ${c.species.toLowerCase()}`} />;
  return (
    <div className="pick-unmade">
      <Lock size={28} />
      <strong>In the studio</strong>
      <span>{c.species} · coming soon</span>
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
  const stageRef = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  // The node exists once mounted; the performance portals into it.
  useEffect(() => setStage(stageRef.current), []);
  const [done, setDone] = useState<string | null>(null);
  const cue: AbilityCue | null = take && c.ready ? {
    key: `${c.id}-${take.kind}-${take.n}`,
    playerId: "preview-you",
    playerName: "You",
    self: false,
    character: c,
    kind: take.kind,
    plan: take.kind === "win"
      ? planWin(mode, false, { contested: true, allIn: false, busy: false })!
      : planAbility(take.kind, mode, false, [], 0)!,
    caption: take.kind === "skill" ? "Raise to 300" : take.kind === "ultimate" ? "All in 2,350" : "take 750",
  } : null;
  const finish = useCallback((key: string) => setDone(key), []);
  const playing = cue && cue.key !== done ? cue : null;
  return (
    <div className="pick-monitor" ref={stageRef} data-ability-stage>
      <div className="monitor-felt table-dome-surface" aria-hidden />
      <div className="pot-display monitor-pot"><small>Pot</small> 750</div>
      <div className="community-board monitor-board">
        {BOARD.map((card, i) => <PlayingCard key={i} card={card} size="sm" />)}
      </div>
      <div className="player-seat monitor-seat" data-at="left"><div className="seat-panel"><i />Clover <b>2,350</b></div></div>
      <div className="player-seat monitor-seat" data-at="right"><div className="seat-panel"><i />Scout <b>2,350</b></div></div>
      <div className="player-seat monitor-seat" data-at="you" data-player-id="preview-you">
        <div className="seat-panel"><i />You <b>{playing?.kind === "ultimate" ? 0 : "2,050"}</b></div>
      </div>
      {stage && playing && createPortal(
        <div className="ability-layer">
          <AbilityBoundary key={playing.key} onError={() => finish(playing.key)}>
            <AbilityShow cue={playing} stage={stage} onDone={finish} />
          </AbilityBoundary>
        </div>,
        stage
      )}
      {!playing && <span className="monitor-hint">Preview a move</span>}
    </div>
  );
}

/**
 * Choose your Regular. Purely cosmetic: a character changes how your moves
 * look and sound to everyone at the table, and nothing else. Opens over the
 * home page or the table; at the table a pick made mid-hand takes over at
 * the next deal.
 */
export function CharacterPicker({ open, current, last = null, pending, taken = {}, onChoose, onClose }: {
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
  onChoose: (id: CharacterId) => void;
  onClose: () => void;
}) {
  const isTaken = (id: CharacterId) => taken[id] !== undefined && id !== current && id !== pending;
  // Opens on their own Regular, else their last pick, else the first free one.
  const [opening] = useState<CharacterId>(
    () => [current, pending, last, ...CHARACTERS.filter((x) => x.ready).map((x) => x.id)].find(
      (id): id is CharacterId => !!id && CHARACTERS.some((x) => x.id === id && x.ready) && !isTaken(id)
    ) ?? current ?? last ?? "ace"
  );
  const [focus, setFocus] = useState<CharacterId>(opening);
  const [take, setTake] = useState<{ kind: AbilityKind; n: number } | null>(null);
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

  // Arrow keys walk the roster like a pad on a select screen; Escape closes.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      choose(CHARACTERS[(index + step + CHARACTERS.length) % CHARACTERS.length].id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, index, choose, onClose]);

  if (!open) return null;
  const confirmed = (pending ?? current) === c.id;
  const takenHere = isTaken(c.id);
  const holder = taken[c.id];
  const status = pending
    ? `${CHARACTERS.find((x) => x.id === pending)?.name} takes over next hand`
    : current
      ? `Playing as ${CHARACTERS.find((x) => x.id === current)?.name}`
      : last
        ? `Last time: ${CHARACTERS.find((x) => x.id === last)?.name} · looks only`
        : "Looks only · no effect on play";

  return createPortal(
    <div
      className={`pick ${characterFontVars}`}
      role="dialog"
      aria-modal="true"
      aria-label="Choose your Regular"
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
        <h1>Choose your Regular</h1>
        <span className="pick-step" data-testid="character-picker-status">{status}</span>
        <button type="button" className="pick-close" aria-label="Close" onClick={onClose} data-testid="character-picker-close">
          <X size={20} strokeWidth={3} />
        </button>
      </header>

      <section className="pick-hero">
        <div className="pick-portrait" key={c.id}>
          <Portrait c={c} />
        </div>

        <div className="pick-info" key={"i" + c.id}>
          <p className="pick-no">{String(index + 1).padStart(2, "0")} <span>/ 08</span></p>
          <h2>{c.name}</h2>
          <p className="pick-kind">{c.species} <i /> {c.role}</p>
          <p className="pick-blurb">{c.blurb}</p>
          <p className="pick-band"><small>House band</small>{c.instrument}</p>

          <div className="pick-moves">
            {(["skill", "ultimate", "win"] as const).map((kind) => {
              const move = c[kind];
              return (
                <article key={kind} data-kind={kind} aria-current={take?.kind === kind || undefined}>
                  <small>{kind === "skill" ? "Raise · skill" : kind === "ultimate" ? "All in · ultimate" : "Takes the pot · win"}</small>
                  <h3>{move.name}</h3>
                  {move.line && <p>{move.line}</p>}
                  <button
                    type="button"
                    disabled={!c.ready}
                    data-testid={`preview-${kind}`}
                    onClick={() => {
                      setTake((t) => ({ kind, n: (t?.n ?? 0) + 1 }));
                      audioManager.playStinger(c.id, kind);
                      // On a phone the monitor is below the fold: bring it up.
                      document.querySelector(".pick-monitor")?.scrollIntoView({
                        block: "nearest",
                        behavior: reducedMotion ? "auto" : "smooth",
                      });
                    }}
                  >
                    <Play size={14} fill="currentColor" />Preview
                  </button>
                </article>
              );
            })}
          </div>

          <Monitor c={c} take={c.ready && !reducedMotion ? take : null} mode={prefs.abilityMode === "lite" ? "lite" : "full"} />

          <button
            type="button"
            className="pick-go"
            data-testid="character-picker-confirm"
            disabled={!c.ready || takenHere}
            aria-pressed={confirmed}
            onClick={() => {
              if (!c.ready || takenHere) return;
              audioManager.playConfirm();
              onChoose(c.id);
            }}
          >
            {!c.ready
              ? "Not playable yet"
              : takenHere
                ? holder ? `${holder} plays ${c.name}` : `${c.name} is taken`
                : confirmed ? "Selected" : `Play as ${c.name}`}
          </button>
        </div>
      </section>

      <nav className="pick-roster" aria-label="The Regulars">
        {CHARACTERS.map((r, i) => (
          <button
            type="button"
            key={r.id}
            aria-pressed={r.id === focus}
            data-ready={r.ready}
            data-taken={isTaken(r.id) || undefined}
            data-testid={`roster-${r.id}`}
            style={{ "--c": r.color, "--d": r.deep } as CSSProperties}
            onClick={() => choose(r.id)}
          >
            {r.ready
              ? <SafeImg className="tile-face" src={`/characters/${r.id}/head.svg`} />
              : <span className="tile-face tile-unmade"><Lock size={16} /></span>}
            <span className="tile-no">{String(i + 1).padStart(2, "0")}</span>
            <strong>{r.name}</strong>
            {(pending ?? current) === r.id
              ? <em>You</em>
              : isTaken(r.id)
                ? <em className="tile-taken" title={taken[r.id] ? `${taken[r.id]} plays ${r.name}` : `${r.name} is taken`}>{taken[r.id] || "Taken"}</em>
                : !current && !pending && last === r.id && <em>Last</em>}
          </button>
        ))}
      </nav>
    </div>,
    document.body
  );
}
