"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Lightbulb, Pause, Play, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { audioManager } from "@/audio/AudioManager";
import { academy, isSlip, shownDecisions, useAcademyStore } from "@/hooks/useAcademy";
import type { Decided, Verdict } from "@/lib/academy";
import { useAcademyText } from "@/lib/i18n/academy";
import { useT } from "@/lib/i18n/LanguageProvider";
import type { ClientRoomView } from "@/lib/types";
import { blinds, explain, moveWords, pct, signed } from "./explain";
import { Mark, Stamp } from "./Stamp";

/** Where the table's got to, as far as the coach's place in the dock goes. */
export type CoachStage =
  /** Nothing's been dealt. */
  | "ready"
  /** The keys are out: it only offers a hint. */
  | "turn"
  | "judging" | "verdict"
  | "paused"
  /** The others are playing. */
  | "playing"
  | "over";

export function coachStage(room: ClientRoomView, verdicts: Record<string, Verdict | null>): CoachStage {
  const table = room.academy!, last = table.decided.at(-1);
  if (room.hand.phase === "waiting") return "ready";
  if (room.hand.phase === "hand-complete") return "over";
  if (table.paused) return "paused";
  if (table.waiting && last) return verdicts[last.id] === undefined ? "judging" : "verdict";
  return room.hand.activePlayerId === room.you.playerId ? "turn" : "playing";
}

/** One they'd got wrong, right this time, and without looking. */
const put = (verdict: Verdict, d: Decided) => d.mends && !d.helped && (verdict.grade === "excellent" || verdict.grade === "good");

const nameIn = (room: ClientRoomView) => (id: string) => room.players.find((p) => p.id === id)?.displayName ?? "?";
const attempt = (what: Promise<{ ok: true } | { ok: false; error: string }>) => void what.then((res) => { if (!res.ok) toast.error(res.error); });

/** Opens the analysis: beside the table if it's there, else over it. */
export function openAnalysis(id: string | null) {
  useAcademyStore.setState({ looking: id });
  const side = [...document.querySelectorAll<HTMLElement>("aside .academy-panel")].find((el) => el.getClientRects().length > 0);
  if (!side) return useAcademyStore.setState({ sheet: true });
  side.removeAttribute("data-called");
  requestAnimationFrame(() => side.setAttribute("data-called", ""));
}

/** On your turn, along the top of the keys: a hint if it's wanted, and time
 * to think. Always the same height. */
export function CoachStrip({ room }: { room: ClientRoomView }) {
  const a = useAcademyText(), t = useT();
  const { coach, hint, verdicts } = useAcademyStore();
  const table = room.academy!;
  if (coachStage(room, verdicts) !== "turn" || !table.turn) return null;
  const mine = hint?.id === table.turn.id ? hint : null, study = mine?.study;
  const moves = study ? [study.moves[study.best], ...study.moves.filter((m, i) => i !== study.best && m.share >= 0.1).sort((x, y) => y.share - x.share)].slice(0, 3) : [];
  return (
    <div className="coach-strip" data-testid="coach-strip" data-coach={coach}>
      <div className="coach-strip-says" data-moves={study ? "" : undefined} role="status" aria-live="polite">
        {study ? moves.map((m, i) => (
          <span key={`${m.kind}${m.to}`} data-kind={m.kind} data-best={i === 0 || undefined}><b>{moveWords(m, study, t)}</b><small>{pct(m.share)}</small></span>
        )).concat(mine!.settled ? [] : <i key="more" className="coach-dots" aria-hidden />) : <p data-busy={mine || coach === "loading" ? "" : undefined}>{mine ? a.dock.hinting : coach === "loading" ? a.dock.warming : coach === "failed" ? a.dock.failed : table.turn.again ? a.dock.notCounted : a.dock.yourMove}</p>}
      </div>
      {coach === "failed" && <button type="button" onClick={() => academy.wake(room.id)}>{a.dock.again}</button>}
      {coach !== "failed" && (study
        ? <button type="button" onClick={() => openAnalysis(null)}>{a.dock.why}</button>
        : !mine && <button type="button" data-testid="coach-hint" title={a.dock.hintNote} onClick={() => academy.hint(room)}><Lightbulb aria-hidden />{a.dock.hint}</button>)}
      <button type="button" data-testid="coach-pause" onClick={() => attempt(academy.pause(room.id, true))}><Pause aria-hidden /><span>{a.dock.pause}</span></button>
    </div>
  );
}

/** What stands where the keys do for the rest of the hand: how you did, and
 * where to go from there. The same height as the keys and the strip. */
