"use client";

import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { scoreOf, weaknesses, type AcademyProfile, type Leak, type Tally } from "@/lib/academy";
import { useAcademyText, type AcademyText } from "@/lib/i18n/academy";
import { useLang } from "@/lib/i18n/LanguageProvider";
import { Breakdown, GradeBar, TrendChart } from "./charts";
import { blinds } from "./explain";
import { SpotLine } from "./SessionReport";

const PLACES = ["utg", "ep", "mp", "hj", "co", "btn", "sb", "bb"] as const;
const HANDS = ["two", "top", "pair", "draw", "air", "bigPair", "smallPair", "bigCards", "suitedAce", "suited", "rest"] as const;
const SITUATIONS = ["open", "versusRaise", "versusReraise", "betOrCheck", "versusBet", "allIn"] as const;
const VIEWS = ["street", "place", "hand", "situation"] as const;

interface Row { key: string; name: string; tally: Tally }
function rowsOf(record: AcademyProfile, view: (typeof VIEWS)[number], a: AcademyText): Row[] {
  const all: Row[] = view === "street" ? record.street.map((tally, i) => ({ key: String(i), name: a.streets[i], tally }))
    : view === "place" ? PLACES.map((key) => ({ key, name: a.places[key], tally: record.place[key]! }))
    : view === "hand" ? HANDS.map((key) => ({ key, name: a.hands[key], tally: record.hand[key]! }))
    : SITUATIONS.map((key) => ({ key, name: a.situations[key], tally: record.situation[key]! }));
  return all.filter((r) => r.tally?.n);
}

/** Everything there is to say about how it's been going: the score first,
 * then where it comes from, then what to do about it. */
export function ReportCard({ record, onPractise, onReplay }: { record: AcademyProfile | null | undefined; onPractise: (leak: Leak) => void; onReplay: (id: string) => void }) {
  const a = useAcademyText(), { lang } = useLang(), r = a.record;
  const [view, setView] = useState<(typeof VIEWS)[number]>("street"), [numbers, setNumbers] = useState(false);
  if (!record) return <p className="report-empty" data-testid="academy-record">{record === null ? a.page.noRecord : a.page.loading}</p>;
  const score = scoreOf(record.all);
  if (score === null) return <p className="report-empty" data-testid="academy-record">{a.page.empty}<small>{a.page.private}</small></p>;

  const full = record.blocks.filter((b) => b.n >= 50).map((b) => Math.round(scoreOf(b)!)), change = full.length > 1 ? full.at(-1)! - full.at(-2)! : null;
  const weak = weaknesses(record.leaks).slice(0, 4), waiting = record.kept.filter((k) => !k.fixed).reverse(), fixed = record.kept.length - waiting.length;
  const rows = rowsOf(record, view, a), day = new Intl.DateTimeFormat(lang === "zh" ? "zh-CN" : "en", { day: "numeric", month: "short" });
  return (
    <div className="report-card" data-testid="academy-record">
      <div>
        <section className="report-score">
          <h2>{r.accuracy}</h2>
          <p className="report-hero">{Math.round(score)}{change !== null && <small data-up={change > 0 || undefined} data-down={change < 0 || undefined}>{change === 0 ? r.steady : r.versus(`${change > 0 ? "+" : "−"}${Math.abs(change)}`)}</small>}</p>
          <p className="report-note">{r.accuracyNote}</p>
          <dl>
            <div><dt>{r.given}</dt><dd>{blinds((record.all.lost / record.all.n) * 100)}</dd><dd className="report-note">{r.givenNote}</dd></div>
            <div><dt>{a.summary.decisions}</dt><dd>{record.all.n.toLocaleString("en")}</dd><dd className="report-note">{r.hands(record.hands.toLocaleString("en"))}</dd></div>
          </dl>
          <GradeBar grades={record.grades} a={a} />
        </section>
        <section className="report-leaks">
          <h2>{r.leaks}</h2>
          {weak.length ? (
            <ul className="academy-leaks">{weak.map((w) => (
              <li key={w.leak}><div><b>{a.leaks[w.leak].name}</b><small>{a.summary.leak(w.n, blinds(w.lost))}</small><p>{a.leaks[w.leak].tip}</p></div>
                <button type="button" className="coach-key" data-testid={`academy-practise-${w.leak}`} onClick={() => onPractise(w.leak)}>{r.practise}</button></li>
            ))}</ul>
          ) : <p>{r.leaksNone}</p>}
        </section>
        <section className="report-kept">
          <h2>{r.kept}{fixed > 0 && <small>{r.fixed}: {fixed}</small>}</h2>
          {waiting.length ? <ul className="academy-lines">{waiting.slice(0, 6).map((k) => (
            <SpotLine key={k.id} spot={k} a={a}><button type="button" className="coach-key" onClick={() => onReplay(k.id)}><RotateCcw aria-hidden />{r.replay}</button></SpotLine>
          ))}</ul> : <p>{r.keptNone}</p>}
        </section>
      </div>
      <div>
        <section className="report-trend">
          <h2>{r.trend}</h2>
          {record.blocks.length > 1 ? <><TrendChart blocks={record.blocks} a={a} /><p className="report-note">{r.trendNote}</p></> : <p>{r.trendSoon(Math.max(1, 51 - record.all.n))}</p>}
        </section>
        <section className="report-by">
          <h2>{r.breakdown}</h2>
          <div className="academy-choices" role="group" aria-label={r.breakdown}>{VIEWS.map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>{r.by[v]}</button>)}</div>
          {numbers ? (
            <table>
              <thead><tr><th>{r.by[view]}</th><th>{a.summary.decisions}</th><th>{a.summary.accuracy}</th><th>{r.slips}</th><th>{r.lostShort}</th></tr></thead>
              <tbody>{rows.map((x) => <tr key={x.key}><th scope="row">{x.name}</th><td>{x.tally.n}</td><td>{Math.round(scoreOf(x.tally)!)}</td><td>{x.tally.slips}</td><td>{blinds(x.tally.lost)}</td></tr>)}</tbody>
            </table>
          ) : <Breakdown rows={rows} a={a} />}
          <button type="button" className="report-numbers" aria-pressed={numbers} onClick={() => setNumbers(!numbers)}>{numbers ? r.hideTable : r.table}</button>
        </section>
        {record.sessions.length > 0 && (
          <section className="report-sessions">
            <h2>{r.sessions}</h2>
            <ul>{[...record.sessions].reverse().slice(0, 10).map((s) => <li key={s.id}><time dateTime={new Date(s.at).toISOString()}>{day.format(s.at)}</time><span>{r.session(s.hands, s.tally.n)}</span><b>{s.tally.n ? Math.round(scoreOf(s.tally)!) : "–"}</b></li>)}</ul>
          </section>
        )}
      </div>
      <p className="report-private">{a.page.private}</p>
    </div>
  );
}
