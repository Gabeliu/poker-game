"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ArrowRight, RotateCcw } from "lucide-react";
import { audioManager } from "@/audio/AudioManager";
import { SafeImg } from "@/components/poker/SafeImg";
import { ENTRANCE_FITS, ENTRANCE_SPOTS, findClearSpot } from "@/components/poker/club/clearSpot";
import { Door, GoldLeaf } from "@/components/poker/club/TycoonEntrance";
import { SECOND_CASE, STAGES, type Progress, type RunState } from "@/lib/backRoom";
import { characterFontVars } from "@/lib/characterFonts";
import { formatChips } from "@/lib/format";
import { useT } from "@/lib/i18n/LanguageProvider";
import type { ClientRoomView, Player } from "@/lib/types";
import { cn } from "@/lib/utils";
import { CloserLine } from "./Hatch";
import "./boss.css";

/**
 * The last game's own screens. Everyone else in the Back Room shares one
 * versus screen and one way of winning; the owner gets a pair of palace doors
 * to be let in by, a second case of chips opened half way, and a deed signed
 * over (or the doors shut on you) at the end. All decoration: whatever there
 * is to press is there from the first moment, and the table never waits.
 */

type Mine = Pick<Player, "displayName" | "character" | "chips"> | undefined;

/** The two doors, across the whole screen: thrown open, or swung shut. */
function Doors({ way }: { way: "open" | "shut" }) {
  return (
    <div className="boss-doors" data-way={way} aria-hidden>
      <Door side="l" />
      <Door side="r" />
      <i className="boss-seam" />
    </div>
  );
}

/** What's behind them: a round gate full of light, and lanterns. */
function Hall({ children }: { children?: React.ReactNode }) {
  return (
    <div className="boss-hall" aria-hidden>
      <i className="boss-fret is-top" /><i className="boss-fret is-foot" />
      <div className="boss-gate"><i className="boss-rays" /><i className="boss-moon" />{children}</div>
      <Lantern /><Lantern />
    </div>
  );
}

function Lantern() {
  return (
    <svg className="boss-lantern" viewBox="0 0 60 150">
      <path d="M30 0v52" stroke="#f6c445" strokeWidth="2" />
      <path d="M20 52h20v7H20zM20 101h20v7H20z" fill="#f6c445" stroke="#1a0406" strokeWidth="2" />
      <ellipse cx="30" cy="80" rx="25" ry="22" fill="#d8321f" stroke="#1a0406" strokeWidth="2.500" />
      <path d="M30 58.500c-9 5-9 38 0 43M30 58.500c9 5 9 38 0 43M30 58.500v43" fill="none" stroke="#7d1511" strokeWidth="1.600" />
      <ellipse cx="24" cy="76" rx="9" ry="13" fill="#ffb347" opacity=".45" />
      <path d="M30 108v10M25 118h10M26 118v22M30 118v28M34 118v22" stroke="#f6c445" strokeWidth="2" />
    </svg>
  );
}

/** A case of chips: shut, open and full, or open and empty. */
export function CaseArt({ look }: { look: "shut" | "full" | "empty" }) {
  return (
    <svg className="case-art" data-look={look} viewBox="0 0 132 104" aria-hidden>
      <g className="case-lid">
        <path d="M12 52 22 10h88l10 42Z" fill="#4d090b" stroke="#0c0203" strokeWidth="4" strokeLinejoin="round" />
        <path d="M21 47 29 17h74l8 30Z" fill={look === "empty" ? "#240406" : "#8f1c14"} stroke="#f6c445" strokeWidth="2" />
        <text x="66" y="41" textAnchor="middle" fontSize="22" fontWeight="900" fill="#f6c445" fontFamily="'STZhongsong','Songti SC',serif">九</text>
      </g>
      <g className="case-chips">
        {look !== "empty" && [[24, 3], [43, 5], [62, 4], [81, 6], [100, 4]].map(([x, n], i) => (
          <g key={x}>
            {Array.from({ length: n }, (_, k) => (
              <rect key={k} x={x - 9} y={56 - k * 5} width="19" height="5" rx="1.500" fill={["#f6c445", "#fff1c9", "#d8321f"][(i + k) % 3]} stroke="#0c0203" strokeWidth="1.200" />
            ))}
          </g>
        ))}
      </g>
      <path className="case-handle" d="M50 53v-7q0-5 5-5h22q5 0 5 5v7" fill="none" stroke="#0c0203" strokeWidth="8" />
      <path className="case-handle" d="M50 53v-7q0-5 5-5h22q5 0 5 5v7" fill="none" stroke="#c0761a" strokeWidth="4" />
      <rect x="6" y="52" width="120" height="46" rx="5" fill="#8f1c14" stroke="#0c0203" strokeWidth="4" />
      <rect x="11" y="57" width="110" height="36" rx="3" fill="none" stroke="#f6c445" strokeWidth="2" />
      <path d="M6 64V56q0-4 4-4h10L6 66ZM126 64V56q0-4-4-4h-10l14 14ZM6 86v8q0 4 4 4h10L6 84ZM126 86v8q0 4-4 4h-10l14-14Z" fill="#f6c445" stroke="#0c0203" strokeWidth="2" strokeLinejoin="round" />
      {[36, 96].map((x) => (
        <g key={x} className="case-latch">
          <rect x={x - 7} y="48" width="14" height="17" rx="2" fill="#ffdf86" stroke="#0c0203" strokeWidth="2" />
          <circle cx={x} cy="58" r="2.200" fill="#0c0203" />
        </g>
      ))}
    </svg>
  );
}

