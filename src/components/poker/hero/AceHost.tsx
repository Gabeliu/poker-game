"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { flushSync } from "react-dom";
import { motion, useTransform, type MotionValue } from "framer-motion";
import { audioManager } from "@/audio/AudioManager";
import {
  ACE, FACES, applySwap, dealOrder, pickLine, planRound, readBest, saveBest, type Swap,
} from "@/lib/findTheAce";
import { useT } from "@/lib/i18n/LanguageProvider";
import { ACE_BODY_T, ACE_CARDS, ACE_DEFS, ACE_EYE, ACE_HEAD_T, ACE_HELD, ACE_PARTS, ACE_VIEW } from "./aceTitleArt";

/**
 * Ace hosts the title screen. He's drawn live from his parts so he can look
 * at you, blink, talk back when poked, and run his three-card trick, "Find
 * the Ace", on a strip of felt in front of him. All of it is local fun: it
 * never touches a table, and the menu stays usable throughout.
 */

type Mood = "idle" | "talk" | "win" | "lose" | "shock";
type Phase = "show" | "hide" | "shuffle" | "pick" | "reveal" | "done";
interface Game {
  round: number;
  streak: number;
  best: number;
  order: number[];
  phase: Phase;
  /** Face up, by card. */
  up: boolean[];
  picked: number | null;
  won: boolean | null;
  /** Slots trading places, for the reduced-motion shuffle (no movement, just a highlight). */
  swapping: Swap | null;
}

const [VW, VH] = ACE_VIEW;
const MIRROR = `translate(${VW} 0) scale(-1 1)`;
const HEAD_REST = -4;
/** A card's step between slots, as a percentage of its own width. */
const STEP = 112;
const STORM = Array.from({ length: 16 }, (_, i) => {
  const a = (i / 16) * Math.PI * 2 + (i % 3) * 0.21;
  const d = 150 + ((i * 37) % 5) * 34;
  return { x: Math.cos(a) * d, y: Math.sin(a) * d * 0.8 - 40, r: (i * 47) % 360, s: 0.6 + ((i * 13) % 5) * 0.12, lime: i % 3 !== 0 };
});

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

function Frag({ html, ...rest }: { html: string } & React.SVGProps<SVGGElement>) {
  return <g {...rest} dangerouslySetInnerHTML={{ __html: html }} />;
}

const LOADER_ART = ["/characters/ace/head.svg", "/characters/ace/head-win.svg", "/hero/card-back.svg"];

/** The card sticker: "Click me!" with a mouse, "Tap me!" on touch screens (CSS picks). */
const SIGNS = [
  { className: "ace-sign-click", d: "M-52 -11L50 -15L47 15L-49 17Z" },
  { className: "ace-sign-tap", d: "M-42 -11L40 -15L37 15L-39 17Z" },
];

function CardSvg({ face }: { face: keyof typeof ACE_CARDS }) {
  return (
    <svg viewBox="-54 -74 108 148" fill="none" stroke="#0c1113" strokeLinejoin="round" strokeLinecap="round" aria-hidden
      dangerouslySetInnerHTML={{ __html: ACE_CARDS[face] }} />
  );
}

