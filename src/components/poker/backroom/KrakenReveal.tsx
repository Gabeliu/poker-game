"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowRight, SkipForward } from "lucide-react";
import { audioManager } from "@/audio/AudioManager";
import { SafeImg } from "@/components/poker/SafeImg";
import { STAGES, opponentsAt, type Stage } from "@/lib/backRoom";
import { characterFontVars } from "@/lib/characterFonts";
import { useLang, useT } from "@/lib/i18n/LanguageProvider";
import type { Dict } from "@/lib/i18n";
import { storeCharacter, usePresentationPrefs } from "@/lib/presentationPrefs";
import { cn } from "@/lib/utils";
import { stageColours } from "./StageArt";
import "./hatch.css";

/**
 * The hatch opens. Somebody under the floor knocks, and it's a conversation
 * from there: they ask, the captain answers, and at the end of it the Kraken
 * is theirs. Every step is a tap on something they'd say; the first one
 * always moves it along, and Skip goes straight to the end.
 */

type Step = "under" | "up" | "why" | "hand" | "rule" | "yours";
type Scene = Dict["backRoom"]["kraken"]["scene"];

/** Which of the captain's pictures each step is played in. */
const POSE: Record<Step, "portrait" | "allin" | "win"> = {
  under: "portrait", up: "portrait", why: "portrait", hand: "allin", rule: "portrait", yours: "win",
};
const POSES = ["portrait", "allin", "win"] as const;

/** What can be said back: to where, in whose words. Anything asked already
 * isn't asked twice. */
function repliesTo(step: Step, asked: readonly Step[], words: Scene): { to: Step; says: string }[] {
  if (step === "under") return [{ to: "up", says: words.who }];
  if (step === "rule") return [{ to: "yours", says: words.me }];
  const questions = [{ to: "why" as const, says: words.askWhy }, { to: "hand" as const, says: words.askHand }]
    .filter((q) => !asked.includes(q.to));
  return step === "up" ? questions : [...questions, { to: "rule", says: words.askNow }];
}

/** Where the water goes when the lid does: across, up, and how big. */
const DROPS = [[-46, 30, 1], [-33, 47, .7], [-21, 38, 1.2], [-9, 56, .8], [7, 44, 1.1], [18, 60, .7], [29, 36, 1.3], [41, 49, .8], [52, 27, 1]];
const CHIPS = [[8, 2.6, 0, .8], [22, 3.1, .7, .6], [37, 2.4, 1.3, .9], [55, 2.9, .3, .7], [70, 3.3, 1, .9], [86, 2.5, .5, .6]];

