"use client";

import { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { academy } from "@/hooks/useAcademy";
import { scoreOf, weaknesses, type DecisionNote, type KeptSpot, type Leak, type SessionSummary } from "@/lib/academy";
import { useAcademyText, type AcademyText } from "@/lib/i18n/academy";
import { useT } from "@/lib/i18n/LanguageProvider";
import { cardOf } from "@/server/ai/fastEval";
import { PlayingCard } from "../PlayingCard";
import { GradeBar } from "./charts";
import { blinds, signed, spaced } from "./explain";
import { Mark } from "./Stamp";

/** What was done, in words: sizes in big blinds, since the table they were
 * made at may be long gone. */
function noteWords(kind: DecisionNote["did"], to: number, note: DecisionNote, a: AcademyText, t: ReturnType<typeof useT>): string {
  return kind === "raise" ? `${note.situation === "betOrCheck" && note.street ? t.actions.bet : t.actions.raise} ${a.bb(blinds(to))}` : t.actions[kind];
}

export function SpotLine({ spot, a, children }: { spot: KeptSpot; a: AcademyText; children?: React.ReactNode }) {
  const t = useT(), { note } = spot, did = noteWords(note.did, note.didTo, note, a, t), best = noteWords(note.best, note.bestTo, note, a, t);
  return (
    <li className="academy-line">
      <span className="academy-line-cards">
        <span>{spot.hole.map((c) => <PlayingCard key={c} card={cardOf(c)} size="sm" instant />)}</span>
        {spot.board.length > 0 && <span>{spot.board.map((c) => <PlayingCard key={c} card={cardOf(c)} size="sm" instant />)}</span>}
      </span>
      <span className="academy-line-text">
        <b><Mark grade={note.grade} label={a.grades[note.grade]} />{a.streets[note.street]} · {a.places[note.place]}</b>
        <span>{spaced(did === best ? a.summary.right(did) : a.summary.did(did, best))}{note.lost >= 0.05 && <>{" "}<em>−{a.bb(blinds(note.lost))}</em></>}</span>
      </span>
      {children}
    </li>
  );
}

/** How the session's gone: the grades, the decisions worth remembering, and
 * what to work on next. */
export function SessionReport({ roomId, onReplay, onPractise }: { roomId: string; onReplay: (id: string) => void; onPractise: (leak: Leak) => void }) {
  const a = useAcademyText();
  const [got, setGot] = useState<(SessionSummary & { saved: boolean }) | null>(null);
  useEffect(() => {
    let here = true;
    void academy.summary(roomId).then((res) => { if (here && res.ok) setGot(res.summary); });
    return () => { here = false; };
  }, [roomId]);
  if (!got) return <p className="academy-small">{a.page.loading}</p>;
  const { tally } = got, score = scoreOf(tally), weak = weaknesses(got.leaks, 1).slice(0, 3);
  if (score === null) return <p>{a.summary.none}</p>;
  return (
    <div className="session-report" data-testid="session-report">
      <dl className="academy-tiles">
        <div data-hero=""><dt>{a.summary.accuracy}</dt><dd>{Math.round(score)}</dd></div>
        <div><dt>{a.summary.decisions}</dt><dd>{tally.n}</dd></div>
        <div><dt>{a.summary.given}</dt><dd>{a.bb(blinds(tally.lost))}</dd></div>
        <div><dt>{a.summary.hands}</dt><dd>{got.hands}<small>{a.summary.minutes(got.minutes)}</small></dd></div>
      </dl>
      <GradeBar grades={got.grades} a={a} />
      <h4>{a.summary.next}</h4>
      {weak.length ? (
        <ul className="academy-leaks">
          {weak.map((w) => (
            <li key={w.leak}><div><b>{a.leaks[w.leak].name}</b><small>{a.summary.leak(w.n, blinds(w.lost))}</small><p>{a.leaks[w.leak].tip}</p></div>
              <button type="button" className="coach-key" onClick={() => onPractise(w.leak)}>{a.summary.practise}</button></li>
          ))}
        </ul>
      ) : <p>{a.summary.nextNone}</p>}
      <h4>{a.summary.worst}</h4>
      {got.worst.length ? <ul className="academy-lines">{got.worst.slice(0, 3).map((s) => (
        <SpotLine key={s.id} spot={s} a={a}><button type="button" className="coach-key" aria-label={a.summary.replay} onClick={() => onReplay(s.id)}><RotateCcw aria-hidden /><span>{a.summary.replay}</span></button></SpotLine>
      ))}</ul> : <p>{a.summary.noWorst}</p>}
      {got.best.length > 0 && <><h4>{a.summary.best}</h4><ul className="academy-lines">{got.best.slice(0, 3).map((s) => <SpotLine key={s.id} spot={s} a={a} />)}</ul></>}
      {got.hands > 0 && <p className="academy-small">{a.summary.chips(signed(got.net))}</p>}
      {!got.saved && <p className="academy-small">{a.summary.unsaved}</p>}
    </div>
  );
}
