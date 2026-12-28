"use client";

import { useState, type ReactNode } from "react";
import { ChevronsUpDown } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { audioManager } from "@/audio/AudioManager";
import { ACADEMY_BLINDS, ACADEMY_STACKS, FEEDBACK, PRACTICES, type AcademyOpponent, type AcademySetup, type Leak } from "@/lib/academy";
import { BOT_DIFFICULTIES, BOT_STYLE, type BotDifficulty } from "@/lib/bots";
import { CHARACTERS, characterById, type CharacterId, type HouseId } from "@/lib/characters";
import { formatChips } from "@/lib/format";
import { useAcademyText } from "@/lib/i18n/academy";
import { useT } from "@/lib/i18n/LanguageProvider";
import { SafeImg } from "../SafeImg";
import { RangeWall } from "./RangeWall";

const click = () => audioManager.play("ui-click", { gain: 0.6 });

/** Setting a table: who's at it, what gets dealt and when the coach speaks.
 * The wall follows along. */
export function Classroom({ setup, mine, weak, onChange, children }: {
  setup: AcademySetup;
  mine: CharacterId | null;
  /** What's been costing them the most. */
  weak: Leak | null;
  onChange: (patch: Partial<AcademySetup>) => void;
  children: ReactNode;
}) {
  const t = useT(), a = useAcademyText(), { opponents } = setup;
  const [about, setAbout] = useState<HouseId>("tycoon");
  const levels = opponents.filter((o) => o.character !== "tycoon"), level = levels.length && levels.every((o) => o.difficulty === levels[0].difficulty) ? levels[0].difficulty : null;
  const set = (list: AcademyOpponent[]) => {
    click();
    onChange({ opponents: list, ...(list.length < 2 && setup.practice === "multiway" ? { practice: "mixed" as const } : {}) });
  };
  const toggle = (id: HouseId) => {
    setAbout(id);
    const on = opponents.some((o) => o.character === id);
    if (on ? opponents.length === 1 : opponents.length === 7) return;
    set(on ? opponents.filter((o) => o.character !== id) : [...opponents, { character: id, difficulty: level ?? "medium" }]);
  };
  const next = (d: BotDifficulty) => BOT_DIFFICULTIES[(BOT_DIFFICULTIES.indexOf(d) + 1) % BOT_DIFFICULTIES.length];

  return (
    <div className="classroom">
      <section className="class-line">
        <h2>{a.page.who}<small>{a.page.seats(opponents.length)}</small></h2>
        <ul className="lineup">
          {CHARACTERS.map(({ id, name, color, deep, ground }) => {
            const there = opponents.find((o) => o.character === id), boss = id === "tycoon", you = !boss && id === mine;
            return (
              <li key={id} data-on={there ? "" : undefined} data-boss={boss || undefined} style={{ "--c": ground?.color ?? color, "--d": ground?.deep ?? deep } as React.CSSProperties}>
                <button type="button" className="lineup-face" aria-pressed={Boolean(there)} disabled={you} data-testid={`academy-seat-${id}`} onClick={() => toggle(id)} onPointerEnter={() => setAbout(id)} onFocus={() => setAbout(id)}>
                  <SafeImg src={`/characters/${id}/head.svg`} /><b>{name}</b>
                </button>
                {you ? <span className="lineup-level">{a.panel.you}</span>
                  : there && !boss ? <button type="button" className="lineup-level" aria-label={`${name}: ${a.page.levels[there.difficulty]}`} title={a.page.level} onClick={() => set(opponents.map((o) => (o === there ? { ...o, difficulty: next(o.difficulty) } : o)))}>{a.page.levels[there.difficulty]}<ChevronsUpDown aria-hidden /></button>
                  : there && <span className="lineup-level">{a.page.solver}</span>}
              </li>
            );
          })}
        </ul>
        <p className="class-about" aria-live="polite"><b>{characterById(about)!.name}</b> {about === "tycoon" ? a.page.boss : a.page.style(t.bots.styles[BOT_STYLE[about]], t.bots.styleLines[BOT_STYLE[about]])}</p>
        {levels.length > 1 && (
          <div className="class-levels" role="group" aria-label={a.page.level}>
            <span>{a.page.level}</span>
            <div className="academy-choices">{BOT_DIFFICULTIES.map((d) => <button key={d} type="button" aria-pressed={level === d} onClick={() => set(opponents.map((o) => (o.character === "tycoon" ? o : { ...o, difficulty: d })))}>{a.page.levels[d]}</button>)}</div>
          </div>
        )}
      </section>

      <section className="class-what">
        <h2>{a.page.what}</h2>
        <ul className="class-plates">
          {PRACTICES.filter((p) => p !== "multiway" || opponents.length > 1).map((p) => (
            <li key={p}><button type="button" data-mine={p === "mine" || undefined} aria-pressed={setup.practice === p} data-testid={`academy-practice-${p}`} onClick={() => { click(); onChange({ practice: p }); }}>
              <b>{a.practices[p].name}</b><span>{p === "mine" && weak ? a.page.mineNow(a.leaks[weak].name) : a.practices[p].line}</span>
            </button></li>
          ))}
        </ul>
        {setup.practice === "hands" && <label className="academy-switch"><Switch checked={setup.lively} onCheckedChange={(on) => onChange({ lively: on })} />{a.page.lively}</label>}
      </section>

      <section className="class-when">
        <h2>{a.page.when}</h2>
        <ul className="class-plates">
          {FEEDBACK.map((f) => (
            <li key={f}><button type="button" aria-pressed={setup.feedback === f} data-testid={`academy-when-${f}`} onClick={() => { click(); onChange({ feedback: f }); }}><b>{a.feedback[f].name}</b><span>{a.feedback[f].line}</span></button></li>
          ))}
        </ul>
      </section>

      <section className="class-chips">
        <div><h2>{a.page.stacks}</h2><div className="academy-choices">{[...ACADEMY_STACKS, null].map((s) => <button key={String(s)} type="button" aria-pressed={setup.stack === s} data-testid={`academy-stack-${s ?? "any"}`} onClick={() => { click(); onChange({ stack: s }); }}>{s === null ? a.page.stacksAny : a.bb(String(s))}</button>)}</div></div>
        <div><h2>{a.page.blinds}</h2><div className="academy-choices">{ACADEMY_BLINDS.map((b) => <button key={b} type="button" aria-pressed={setup.bigBlind === b} onClick={() => { click(); onChange({ bigBlind: b }); }}>{`${formatChips(b / 2)} / ${formatChips(b)}`}</button>)}</div></div>
      </section>

      <aside className="class-wall"><RangeWall players={opponents.length + 1} stack={setup.stack} /></aside>
      {children}
    </div>
  );
}