export function AceHost({ sx, sy }: { sx: MotionValue<number>; sy: MotionValue<number> }) {
  const t = useT();
  // What Ace says, for the timers and callbacks below: always the current language.
  const words = useRef(t.ace);
  useEffect(() => {
    words.current = t.ace;
  }, [t]);
  const x = useTransform(sx, (v) => v * 12);
  const y = useTransform(sy, (v) => v * 9);
  const rotate = useTransform(sx, (v) => v * 1.6);

  const [mood, setMood] = useState<Mood>("idle");
  const [line, setLine] = useState<{ text: string; id: number } | null>(null);
  const [blink, setBlink] = useState(false);
  const [storm, setStorm] = useState(0);
  const [game, setGame] = useState<Game | null>(null);

  const artRef = useRef<SVGSVGElement>(null);
  const headRef = useRef<SVGGElement>(null);
  const pupilRef = useRef<SVGGElement>(null);
  const cardRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const timers = useRef(new Set<number>());
  const lineTicket = useRef(0);
  const lastLine = useRef<string | null>(null);
  const pokes = useRef<number[]>([]);
  const poked = useRef(false);
  const touched = useRef(false);
  const run = useRef(0);

  const later = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timers.current.delete(id);
      fn();
    }, ms);
    timers.current.add(id);
  }, []);

  useEffect(() => {
    const live = timers.current, games = run;
    return () => {
      games.current++;
      live.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  /** Ace says something: the beak moves for a moment, the bubble stays a little longer. */
  const say = useCallback((text: string, face: Mood = "talk", hold?: number) => {
    const ticket = ++lineTicket.current;
    lastLine.current = text;
    setLine({ text, id: ticket });
    setMood(face);
    if (face === "talk") later(() => { if (lineTicket.current === ticket) setMood("idle"); }, 620);
    later(() => {
      if (lineTicket.current !== ticket) return;
      setLine(null);
      setMood((m) => (m === "talk" ? "idle" : m));
    }, hold ?? 1900 + text.length * 45);
  }, [later]);

  // His stings, ready before the first poke; and the loading screen's art,
  // ready before Create or Join shows it.
  useEffect(() => {
    audioManager.preloadCharacters(["ace"]);
    for (const src of LOADER_ART) new Image().src = src;
  }, []);

  // He blinks now and then.
  useEffect(() => {
    if (reducedMotion()) return;
    let id = 0;
    const loop = () => {
      id = window.setTimeout(() => {
        setBlink(true);
        id = window.setTimeout(() => { setBlink(false); loop(); }, 130);
      }, 2400 + Math.random() * 3600);
    };
    loop();
    return () => window.clearTimeout(id);
  }, []);

  // Left alone for a while, he offers a trick, once.
  useEffect(() => {
    const id = window.setTimeout(() => { if (!touched.current) say(words.current.lines.invite, "talk", 4200); }, 9000);
    return () => window.clearTimeout(id);
  }, [say]);

  // His eye follows the pointer (or your last tap), and his head leans a little toward it.
  useEffect(() => {
    if (reducedMotion()) return;
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)");
    let raf = 0;
    let target = { px: 0, py: 0, tilt: HEAD_REST };
    const cur = { px: 0, py: 0, tilt: HEAD_REST };
    const step = () => {
      cur.px += (target.px - cur.px) * 0.25;
      cur.py += (target.py - cur.py) * 0.25;
      cur.tilt += (target.tilt - cur.tilt) * 0.12;
      pupilRef.current?.setAttribute("transform", `translate(${cur.px.toFixed(2)} ${cur.py.toFixed(2)})`);
      headRef.current?.setAttribute("transform", `rotate(${cur.tilt.toFixed(2)} 300 380)`);
      const done = Math.abs(target.px - cur.px) + Math.abs(target.py - cur.py) + Math.abs(target.tilt - cur.tilt) < 0.05;
      raf = done ? 0 : requestAnimationFrame(step);
    };
    const look = (cx: number, cy: number) => {
      const box = artRef.current?.getBoundingClientRect();
      if (!box || !box.width) return;
      const ex = box.left + ACE_EYE.x * box.width, ey = box.top + ACE_EYE.y * box.height;
      const dx = cx - ex, dy = cy - ey, d = Math.hypot(dx, dy) || 1;
      const reach = Math.min(1, d / (box.width * 0.35));
      // Mirrored: his +x is your left.
      target = { px: (-dx / d) * 11 * reach, py: (dy / d) * 4 * reach, tilt: HEAD_REST + (dy / d) * 4 * reach };
      if (!raf) raf = requestAnimationFrame(step);
    };
    const move = (e: PointerEvent) => { if (e.pointerType !== "touch" && fine.matches) look(e.clientX, e.clientY); };
    const tap = (e: PointerEvent) => look(e.clientX, e.clientY);
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerdown", tap, { passive: true });
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", tap);
      cancelAnimationFrame(raf);
    };
  }, []);

  const poke = () => {
    touched.current = true;
    const now = performance.now();
    pokes.current = pokes.current.filter((t) => now - t < 6000).concat(now);
    const n = pokes.current.length;
    if (n >= 5) {
      pokes.current = [];
      say(words.current.lines.storm, "shock", 2200);
      audioManager.playStinger("ace", "ultimate");
      if (!reducedMotion()) setStorm((k) => k + 1);
      later(() => setMood((m) => (m === "shock" ? "idle" : m)), 1500);
      return;
    }
    if (n === 4) {
      say(words.current.lines.warn, "lose");
      audioManager.play("chat-message");
      return;
    }
    say(pickLine(words.current.lines.poke, lastLine.current));
    if (!poked.current) audioManager.playStinger("ace", "select");
    else audioManager.play("chat-message");
    poked.current = true;
  };

  // ---------------- Find the Ace ----------------
  const animateSwap = async ([a, b]: Swap, order: number[], ms: number) => {
    const over = cardRefs.current[order[a]], under = cardRefs.current[order[b]];
    if (!over || !under) return;
    const at = (slot: number) => `${slot * STEP}%`;
    const mid = at((a + b) / 2), tilt = a < b ? 9 : -9;
    over.style.zIndex = "2";
    under.style.zIndex = "1";
    const easing = "cubic-bezier(.45,.05,.35,1)";
    // Each card already stands where it's going, under the animation: there's
    // no frame at the end with it back where it came from.
    over.style.transform = `translate(${at(b)}, 0)`;
    under.style.transform = `translate(${at(a)}, 0)`;
    const anims = [
      over.animate([{ transform: `translate(${at(a)}, 0)` }, { transform: `translate(${mid}, -34%) rotate(${tilt}deg)` }, { transform: `translate(${at(b)}, 0)` }],
        { duration: ms, easing }),
      under.animate([{ transform: `translate(${at(b)}, 0)` }, { transform: `translate(${mid}, 8%) scale(.94)` }, { transform: `translate(${at(a)}, 0)` }],
        { duration: ms, easing }),
    ];
    await Promise.all(anims.map((x) => x.finished.catch(() => undefined)));
  };

  const shuffle = async (round: number, start: number[], token: number) => {
    const plan = planRound(round);
    const still = reducedMotion();
    setGame((g) => g && { ...g, phase: "shuffle" });
    audioManager.play("hand-start", { gain: 0.6 });
    let order = start;
    for (const swap of plan.swaps) {
      if (run.current !== token) return;
      if (still) {
        setGame((g) => g && { ...g, swapping: swap });
        await wait(560);
      } else {
        await animateSwap(swap, order, plan.swapMs);
      }
      if (run.current !== token) return;
      order = applySwap(order, swap);
      const next = order;
      flushSync(() => setGame((g) => g && { ...g, order: next, swapping: null }));
      cardRefs.current.forEach((el) => { if (el) el.style.zIndex = ""; });
      audioManager.play("card-deal", { gain: 0.32 });
      if (!still) await wait(40);
    }
    if (run.current !== token) return;
    setGame((g) => g && { ...g, phase: "pick" });
    say(words.current.lines.pick, "talk", 3200);
  };

  const startGame = () => {
    touched.current = true;
    const token = ++run.current;
    const won = game?.won === true;
    const round = won ? game.round + 1 : 0;
    const streak = won ? game.streak : 0;
    const order = dealOrder();
    setGame({ round, streak, best: game?.best ?? readBest(), order, phase: "show", up: [true, true, true], picked: null, won: null, swapping: null });
    audioManager.play("card-deal");
    say(round ? words.current.round(round + 1, words.current.lines.watch) : words.current.lines.watch, "talk", 2600);
    later(() => {
      if (run.current !== token) return;
      setGame((g) => g && { ...g, phase: "hide", up: [false, false, false] });
      audioManager.play("card-flip");
      later(() => { void shuffle(round, order, token); }, 520);
    }, 1500);
  };

  const pick = (slot: number) => {
    if (!game || game.phase !== "pick") return;
    const token = run.current;
    const card = game.order[slot];
    const won = card === ACE;
    const up = [...game.up];
    up[card] = true;
    const streak = won ? game.streak + 1 : 0;
    const best = Math.max(game.best, streak);
    setGame({ ...game, phase: "reveal", up, picked: card, won, streak, best });
    audioManager.play("card-flip");
    later(() => {
      if (run.current !== token) return;
      if (won) {
        const record = best > game.best && best > 1;
        if (best > game.best) saveBest(best);
        say(record ? words.current.lines.best : pickLine(words.current.lines.win, lastLine.current), "win", 2600);
        audioManager.play("pot-win");
        if (record) audioManager.playStinger("ace", "win");
      } else {
        say(pickLine(words.current.lines.lose, lastLine.current), "lose", 2800);
        audioManager.play("buyin-rejected");
      }
      setGame((g) => g && { ...g, phase: "done", up: [true, true, true] });
    }, 480);
  };

  const closeGame = useCallback(() => {
    run.current++;
    setGame(null);
    setMood("idle");
    audioManager.play("card-deal", { gain: 0.5 });
  }, []);

  useEffect(() => {
    if (!game) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("[role=dialog]")) closeGame(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [game, closeGame]);

  const tracking = mood === "idle" || mood === "talk";
  const head = mood === "win" ? ACE_PARTS.win : mood === "lose" ? ACE_PARTS.lose : mood === "shock" ? ACE_PARTS.shock : null;
  const holding = !game;
  const held = `translate(${ACE_HELD.x} ${ACE_HELD.y}) rotate(${ACE_HELD.rot}) scale(${ACE_HELD.s})`;
  const hit: CSSProperties = {
    left: `${((ACE_HELD.x - 50 * ACE_HELD.s) / VW) * 100}%`,
    top: `${((ACE_HELD.y - 70 * ACE_HELD.s) / VH) * 100}%`,
    width: `${((100 * ACE_HELD.s) / VW) * 100}%`,
    height: `${((140 * ACE_HELD.s) / VH) * 100}%`,
    rotate: `${ACE_HELD.rot}deg`,
  };
  const phase = game?.phase;

  return (
    <>
      <div className="opening-arm ace-host" data-mood={mood}>
        <motion.div className="opening-wrist" data-testid="hero-ace" style={{ x, y, rotate }}>
          <div className="opening-breathe">
            <svg ref={artRef} className="ace-art" viewBox={`0 0 ${VW} ${VH}`} fill="none" stroke="#0c1113"
              strokeLinejoin="round" strokeLinecap="round" aria-hidden>
              <defs dangerouslySetInnerHTML={{ __html: ACE_DEFS }} />
              <g transform={MIRROR}>
                <Frag transform={ACE_BODY_T} html={ACE_PARTS.body} />
                <g transform={ACE_HEAD_T}>
                  <Frag html={ACE_PARTS.collar} />
                  <g ref={headRef} transform={`rotate(${HEAD_REST} 300 380)`}>
                    {tracking ? (
                      <>
                        <Frag html={mood === "talk" ? ACE_PARTS.talkBase : ACE_PARTS.idleBase} />
                        <Frag ref={pupilRef} html={ACE_PARTS.pupil} />
                        <Frag html={mood === "talk" ? ACE_PARTS.talkLid : ACE_PARTS.idleLid} />
                        {blink && <Frag html={ACE_PARTS.blink} />}
                      </>
                    ) : (
                      <Frag html={head!} />
                    )}
                  </g>
                </g>
                <Frag html={ACE_PARTS.sleeve + ACE_PARTS.gloveBack} />
              </g>
              <g transform={held} className={holding ? "ace-held" : "ace-held is-dealt"}>
                <g className="ace-held-card">
                  <Frag html={ACE_CARDS.as} />
                  {/* A sticker slapped on the card, so it reads as something to press. */}
                  <g transform="translate(24 -66) rotate(12)">
                    <g className="ace-sign">
                      {SIGNS.map((s) => (
                        <g key={s.className} className={s.className}>
                          <path className="ace-sign-shadow" d={s.d} transform="translate(-3.5 3.5)" />
                          <path className="ace-sign-tag" d={s.d} />
                          <text x="-1" y="6" textAnchor="middle">{s.className === "ace-sign-click" ? t.ace.signClick : t.ace.signTap}</text>
                        </g>
                      ))}
                    </g>
                  </g>
                </g>
              </g>
              <Frag transform={MIRROR} html={ACE_PARTS.gloveFront} />
            </svg>
            {storm > 0 && (
              <div className="ace-storm" key={storm} aria-hidden style={{ left: `${(ACE_HELD.x / VW) * 100}%`, top: `${(ACE_HELD.y / VH) * 100}%` }}>
                {STORM.map((p, i) => (
                  <i key={i} className={p.lime ? "lime" : undefined}
                    style={{ "--x": `${(p.x / 9).toFixed(1)}vmin`, "--y": `${(p.y / 9).toFixed(1)}vmin`, "--r": `${p.r}deg`, "--s": p.s } as CSSProperties} />
                ))}
              </div>
            )}
            <button type="button" className="ace-poke" aria-label={t.ace.poke} onClick={poke} />
            {holding && (
              <button type="button" className="ace-card-hit" style={hit} aria-label={t.ace.play} onClick={startGame} />
            )}
          </div>
        </motion.div>
      </div>

      <p className={line ? "ace-bubble is-on" : "ace-bubble"} role="status" aria-live="polite" data-testid="ace-line">
        {line && <span key={line.id}>{line.text}</span>}
      </p>

      {game && (
        <div className="ftc" data-phase={phase} data-testid="find-the-ace" role="group" aria-label={t.ace.game}>
          <p className="ftc-score">
            <b>{t.ace.game}</b>
            <span>{t.ace.streak} <strong data-testid="ftc-streak">{game.streak}</strong></span>
            <span>{t.ace.best} <strong>{game.best}</strong></span>
          </p>
          <div className="ftc-row">
            {[0, 1, 2].map((slot) => {
              const card = game.order[slot];
              const up = game.up[card];
              const face = FACES[card];
              const label = t.ace.slotCard(t.ace.slots[slot], up ? t.ace.faces[face] : null);
              const swapping = game.swapping?.includes(slot);
              return (
                <button key={card} type="button" ref={(el) => { cardRefs.current[card] = el; }}
                  className={`ftc-card${up ? " is-up" : ""}${swapping ? " is-swapping" : ""}${game.picked === card ? " is-picked" : ""}`}
                  style={{ transform: `translate(${slot * STEP}%, 0)` }}
                  disabled={phase !== "pick"} aria-label={label} data-face={up ? face : undefined} onClick={() => pick(slot)}>
                  <span className="ftc-flip">
                    <span className="ftc-face ftc-front"><CardSvg face={face} /></span>
                    <span className="ftc-face ftc-back"><CardSvg face="back" /></span>
                  </span>
                </button>
              );
            })}
          </div>
          {phase === "done" && (
            <div className="ftc-actions">
              <button type="button" className="ftc-again" onClick={startGame} autoFocus>
                {game.won ? t.ace.faster : t.ace.again}
              </button>
              <button type="button" className="ftc-done" onClick={closeGame}>{t.ace.done}</button>
            </div>
          )}
        </div>
      )}
    </>
  );
}