/** Whoever's sitting down across from the owner. */
function Me({ me, chips }: { me: Mine; chips: number }) {
  const t = useT();
  return (
    <p className="boss-me">
      {me?.character && <SafeImg src={`/characters/${me.character}/head.svg`} />}
      <b>{me?.displayName ?? t.backRoom.you}</b>
      <span>{formatChips(chips)}</span>
    </p>
  );
}

// ---------------------------------------------------------------- before

export function BossVersus({ run, me, parting, dealing, onDeal, onLeave }: {
  run: RunState; me: Mine; parting: boolean; dealing: boolean; onDeal: () => void; onLeave: () => void;
}) {
  const t = useT();
  const words = t.backRoom;
  const stage = STAGES[run.stage];
  const rule = words.rules[stage.rule];

  // The doors' own sound (the entrance's clock), a word when they're open,
  // and the rest of this game's sounds fetched while there's time.
  useEffect(() => {
    const ticket = audioManager.playEntrance("tycoon");
    audioManager.preloadBossScenes();
    const timers = [2_050, 4_250, 6_250].map((at) => setTimeout(() => audioManager.play("mutter-tycoon"), at));
    return () => {
      timers.forEach(clearTimeout);
      audioManager.stopStinger(ticket);
    };
  }, []);

  return (
    <section
      className={cn("br-versus boss-screen boss-versus", characterFontVars, parting && "is-parting")}
      role="dialog"
      aria-modal
      aria-label={`${words.you} ${words.versus} Tycoon`}
      data-boss
      data-testid="versus"
    >
      <Hall><SafeImg className="boss-owner" src="/characters/tycoon/portrait.svg" /></Hall>

      <div className="boss-side">
        <header className="boss-title">
          <p className="br-game">{words.game(run.stage + 1)} · {words.boss.owner}</p>
          <h2 className="boss-foil" data-word="Tycoon"><span>Tycoon</span></h2>
        </header>
        {/* One line after another, in the same place; the last one stays. */}
        <div className="boss-says">
          {[...words.boss.intro, words.lines.tycoon.before].map((line, i, all) => (
            <blockquote key={line} className="br-says" data-line={i === all.length - 1 ? "last" : i}>{line}</blockquote>
          ))}
        </div>
        <div className="boss-rule">
          <div className="boss-cases" aria-hidden><CaseArt look="full" /><CaseArt look="shut" /></div>
          <div>
            <small>{words.houseRule}</small>
            <strong>{rule.name}</strong>
            <p>{rule.line}</p>
            <em>{words.boss.cases(formatChips(stage.theirs))}</em>
          </div>
        </div>
        <Me me={me} chips={me?.chips ?? stage.yours} />
        <button type="button" autoFocus className="opening-action vs-deal" disabled={dealing || parting} onClick={onDeal} data-testid="versus-deal">
          {words.deal} <ArrowRight />
        </button>
      </div>
      <Doors way="open" />
      <button type="button" className="br-key vs-back" aria-label={words.board} title={words.board} onClick={onLeave}><ArrowLeft /></button>
    </section>
  );
}