export function CoachCard({ room }: { room: ClientRoomView }) {
  const a = useAcademyText(), t = useT();
  const { verdicts, coach, looking } = useAcademyStore();
  const stage = coachStage(room, verdicts), shown = shownDecisions(room);
  const [busy, setBusy] = useState(false);
  const picked = (stage === "over" && shown.find((d) => d.id === looking)) || shown.at(-1);
  const verdict = picked ? verdicts[picked.id] : undefined;
  const active = room.players.find((p) => p.id === room.hand.activePlayerId);
  const me = room.players.find((p) => p.id === room.you.playerId);
  const out = me?.handStatus === "folded" || me?.handStatus === "all-in";

  // It lands once, when it's in: a stamp, louder when it was a slip.
  const heard = verdict && picked!.id;
  useEffect(() => {
    if (heard) audioManager.play(isSlip(useAcademyStore.getState().verdicts[heard]) ? "check" : "club-call", { gain: 0.5 });
  }, [heard]);

  const press = async (what: () => Promise<{ ok: true } | { ok: false; error: string }>) => {
    if (busy) return;
    setBusy(true);
    const res = await what();
    setBusy(false);
    if (!res.ok) toast.error(res.error);
  };
  const next = () => press(() => academy.next(room.id));
  const main = stage === "ready" ? { label: a.dock.deal, act: next }
    : stage === "over" ? { label: a.dock.next, act: next }
    : stage === "verdict" ? { label: a.dock.go, act: () => press(() => academy.go(room.id)) }
    : stage === "paused" ? { label: a.dock.resume, act: () => press(() => academy.pause(room.id, false)) }
    : null;

  // Enter goes on; W asks why; T takes it back. Not while typing, or with a
  // dialog open (as with the keys themselves: see PokerActions).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.defaultPrevented) return;
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea, select, button, a, [contenteditable]")) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')) return;
      const key = e.key.toLowerCase();
      if (key === "enter" && main) { e.preventDefault(); void main.act(); }
      else if (key === "w" && picked && verdict) openAnalysis(picked.id);
      else if (key === "t" && picked && verdict) void press(() => academy.retry(room.id, picked.id));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (stage === "turn") return null;
  const said = verdict && picked ? explain(verdict.study, verdict, picked.spot, nameIn(room), a, t).headline : null;
  const lost = shown.reduce((sum, d) => sum + (verdicts[d.id] ? verdicts[d.id]!.loss / verdicts[d.id]!.study.bigBlind : 0), 0);
  const quiet = stage === "playing" ? (active ? a.dock.waitingFor(active.displayName) : a.dock.dealing) : null;
  const plain = stage === "ready" ? (coach === "loading" ? a.dock.warming : coach === "failed" ? a.dock.failed : a.dock.first)
    : stage === "paused" ? a.dock.paused
    : picked && verdict === undefined && stage !== "playing" ? a.dock.judging
    : picked && verdict === null ? a.dock.unknown
    : stage === "over" && !picked ? a.dock.noDecisions
    : quiet;
  return (
    <div className="coach-card" data-testid="coach-card" data-stage={stage} data-grade={verdict?.grade}>
      <div className="coach-says" role="status" aria-live="polite">
        {verdict && stage !== "paused" && <Stamp key={picked!.id} grade={verdict.grade} a={a} data-testid="coach-grade" data-landing={stage === "verdict" || undefined} />}
        <p>{stage === "paused" ? plain : said ?? plain}{!said && (coach === "loading" || stage === "judging") && <i className="coach-dots" aria-hidden />}
          {(stage === "verdict" || stage === "over") && picked && verdict && (put(verdict, picked) ? <small data-right=""> {a.dock.fixed}</small> : stage === "over" && picked.again && <small> {a.dock.notCounted}</small>)}
        </p>
      </div>
      <div className="coach-keys">
        {stage === "over" && shown.length > 0 && (
          <div className="coach-hand" role="group" aria-label={a.dock.lost(blinds(lost))} title={a.dock.lost(blinds(lost))}>
            {shown.map((d) => (
              <button key={d.id} type="button" aria-pressed={d === picked} aria-label={`${a.streets[d.spot.board.length ? d.spot.board.length - 2 : 0]}: ${verdicts[d.id] ? a.grades[verdicts[d.id]!.grade] : a.dock.judging}`} onClick={() => useAcademyStore.setState({ looking: d.id })}>
                <Mark grade={verdicts[d.id]?.grade ?? null} />
              </button>
            ))}
          </div>
        )}
        {quiet && said && <span className="coach-quiet">{quiet}</span>}
        {coach === "failed" && <button type="button" className="coach-key" onClick={() => academy.wake(room.id)}>{a.dock.again}</button>}
        {verdict && picked && stage !== "paused" && (
          <>
            <button type="button" className="coach-key" data-testid="coach-why" onClick={() => openAnalysis(picked.id)}>{stage === "over" ? a.dock.review : a.dock.why}</button>
            {stage !== "playing" && <button type="button" className="coach-key" data-testid="coach-retry" disabled={busy} onClick={() => void press(() => academy.retry(room.id, picked.id))}><RotateCcw aria-hidden />{a.dock.retry}</button>}
          </>
        )}
        {stage === "playing" && !out && <button type="button" className="coach-key" data-testid="coach-pause" onClick={() => attempt(academy.pause(room.id, true))}><Pause aria-hidden />{a.dock.pause}</button>}
        {(stage === "playing" || stage === "verdict") && out && <button type="button" className="coach-key" data-main={stage === "playing" || undefined} data-testid="coach-skip" disabled={busy} onClick={() => void next()}>{a.dock.skip}{stage === "playing" && <ArrowRight aria-hidden />}</button>}
        {main && <button type="button" className="coach-key" data-main="" data-testid="coach-main" disabled={busy} onClick={() => void main.act()}>{main.label}{stage === "paused" ? <Play aria-hidden /> : <ArrowRight aria-hidden />}</button>}
      </div>
    </div>
  );
}

/** (How the chips went, for a line under the grades.) */
export const outcomeOf = (room: ClientRoomView): string | null => {
  const me = room.players.find((p) => p.id === room.you.playerId), won = room.hand.result?.winners.reduce((sum, w) => sum + (w.playerId === me?.id ? w.amount : 0), 0);
  return me && won !== undefined ? signed((won - me.totalCommittedThisHand) / room.settings.bigBlind) : null;
};
