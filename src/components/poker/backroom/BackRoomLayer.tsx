"use client";

import { useEffect, useLayoutEffect, useState, type CSSProperties } from "react";
import { ArrowLeft, ArrowRight, RotateCcw } from "lucide-react";
import { audioManager } from "@/audio/AudioManager";
import { SafeImg } from "@/components/poker/SafeImg";
import { getProgress, recordResult, useProgress } from "@/hooks/useBackRoom";
import { BOSS, STAGES, TELLS, hasTell, knowsTell, type RunState } from "@/lib/backRoom";
import { characterById, type CharacterId } from "@/lib/characters";
import { characterFontVars, warmCharacterFonts } from "@/lib/characterFonts";
import { formatChips } from "@/lib/format";
import { useT } from "@/lib/i18n/LanguageProvider";
import type { ClientRoomView } from "@/lib/types";
import { cn } from "@/lib/utils";
import { BossOutcome, BossVersus, SecondCase } from "./Boss";
import { CloserLine, useHatch } from "./Hatch";
import { KrakenReveal } from "./KrakenReveal";
import { StageFigure, stageColours, stageName } from "./StageArt";
import "./back-room.css";

/** The winner's show plays at the table first, then this comes down. */
const OUTCOME_AFTER_MS = 5_200;
/** How long the versus screen takes to part. */
const PARTING_MS = 460;

interface LayerProps {
  room: ClientRoomView;
  run: RunState;
  /** Has the first hand dealt. */
  onDeal: () => Promise<{ ok: boolean }>;
  /** Back to the wall of portraits. */
  onLeave: () => void;
  /** On to another game (or the same one again). */
  onPlay: (stage: number) => void;
}

/** What goes over the table before and after a Back Room game: who's playing
 * whom, and who took the lot. In between it's gone. */
export function BackRoomLayer(props: LayerProps) {
  const { room, run } = props;
  const over = run.status === "won" || run.status === "lost";
  const [versus, setVersus] = useState(run.status === "ready");
  // Opened on a finished game (a reload): nothing to wait for.
  const [outcome, setOutcome] = useState(over);
  // What was known before this game was written down.
  const [before] = useState(getProgress);

  useEffect(warmCharacterFonts, []);
  const ready = run.status === "ready";
  useEffect(() => {
    if (ready) return;
    const timer = setTimeout(() => setVersus(false), PARTING_MS);
    return () => clearTimeout(timer);
  }, [ready]);

  const stage = STAGES[run.stage];
  useEffect(() => {
    if (!over) return;
    recordResult(room.id, stage.id, run.status === "won", run.hands, run.helped);
    const timer = setTimeout(() => setOutcome(true), OUTCOME_AFTER_MS);
    return () => clearTimeout(timer);
  }, [over, room.id, stage.id, run.status, run.hands, run.helped]);

  // Nothing behind a full screen can be reached from the keyboard.
  const covering = (versus && ready) || outcome;
  useLayoutEffect(() => {
    const table = document.querySelector(".game-page > .game-client");
    table?.toggleAttribute("inert", covering);
    return () => { table?.removeAttribute("inert"); };
  }, [covering]);

  const boss = stage === BOSS;
  // The game that beats the last of them: something comes up from the floor.
  const [hatchOpen, setHatchOpen] = useState(false);
  const hatch = useHatch(before, run.status === "won");
  const ends = { left: hatch.left, onHatch: hatch.opened ? () => setHatchOpen(true) : undefined };
  if (hatchOpen) return <KrakenReveal onDone={props.onLeave} />;
  return (
    <>
      {boss && <SecondCase room={room} run={run} />}
      {versus && <Versus {...props} parting={!ready} />}
      {outcome && (boss
        ? <BossOutcome run={run} me={mineIn(room)} before={before} {...ends} onLeave={props.onLeave} onPlay={() => props.onPlay(run.stage)} />
        : <Outcome {...props} before={before} {...ends} />)}
    </>
  );
}