export function KrakenReveal({ onDone, again }: {
  /** They've said whether they're playing as the Kraken, or shut the hatch. */
  onDone: () => void;
  /** Watching it over, from the Back Room's page. */
  again?: boolean;
}) {
  const t = useT(), words = t.backRoom.kraken;
  const [path, setPath] = useState<Step[]>(["under"]);
  const step = path[path.length - 1];
  const pose = POSE[step];
  const playingIt = usePresentationPrefs().character === "kraken";
  const section = useRef<HTMLElement>(null);

  const go = (to: Step) => setPath((was) => [...was, to]);
  const end = step === "yours";

  // What's heard at each step. Nothing carries on into the next one.
  const before = path[path.length - 2];
  useEffect(() => {
    let ticket = 0;
    if (step === "under") for (const at of [0.35, 0.75, 1.0]) audioManager.play("hatch-knock", { delaySeconds: at });
    else if (before === "under") audioManager.play("hatch-open");
    if (step === "up") ticket = audioManager.playStinger("kraken", "select");
    else if (step === "yours") ticket = audioManager.playStinger("kraken", "win");
    else audioManager.play("mutter-kraken", { delaySeconds: step === "under" ? 1.35 : 0.1 });
    if (step === "rule") STAGES.forEach((_, i) => audioManager.play("card-deal", { delaySeconds: 0.35 + i * 0.08, gain: 0.6 }));
    return () => audioManager.stopStinger(ticket);
  }, [step, before]);

  // The next thing to say is always under the thumb, or the Enter key.
  useEffect(() => { section.current?.querySelector<HTMLElement>("[data-first]")?.focus({ preventScroll: true }); }, [step]);

  const leave = useRef(() => {});
  useEffect(() => { leave.current = end ? onDone : () => go("yours"); });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") leave.current(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const play = () => {
    storeCharacter("kraken");
    audioManager.playConfirm();
    onDone();
  };
  const line = words.scene[step];

  return (
    <section
      ref={section}
      className={cn("br-outcome kr-reveal", characterFontVars)}
      role="dialog"
      aria-modal
      aria-label="Kraken"
      data-step={step}
      data-from={before}
      data-testid="kraken-reveal"
    >
      <div className="kr-room" aria-hidden>
        <span className="kr-flood"><i /></span>
        {end && (
          <span className="oc-rain">
            {CHIPS.map(([x, for_, wait, s], i) => <i key={i} style={{ "--x": `${x}%`, "--t": `${for_}s`, "--w": `${wait}s`, "--s": s } as CSSProperties} />)}
          </span>
        )}
        <div className="kr-lamp"><i /><svg viewBox="0 0 120 92"><path d="M60 0V34" /><path d="M43 34H77L112 82H8Z" /><path d="M8 82H112L104 90H16Z" /><path d="M52 42 30 74M62 42 52 74" /></svg></div>
        <i className="kr-floor" />
        <svg className="kr-wet" viewBox="0 0 600 70"><path d="M6 40C2 24 40 22 66 26S122 14 138 28 118 50 92 48 12 60 6 40ZM430 46C424 30 470 34 492 28S560 20 584 34 590 60 556 58 436 64 430 46Z" /><path d="M30 36C44 32 62 34 78 35M500 42C520 37 540 39 556 42" /></svg>
        <svg className="kr-hole" viewBox="0 0 600 130"><path d="M78 8H522L596 122H4Z" /></svg>
        <span className="kr-crack"><SafeImg src="/characters/kraken/head-dark.svg" /></span>
        <span className="kr-lid" data-way="back"><i /></span>
        <span className="kr-rise" data-pose={pose}>
          <SafeImg className="kr-ink" src="/characters/kraken/ink.svg" />
          <SafeImg className="kr-arm" src="/characters/kraken/arm.svg" />
          <SafeImg className="kr-arm" src="/characters/kraken/arm.svg" />
          <SafeImg className="kr-arm" src="/characters/kraken/arm.svg" />
          <span className="kr-captain">
            {POSES.map((p) => <span key={p} data-pose={p} data-on={p === pose || undefined}><SafeImg src={`/characters/kraken/${p}.svg`} /></span>)}
          </span>
        </span>
        <span className="kr-lid" data-way="shut"><i /></span>
        <span className="kr-drops">{DROPS.map(([x, y, s], i) => <i key={i} style={{ "--x": x, "--y": y, "--s": s } as CSSProperties} />)}</span>
        {step === "under" && [0, 1, 2].map((i) => <b key={i} className="kr-knock">{words.scene.knocks}</b>)}
      </div>

      <div className="kr-words">
        {/* Read out whole: on the screen it comes a word at a time. */}
        <p className="sr-only" aria-live="polite">{line}</p>
        {end && <h1>{words.yours}</h1>}
        <div className="kr-talk" key={step}>
          <b className="kr-who" aria-hidden>{step === "under" ? "???" : "Kraken"}</b>
          <blockquote className="br-says" aria-hidden data-testid="kraken-line"><Spoken text={line} /></blockquote>
          {step === "rule" && <ol className="kr-beaten" aria-hidden>{STAGES.map((s) => <Beaten key={s.id} stage={s} />)}</ol>}
        </div>
        {end ? (
          <>
            {!again && <p className="kr-line">{words.reveal}</p>}
            <div className="oc-keys">
              {!(again && playingIt) && (
                <button type="button" data-first className="opening-action" onClick={play} data-testid="kraken-reveal-play">{words.play} <ArrowRight /></button>
              )}
              <button type="button" data-first={(again && playingIt) || undefined} className="opening-action opening-join" onClick={onDone} data-testid="kraken-reveal-later">
                {again ? words.shut : words.later}
              </button>
            </div>
          </>
        ) : (
          <div className="kr-replies" key={`${step}-replies`}>
            {repliesTo(step, path, words.scene).map((reply, i) => (
              <button
                key={reply.to}
                type="button"
                data-first={i === 0 || undefined}
                className={cn("opening-action", i > 0 && "opening-join")}
                data-testid={`kraken-say-${reply.to}`}
                onClick={() => { audioManager.play("ui-click"); go(reply.to); }}
              >
                {reply.says}
              </button>
            ))}
          </div>
        )}
      </div>

      {!end && (
        <button type="button" className="kr-skip" onClick={() => go("yours")} data-testid="kraken-skip">{words.scene.skip} <SkipForward aria-hidden /></button>
      )}
    </section>
  );
}

/** A line, a word at a time; in Chinese a phrase at a time, so that no line
 * can start with a comma. */
function Spoken({ text }: { text: string }) {
  const zh = useLang().lang === "zh";
  const bits = text.match(zh ? /[^，。？！：]+[，。？！：]*/g : /\S+\s*/g) ?? [text];
  const before = (i: number) => bits.slice(0, i).join("").length * 0.6;
  return bits.map((bit, i) => <span key={i} style={{ "--i": zh ? before(i) : i } as CSSProperties}>{bit}</span>);
}

/** One of the ten, and how they took it. */
function Beaten({ stage }: { stage: Stage }) {
  const faces = stage.id === "house" ? opponentsAt(stage, null).slice(-3) : [stage.id];
  return (
    <li style={stageColours(stage.id)} data-many={faces.length > 1 || undefined}>
      {faces.map((id) => <SafeImg key={id} src={`/characters/${id}/head-lose.svg`} />)}
    </li>
  );
}
