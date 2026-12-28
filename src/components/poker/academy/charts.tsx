"use client";

import { useId, useState } from "react";
import { GRADES, scoreOf, type Grade, type Tally } from "@/lib/academy";
import type { AcademyText } from "@/lib/i18n/academy";
import { Mark } from "./Stamp";
import { blinds, pct } from "./explain";

/** How the grades split: one bar in five parts, named underneath. */
export function GradeBar({ grades, a }: { grades: Record<Grade, number>; a: AcademyText }) {
  const all = GRADES.reduce((sum, g) => sum + grades[g], 0);
  if (!all) return null;
  return (
    <figure className="grade-bar">
      <figcaption className="sr-only">{a.record.grades}</figcaption>
      <div role="img" aria-label={GRADES.map((g) => `${a.grades[g]} ${grades[g]}`).join(", ")}>
        {GRADES.map((g) => grades[g] > 0 && <span key={g} data-grade={g} style={{ flexGrow: grades[g] }} title={`${a.grades[g]}: ${grades[g]} (${pct(grades[g] / all)})`} />)}
      </div>
      <ul>{GRADES.map((g) => <li key={g}><Mark grade={g} />{a.grades[g]} <b>{grades[g]}</b></li>)}</ul>
    </figure>
  );
}

/** Accuracy, fifty decisions at a time. The block still being filled is the
 * last point, hollow. */
export function TrendChart({ blocks, a }: { blocks: Tally[]; a: AcademyText }) {
  const [at, setAt] = useState<number | null>(null), id = useId();
  const W = 640, H = 190, L = 34, R = 46, T = 14, B = 22, points = blocks.map((b) => scoreOf(b) ?? 0);
  // Never more of the scale than there's something on, and never so little
  // that a wobble looks like a cliff.
  const low = Math.max(0, Math.min(50, Math.floor((Math.min(...points) - 5) / 25) * 25)), x = (i: number) => L + (points.length < 2 ? 0 : (i / (points.length - 1)) * (W - L - R)), y = (v: number) => T + (1 - (v - low) / (100 - low)) * (H - T - B);
  const line = points.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(""), last = points.length - 1, full = blocks[last].n >= 50;
  const near = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect(), px = ((e.clientX - box.left) / box.width) * W;
    setAt(Math.max(0, Math.min(last, Math.round(((px - L) / (W - L - R)) * last))));
  };
  const from = (i: number) => blocks.slice(0, i).reduce((sum, b) => sum + b.n, 0) + 1, shown = at ?? last;
  return (
    <figure className="trend">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={id} tabIndex={0} onPointerMove={near} onPointerDown={near} onPointerLeave={() => setAt(null)}
        onKeyDown={(e) => { const step = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0; if (step) { e.preventDefault(); setAt(Math.max(0, Math.min(last, shown + step))); } }}>
        <title id={id}>{a.record.trend}</title>
        {[low, (low + 100) / 2, 100].map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="trend-grid" /><text x={L - 7} y={y(v) + 4} textAnchor="end">{Math.round(v)}</text></g>)}
        {at !== null && <line x1={x(at)} x2={x(at)} y1={T} y2={H - B} className="trend-cross" />}
        {points.length > 1 && <path d={`${line}L${x(last)} ${y(low)}L${x(0)} ${y(low)}Z`} className="trend-area" />}
        <path d={line} className="trend-line" />
        {at !== null && at !== last && <circle cx={x(at)} cy={y(points[at])} r="5" className="trend-dot" />}
        <circle cx={x(last)} cy={y(points[last])} r="5" className="trend-dot" data-open={!full || undefined} />
        <text x={x(last) + 11} y={y(points[last]) + 5} className="trend-end">{Math.round(points[last])}</text>
      </svg>
      <figcaption aria-live="polite"><b>{Math.round(points[shown])}</b> {a.record.block(from(shown), from(shown) + blocks[shown].n - 1)} · {a.record.lost(blinds(blocks[shown].lost))}</figcaption>
    </figure>
  );
}

/** Accuracy for each of a few kinds of thing: bars from nought to a hundred,
 * paler where there's too little to go on. */
export function Breakdown({ rows, a }: { rows: { key: string; name: string; tally: Tally }[]; a: AcademyText }) {
  return (
    <ul className="breakdown">
      {rows.map(({ key, name, tally }) => {
        const score = scoreOf(tally);
        return (
          <li key={key} data-few={tally.n < 10 || undefined} title={score === null ? undefined : `${name}: ${Math.round(score)} · ${a.record.of(tally.n)} · ${a.record.lost(blinds(tally.lost))}${tally.n < 10 ? ` · ${a.record.few}` : ""}`}>
            <span>{name}<small>{a.record.of(tally.n)}</small></span>
            <i><b style={{ width: `${score ?? 0}%` }} /></i>
            <em>{score === null ? "–" : Math.round(score)}</em>
          </li>
        );
      })}
    </ul>
  );
}