const mineIn = (room: ClientRoomView) => room.players.find((p) => p.id === room.you.playerId);

function sideColours(id: CharacterId | null | undefined): CSSProperties {
  const c = characterById(id);
  const ground = c?.ground ?? c;
  return { "--mine": ground?.color ?? "#c4f450", "--mine-d": ground?.deep ?? "#2e3a12" } as CSSProperties;
}

// ---------------------------------------------------------------- before

function Versus({ room, run, onDeal, onLeave, parting }: LayerProps & { parting: boolean }) {
  const t = useT();
  const words = t.backRoom;
  const stage = STAGES[run.stage];
  const me = mineIn(room);
  const rule = words.rules[stage.rule];
  const [dealing, setDealing] = useState(false);

  useEffect(() => {
    if (stage === BOSS) return;
    if (stage.id === "house") {
      audioManager.play("allin-showdown", { delaySeconds: 0.15, gain: 0.7 });
      return;
    }
    audioManager.play(`mutter-${stage.id}`, { delaySeconds: 0.7 });
  }, [stage]);

  const deal = async () => {
    if (dealing || parting) return;
    setDealing(true);
    audioManager.play("card-deal");
    const res = await onDeal();
    if (!res.ok) setDealing(false);
  };

  if (stage === BOSS) return <BossVersus run={run} me={me} parting={parting} dealing={dealing} onDeal={() => void deal()} onLeave={onLeave} />;

  return (
    <section
      className={cn("br-versus", characterFontVars, parting && "is-parting")}
      style={{ ...stageColours(stage.id), ...sideColours(me?.character) }}
      data-house={stage.id === "house" || undefined}
      role="dialog"
      aria-modal
      aria-label={`${words.you} ${words.versus} ${stageName(stage.id, t)}`}
      data-testid="versus"
    >
      <div className="vs-half vs-mine">
        <span className="vs-figure" aria-hidden>
          {me?.character ? <SafeImg src={`/characters/${me.character}/portrait.svg`} /> : null}
        </span>
        <p className="vs-tag"><b>{me?.displayName ?? words.you}</b><span>{formatChips(me?.chips ?? stage.yours)}</span></p>
      </div>
      <div className="vs-half vs-theirs">
        <span className="vs-figure" aria-hidden><StageFigure id={stage.id} mine={me?.character ?? null} /></span>
        <p className="vs-tag">
          <b className="br-name" data-char={stage.id}>{stageName(stage.id, t)}</b>
          <span>{stage.id === "house" ? `${formatChips(stage.theirs)} × 7` : formatChips(stage.theirs)}</span>
        </p>
      </div>
      <span className="vs-mark" aria-hidden><i>{words.versus}</i></span>
      <blockquote className="br-says vs-says">{words.lines[stage.id].before}</blockquote>

      <button type="button" className="br-key vs-back" aria-label={words.board} title={words.board} onClick={onLeave}><ArrowLeft /></button>
      <div className="vs-foot">
        <div className="br-plate">
          <small>{words.game(run.stage + 1)} · {words.houseRule}</small>
          <strong>{rule.name}</strong>
          <p>{rule.line}</p>
        </div>
        <button type="button" autoFocus className="opening-action vs-deal" disabled={dealing || parting} onClick={() => void deal()} data-testid="versus-deal">
          {words.deal} <ArrowRight />
        </button>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- after

function Outcome({ room, run, before, left, onHatch, onLeave, onPlay }: LayerProps & { before: ReturnType<typeof getProgress>; left: number; onHatch?: () => void }) {
  const t = useT();
  const words = t.backRoom;
  const progress = useProgress();
  const stage = STAGES[run.stage];
  const won = run.status === "won";
  const me = mineIn(room);
  const mine = me?.character ?? null;
  const next = won ? STAGES[run.stage + 1] : undefined;
  const name = stageName(stage.id, t);
  const lines = words.lines[stage.id];
  const best = before.best[stage.id];
  const newBest = won && best !== undefined && run.hands < best;
  const solo = hasTell(stage.id) ? stage.id : null;
  const known = solo !== null && (won || knowsTell(progress, solo));
  const learned = known && !knowsTell(before, solo!);

  useEffect(() => {
    if (!won) {
      if (solo) audioManager.play(`mutter-${solo}`, { delaySeconds: 0.35 });
      return;
    }
    audioManager.play(solo ? "club-dare" : "vip-fanfare", { delaySeconds: 0.15 });
    audioManager.play("pot-win", { delaySeconds: 0.5, gain: 0.8 });
  }, [won, solo]);

  return (
    <section
      className={cn("br-outcome", characterFontVars)}
      style={{ ...stageColours(stage.id), ...sideColours(mine) }}
      data-result={run.status}
      data-finale={(won && stage.id === "house") || undefined}
      role="dialog"
      aria-modal
      aria-labelledby="br-outcome-title"
      data-testid="outcome"
    >
      <div className="oc-bg" aria-hidden />
      {won && <Rain />}
      <div className="oc-art" aria-hidden>
        {won ? (mine ? <SafeImg className="oc-winner" src={`/characters/${mine}/win.svg`} /> : null) : <StageFigure id={stage.id} mine={mine} look="win" />}
      </div>

      <div className="oc-body">
        <p className="br-game">{words.game(run.stage + 1)} · {name}</p>
        <h1 id="br-outcome-title">{won ? (stage.id === "house" ? words.wonHouse : words.won) : words.lost}</h1>
        <p className="oc-hands">{words.hands(run.hands)}{newBest && <b>{words.newBest}</b>}</p>
        <div className="oc-loser">
          <span className="oc-heads" aria-hidden>
            {won ? <StageFigure id={stage.id} mine={mine} look="head-lose" /> : mine ? <span className="br-figure"><SafeImg src={`/characters/${mine}/head-lose.svg`} /></span> : null}
          </span>
          {/* Whoever's across the table has the last word, either way. */}
          <blockquote className="br-says" data-from={won ? "loser" : "winner"}>{won ? lines.beaten : lines.beat}</blockquote>
        </div>
        {known && solo ? (
          <div className="oc-tell" data-new={learned || undefined} data-testid="outcome-tell">
            <small>{learned ? words.learned : words.knownTell}</small>
            <p><q data-means={TELLS[solo]}>{words.tells[solo].shows}</q> {words.tells[solo].means}</p>
          </div>
        ) : !won ? (
          <p className="oc-hint">{solo ? words.hint(name) : words.hintHouse}</p>
        ) : null}
        <CloserLine left={left} />
        <div className="oc-keys">
          {onHatch ? (
            <button type="button" autoFocus className="opening-action" onClick={onHatch} data-testid="outcome-hatch">{words.kraken.knock} <ArrowRight /></button>
          ) : next ? (
            <button type="button" autoFocus className="opening-action" onClick={() => onPlay(run.stage + 1)} data-testid="outcome-next">
              {next.id === "house" ? words.nextHouse : next === BOSS ? words.nextBoss : words.next(stageName(next.id, t))} <ArrowRight />
            </button>
          ) : (
            <button type="button" autoFocus={!won} className="opening-action" onClick={() => onPlay(run.stage)} data-testid="outcome-rematch">
              {words.rematch} <RotateCcw />
            </button>
          )}
          <button type="button" className="opening-action opening-join" onClick={onLeave} data-testid="outcome-board">{words.board}</button>
        </div>
      </div>
    </section>
  );
}

/** Chips coming down behind the winner. */
function Rain() {
  return (
    <div className="oc-rain" aria-hidden>
      {Array.from({ length: 18 }, (_, i) => (
        <i key={i} style={{ "--x": `${(i * 37 + 5) % 100}%`, "--t": `${2.6 + ((i * 7) % 9) / 5}s`, "--w": `${-((i * 11) % 23) / 7}s`, "--s": 0.6 + ((i * 5) % 7) / 9 } as CSSProperties} />
      ))}
    </div>
  );
}