// ---------------------------------------------------------------- half way

/** How long the second case is on screen (ms); boss.css and its sound
 * (audio/music.ts) run on the same clock. */
const CASE_MS = 3_400;

/** "The second case": set down on the table, two latches, and open. It comes
 * between hands (server/ai/botService.ts waits for the winner's show to
 * end); should cards be out after all, it's one line along the top instead,
 * clear of them, and if they come out half way it bows out. */
export function SecondCase({ room, run }: { room: ClientRoomView; run: RunState }) {
  const words = useT().backRoom;
  const left = run.cases ?? 0;
  // Only seen to open by whoever was there: a reload later isn't news.
  const [before, setBefore] = useState(left);
  const [shown, setShown] = useState<{ key: string; small: boolean } | null>(null);
  const busy = room.status === "in-hand";
  if (before !== left) {
    setBefore(left);
    if (left < before && run.status === "playing") setShown({ key: `${room.id}:${left}`, small: busy });
  }
  const key = shown?.key;
  const scene = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!key) return;
    const ticket = audioManager.playBossScene("second-case");
    const timer = setTimeout(() => setShown(null), CASE_MS);
    return () => {
      clearTimeout(timer);
      audioManager.stopStinger(ticket);
    };
  }, [key]);
  const [stage, setStage] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (key) setStage(document.querySelector<HTMLElement>(".game-client .table-stage"));
  }, [key]);
  const small = shown?.small;
  useLayoutEffect(() => {
    if (small && scene.current && stage) findClearSpot(scene.current, stage, ENTRANCE_FITS, ENTRANCE_SPOTS, 2);
  }, [small, stage]);
  if (!shown || !stage) return null;
  return createPortal(
    <div className={cn("vip-entrance ty-entrance is-case", characterFontVars, small && "is-small", busy && !small && "is-away")} aria-hidden data-testid="second-case">
      {!small && <i className="ty-dark" />}
      <div ref={scene} className="ty-scene">
        {small
          ? <SafeImg className="ty-face" src="/characters/tycoon/head.svg" />
          : <div className="case-scene"><i className="case-light" /><CaseArt look="full" /></div>}
        <div className="ty-line ty-slab">
          <b data-word={words.boss.caseOpens}><span>{words.boss.caseOpens}</span></b>
          {!small && <small>{words.boss.caseLine(formatChips(SECOND_CASE))}</small>}
        </div>
      </div>
      {!small && <GoldLeaf seed={shown.key} n={18} />}
    </div>,
    stage,
  );
}

// ---------------------------------------------------------------- after

export function BossOutcome({ run, me, before, left, onHatch, onLeave, onPlay }: {
  run: RunState; me: Mine; before: Progress; left: number; onHatch?: () => void; onLeave: () => void; onPlay: () => void;
}) {
  const won = run.status === "won";
  useEffect(() => {
    const ticket = audioManager.playBossScene(won ? "deed" : "doors-shut");
    const timer = won ? undefined : setTimeout(() => audioManager.play("mutter-tycoon"), 1_900);
    return () => {
      clearTimeout(timer);
      audioManager.stopStinger(ticket);
    };
  }, [won]);
  return won
    ? <Deed run={run} me={me} before={before} left={left} onHatch={onHatch} onLeave={onLeave} onPlay={onPlay} />
    : <Shut run={run} onLeave={onLeave} onPlay={onPlay} />;
}

