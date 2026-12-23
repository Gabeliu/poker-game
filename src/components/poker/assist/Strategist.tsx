"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { toast } from "sonner";
import { bestMove, waitingOn, type AssistAnswer, type AssistMove, type AssistOpponent } from "@/lib/assist";
import { characterById } from "@/lib/characters";
import { shortChips, shortSignedChips } from "@/lib/format";
import { useLang, useT } from "@/lib/i18n/LanguageProvider";
import type { Dict } from "@/lib/i18n";
import { translateMessage } from "@/lib/i18n/messages";
import type { ClientRoomView } from "@/lib/types";
import { useRoomStore } from "@/hooks/useRoomStore";
import { strategistStage, useStrategist, useStrategistStore } from "@/hooks/useStrategist";
import { SafeImg } from "../SafeImg";
import { Fan } from "./StrategistButton";
import "./strategist.css";

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** A move in the words on the keys. */
function moveWords(m: AssistMove, a: AssistAnswer, room: ClientRoomView, t: Dict): string {
  if (m.kind === "fold") return t.actions.fold;
  if (m.kind === "check") return t.actions.check;
  if (m.kind === "call") return t.actions.callAmount(shortChips(a.toCall));
  if (m.allIn) return t.assist.allIn(shortChips(m.to));
  return room.hand.currentBetAmount > 0 ? t.assist.raiseTo(shortChips(m.to)) : t.assist.betTo(shortChips(m.to));
}

/** One line for why, from the numbers in the answer. `unopened`: before the
 * flop, with nobody in but the blinds. */
function whyLine(a: AssistAnswer, unopened: boolean, t: Dict): string {
  const why = t.assist.why, best = bestMove(a.moves);
  const often = a.moves.reduce((sum, m) => sum + (m.kind === best.kind ? m.share : 0), 0);
  if (often < 0.58) return why.mix;
  if (unopened && best.kind === "fold") return why.foldStart;
  if (unopened && best.kind === "raise") return why.openStart;
  if (best.kind === "fold") return a.need !== null && a.equity < a.need ? why.foldPrice(pct(a.equity), pct(a.need)) : why.foldClose;
  if (best.kind === "call") return a.need !== null && a.equity >= a.need ? why.callPrice(pct(a.equity), pct(a.need)) : why.callClose;
  if (best.kind === "check") return a.equity > 0.68 ? why.trap : why.check;
  return a.equity >= 0.56 ? why.value : a.equity < 0.42 ? why.bluff : why.pressure;
}

/**
 * G-Money's strategist while it's on: a line along the top of the dock,
 * always the same height, so nothing moves when it speaks. What it would do
 * and how often; tapping a raise opens the bet panel at that amount. The
 * reasoning is in the side panel where there is one, or a tap away.
 */