/** Won: the doors stand open, and the house changes hands. */
function Deed({ run, me, before, left, onHatch, onLeave, onPlay }: { run: RunState; me: Mine; before: Progress; left: number; onHatch?: () => void; onLeave: () => void; onPlay: () => void }) {
  const t = useT();
  const words = t.backRoom;
  const best = before.best.tycoon;
  return (
    <section className={cn("br-outcome boss-screen boss-won", characterFontVars)} role="dialog" aria-modal aria-labelledby="br-outcome-title" data-boss data-result="won" data-testid="outcome">
      <Hall>{me?.character && <SafeImg className="boss-owner" src={`/characters/${me.character}/win.svg`} />}</Hall>
      <Leaves />
      <div className="boss-side">
        <h1 id="br-outcome-title" className="boss-foil" data-word={words.boss.wonTitle}><span>{words.boss.wonTitle}</span></h1>
        <article className="boss-deed" data-testid="boss-deed">
          <h2>{words.boss.deed}</h2>
          <p>{words.boss.deedLine}</p>
          <strong>{me?.displayName ?? words.you}</strong>
          <p className="boss-hands">{words.boss.deedHands(run.hands)}{best !== undefined && run.hands < best && <b>{words.newBest}</b>}</p>
          <footer>
            <SafeImg src="/characters/tycoon/head-lose.svg" />
            <blockquote>{words.lines.tycoon.beaten}</blockquote>
          </footer>
          <span className="boss-seal" data-helped={run.helped || undefined} data-testid={run.helped ? "boss-unsealed" : "boss-seal"}>
            {!run.helped && <SafeImg src="/characters/tycoon/seal.svg" />}
          </span>
          <p className="boss-sealed">{run.helped ? words.boss.helped : words.boss.sealed}</p>
        </article>
        <CloserLine left={left} />
        <div className="oc-keys">
          {onHatch
            ? <button type="button" autoFocus className="opening-action" onClick={onHatch} data-testid="outcome-hatch">{words.kraken.knock} <ArrowRight /></button>
            : <button type="button" autoFocus className="opening-action" onClick={onLeave} data-testid="outcome-board">{words.board} <ArrowRight /></button>}
          <button type="button" className="opening-action opening-join" onClick={onPlay} data-testid="outcome-rematch">{words.rematch} <RotateCcw /></button>
        </div>
      </div>
      <Doors way="open" />
    </section>
  );
}

/** Lost: the doors shut and barred, the owner looking out at you through the
 * slot, and how far you got. */
function Shut({ run, onLeave, onPlay }: { run: RunState; onLeave: () => void; onPlay: () => void }) {
  const t = useT();
  const words = t.backRoom;
  const stage = STAGES[run.stage];
  const first = run.cases === 0;
  const all = stage.yours + stage.theirs + SECOND_CASE;
  const peak = Math.min(all, Math.max(run.peak ?? stage.yours, stage.yours));
  return (
    <section className={cn("br-outcome boss-screen boss-lost", characterFontVars)} role="dialog" aria-modal aria-labelledby="br-outcome-title" data-boss data-result="lost" data-testid="outcome">
      <Hall />
      <Doors way="shut" />
      <i className="boss-bar" aria-hidden />
      <span className="boss-slot" aria-hidden><SafeImg src="/characters/tycoon/eyes.svg" /></span>
      <blockquote className="br-says boss-slot-says">{words.lines.tycoon.beat}</blockquote>
      <div className="boss-side"><div className="boss-plaque">
        <h1 id="br-outcome-title" className="boss-foil" data-word={words.boss.lostTitle}><span>{words.boss.lostTitle}</span></h1>
        <p className="oc-hands">{words.game(run.stage + 1)} · {words.hands(run.hands)}</p>
        <div className="boss-rule">
          <div className="boss-cases" aria-hidden><CaseArt look={first ? "empty" : "full"} /><CaseArt look={first ? "full" : "shut"} /></div>
          <div>
            <strong>{first ? words.boss.lostSecond : words.boss.lostFirst}</strong>
            <p className="boss-peak">
              <span>{words.boss.peak(formatChips(peak), formatChips(all))}</span>
              <i style={{ "--got": peak / all } as CSSProperties} />
            </p>
          </div>
        </div>
        <p className="oc-hint">{words.boss.hints[run.hands % words.boss.hints.length]}</p>
        <div className="oc-keys">
          <button type="button" autoFocus className="opening-action" onClick={onPlay} data-testid="outcome-rematch">{words.rematch} <RotateCcw /></button>
          <button type="button" className="opening-action opening-join" onClick={onLeave} data-testid="outcome-board">{words.board}</button>
        </div>
      </div></div>
    </section>
  );
}

/** Gold leaf, for as long as you care to stand there. */
function Leaves() {
  return (
    <div className="boss-leaves" aria-hidden>
      {Array.from({ length: 26 }, (_, i) => (
        <i key={i} style={{ "--x": `${(i * 41 + 7) % 100}%`, "--t": `${5 + ((i * 7) % 11) / 2}s`, "--w": `${-((i * 13) % 29) / 3}s`, "--s": 0.6 + ((i * 5) % 7) / 8, "--sway": `${((i * 29) % 90) - 45}px` } as CSSProperties} />
      ))}
    </div>
  );
}