export default function Strategist({ room }: { room: ClientRoomView }) {
  const t = useT(), { lang } = useLang();
  useStrategist(room);
  const s = useStrategistStore();
  const stage = strategistStage(room, s);
  const [open, setOpen] = useState(false);
  if (stage === "off") return null;
  const answer = stage === "told" ? s.answer : null;
  const best = answer && bestMove(answer.moves);
  const shown = answer ? [best!, ...answer.moves.filter((m) => m !== best && m.share >= 0.05)].slice(0, 3) : [];
  const line =
    stage === "waiting" ? t.assist.waiting(waitingOn(room.players, room.assist!).map((p) => p.displayName).join(t.assist.and))
    : stage === "watching" ? t.assist.watching
    : stage === "thinking" ? t.assist.thinking
    : stage === "stuck" ? translateMessage(s.error!, lang)
    : null;
  return (
    <div className="strategist" data-testid="strategist" data-stage={stage} data-settled={s.settled || undefined}>
      <span className="strategist-mark" title={t.assist.name}><Fan /></span>
      <div className="strategist-says" role="status" aria-live="polite">
        {line && <p>{line}{stage === "thinking" && <i aria-hidden />}</p>}
        {answer && shown.map((m, i) => {
          const words = moveWords(m, answer, room, t);
          const inside = <><b>{words}</b><small>{pct(m.share)}</small></>;
          return m.kind === "raise" ? (
            <button
              key={`${m.kind}${m.to}`} type="button" data-kind={m.kind} data-best={i === 0 || undefined} data-testid={`strategist-move-${i}`}
              aria-label={t.assist.setAmount(words)} title={t.assist.setAmount(words)}
              onClick={() => useStrategistStore.setState({ wish: { turn: answer.turn, to: m.to } })}
            >{inside}</button>
          ) : <span key={m.kind} data-kind={m.kind} data-best={i === 0 || undefined} data-testid={`strategist-move-${i}`}>{inside}</span>;
        })}
      </div>
      {answer && (
        <p className="strategist-odds">
          <span>{t.assist.equity} <b>{pct(answer.equity)}</b></span>
          {answer.need !== null && <span>{t.assist.price} <b>{pct(answer.need)}</b></span>}
        </p>
      )}
      <button type="button" className="strategist-more" aria-expanded={open} aria-label={open ? t.assist.less : t.assist.more} data-testid="strategist-more" onClick={() => setOpen((v) => !v)}>
        {open ? <ChevronDown aria-hidden /> : <ChevronUp aria-hidden />}
      </button>
      {answer && <Ribbon answer={answer} />}
      {open && <Sheet room={room} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** How the moves split, along the bottom edge. */
function Ribbon({ answer }: { answer: AssistAnswer }) {
  const order = { fold: 0, check: 1, call: 1, raise: 2 } as const;
  return (
    <span className="strategist-ribbon" aria-hidden>
      {[...answer.moves].sort((a, b) => order[a.kind] - order[b.kind] || a.to - b.to).map((m) => <i key={`${m.kind}${m.to}`} data-kind={m.kind} style={{ flexGrow: Math.max(0.001, m.share) }} />)}
    </span>
  );
}

/** The reasoning over the table, where there's no side panel for it. */
function Sheet({ room, onClose }: { room: ClientRoomView; onClose: () => void }) {
  const t = useT();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const stage = typeof document === "undefined" ? null : document.querySelector(".table-stage");
  return stage && createPortal(
    <div className="strategist-sheet" data-testid="strategist-sheet" role="region" aria-label={t.assist.name}>
      <button type="button" className="strategist-close" aria-label={t.assist.less} onClick={onClose}><X aria-hidden /></button>
      <Reasoning room={room} />
    </div>,
    stage
  );
}

/** Everything behind the line: the moves and what they're worth, the odds,
 * and what each opponent might hold. */
export function Reasoning({ room }: { room: ClientRoomView }) {
  const t = useT();
  const s = useStrategistStore();
  const stage = strategistStage(room, s);
  const [who, setWho] = useState<string | null>(null);
  if (stage === "off") return null;
  // Between turns, the last thing it said stays up, dimmed.
  const answer = s.answer;
  if (!answer) {
    return (
      <div className="reasoning" data-testid="reasoning">
        <h3><Fan />{t.assist.name}</h3>
        <p className="reasoning-small">{t.assist.small}</p>
      </div>
    );
  }
  const best = bestMove(answer.moves);
  const them = answer.versus.find((v) => v.id === who) ?? answer.versus[0];
  const nameOf = (id: string) => {
    const p = room.players.find((x) => x.id === id);
    return p ? { name: p.displayName, head: characterById(p.character)?.id } : { name: "?", head: undefined };
  };
  const most = Math.max(...answer.moves.map((m) => m.share));
  return (
    <div className="reasoning" data-testid="reasoning" data-past={stage !== "told" || undefined}>
      <h3><Fan />{t.assist.name}</h3>
      <p className="reasoning-best" data-kind={best.kind}>{moveWords(best, answer, room, t)}</p>
      <p className="reasoning-why">{whyLine(answer, stage === "told" && room.hand.phase === "preflop" && answer.pot <= room.settings.smallBlind + room.settings.bigBlind, t)}</p>

      <h4>{t.assist.moves}{answer.moves.some((m) => m.ev !== null && m.kind !== "fold") && <span title={t.assist.worthLong}>{t.assist.worth}</span>}</h4>
      <ul className="reasoning-moves">
        {answer.moves.filter((m) => m.share >= 0.005 || m === best).map((m) => (
          <li key={`${m.kind}${m.to}`} data-kind={m.kind}>
            <b>{moveWords(m, answer, room, t)}</b>
            <span className="reasoning-bar"><i style={{ width: `${(m.share / most) * 100}%` }} /></span>
            <em>{pct(m.share)}</em>
            <small>{m.ev === null ? "" : m.kind === "fold" ? "0" : shortSignedChips(m.ev)}</small>
          </li>
        ))}
      </ul>

      <dl className="reasoning-odds">
        <div title={t.assist.equityLong}><dt>{t.assist.equity}</dt><dd>{pct(answer.equity)}</dd></div>
        <div title={t.assist.priceLong}><dt>{t.assist.price}</dt><dd>{answer.need === null ? t.assist.free : pct(answer.need)}</dd></div>
        <div><dt>{t.assist.pot}</dt><dd>{shortChips(answer.pot)}</dd></div>
        <div><dt>{t.assist.deep}</dt><dd>{t.assist.bigBlinds(answer.deep >= 10 ? String(Math.round(answer.deep)) : answer.deep.toFixed(1))}</dd></div>
      </dl>
      <p className="reasoning-place">{answer.last ? t.assist.position.last : t.assist.position.first}</p>

      {them && (
        <>
          <h4>{t.assist.range(nameOf(them.id).name)}</h4>
          {answer.versus.length > 1 && (
            <div className="reasoning-who">
              {answer.versus.map((v) => {
                const { name, head } = nameOf(v.id);
                return (
                  <button key={v.id} type="button" aria-pressed={v === them} aria-label={name} title={name} onClick={() => setWho(v.id)}>
                    {head ? <SafeImg src={`/characters/${head}/head.svg`} /> : name.slice(0, 1)}
                  </button>
                );
              })}
            </div>
          )}
          <Grid key={them.id} them={them} />
          <Habits them={them} />
        </>
      )}

      <p className="reasoning-sure" data-sure={answer.confidence}>
        <b>{t.assist.confidence[answer.confidence]}</b> {answer.confidence === "checked" ? t.assist.confidenceLine.checked(answer.accuracy! < 0.001 ? "0.1%" : `${(answer.accuracy! * 100).toFixed(1)}%`) : t.assist.confidenceLine[answer.confidence]}
      </p>
      <p className="reasoning-small">{t.assist.small}</p>
    </div>
  );
}

const RANKS = "AKQJT98765432";
function handName(i: number): string {
  const row = Math.floor(i / 13), col = i % 13;
  return row === col ? RANKS[row] + RANKS[row] : col > row ? `${RANKS[row]}${RANKS[col]}s` : `${RANKS[col]}${RANKS[row]}o`;
}

function Grid({ them }: { them: AssistOpponent }) {
  const t = useT();
  const [at, setAt] = useState<number | null>(null);
  const w = at === null ? 0 : them.grid[at];
  return (
    <>
      <div className="range-grid" data-testid="range-grid" onPointerLeave={() => setAt(null)}>
        {them.grid.map((v, i) => (
          <i
            key={i} style={{ "--w": v < 0.02 ? 0 : 0.12 + v * 0.88 } as React.CSSProperties} data-at={at === i || undefined}
            onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)}
          >{i % 14 === 0 ? RANKS[i / 14] : ""}</i>
        ))}
      </div>
      <p className="range-read">
        {at === null
          ? <>{t.assist.width(them.width < 0.1 ? `${(them.width * 100).toFixed(1)}%` : pct(them.width))}</>
          : <><b>{handName(at)}</b> {w >= 0.6 ? t.assist.cell.likely : w >= 0.2 ? t.assist.cell.possible : w >= 0.02 ? t.assist.cell.rare : t.assist.cell.none}</>}
      </p>
    </>
  );
}

function Habits({ them }: { them: AssistOpponent }) {
  const words = useT().assist;
  const lines = them.habits.map((h) => {
    const much = h.seen > h.expected;
    const say = h.what === "fold" ? (much ? words.habits.foldsLots : words.habits.foldsLittle) : much ? words.habits.raisesLots : words.habits.raisesLittle;
    return say(pct(h.seen), pct(h.expected));
  });
  if (!lines.length && !them.reads) return null;
  return (
    <ul className="reasoning-habits">
      {lines.map((l) => <li key={l} data-tip="">{l}</li>)}
      {them.reads && <li>{words.reads(pct(them.reads.vpip), pct(them.reads.foldToBet), them.reads.hands)}</li>}
    </ul>
  );
}

/** Asked before it comes out against the owner: a win with help is a win,
 * but not one for the seal. */
export function SealWarning({ onUse, onClose }: { onUse: () => void; onClose: () => void }) {
  const t = useT();
  return (
    <div className="seat-ask" role="group" aria-label={t.assist.name} data-testid="seal-warning">
      <p className="seat-ask-title"><Fan />{t.assist.name}</p>
      <p>{t.assist.noSeal}</p>
      <div>
        <button type="button" onClick={onClose}>{t.assist.alone}</button>
        <button type="button" onClick={onUse} data-yes="" data-testid="seal-warning-use">{t.assist.useAnyway}</button>
      </div>
    </div>
  );
}

/** Everyone else's side of it: the question, and once it's on, a tag that
 * says so, with the way to stop it. */
export function PracticeNotice({ room }: { room: ClientRoomView }) {
  const t = useT();
  const answerAssist = useRoomStore((s) => s.answerAssist);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const { assist } = room, me = room.you.playerId;
  const owner = assist && room.players.find((p) => p.id === assist.by);
  const others = assist ? room.players.filter((p) => !p.bot && p.id !== assist.by) : [];
  if (!assist || !owner || !me || !others.length) return null;
  const answer = async (agree: boolean) => {
    setBusy(true);
    const res = await answerAssist(agree);
    setBusy(false);
    setOpen(false);
    if (!res.ok) toast.error(res.error);
  };
  const mine = owner.id === me;
  if (!mine && !assist.agreed.includes(me)) {
    return (
      <div className="seat-ask practice-ask" data-testid="practice-ask" role="group" aria-label={t.assist.askTitle}>
        <p className="seat-ask-title"><Fan />{t.assist.askTitle}</p>
        <p>{t.assist.ask(owner.displayName)}</p>
        <p className="practice-foot">{t.assist.askFoot}</p>
        <div>
          <button type="button" disabled={busy} onClick={() => void answer(false)} data-testid="practice-no">{t.assist.no}</button>
          <button type="button" disabled={busy} onClick={() => void answer(true)} data-yes="" data-testid="practice-yes">{t.assist.yes}</button>
        </div>
      </div>
    );
  }
  // Agreed, but someone else hasn't yet: nothing's on.
  if (waitingOn(room.players, assist).length) return null;
  return (
    <>
      <button type="button" data-keep-clear className="practice-tag" data-testid="practice-tag" aria-expanded={open} aria-label={t.assist.practiceAria(owner.displayName)} onClick={() => setOpen((v) => !v)}>
        <Fan />{t.assist.practice}
      </button>
      {open && (
        <div className="seat-ask" data-testid="practice-about" role="group" aria-label={t.assist.practice}>
          <p className="seat-ask-title"><Fan />{t.assist.practice}</p>
          <p>{t.assist.about(owner.displayName)}</p>
          <div>
            <button type="button" disabled={busy} data-testid="practice-stop" onClick={() => (mine ? void useRoomStore.getState().setAssist(false).then(() => setOpen(false)) : void answer(false))}>{t.assist.stop}</button>
            <button type="button" onClick={() => setOpen(false)} data-yes="">{t.assist.keep}</button>
          </div>
        </div>
      )}
    </>
  );
}
