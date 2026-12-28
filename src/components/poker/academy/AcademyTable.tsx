"use client";

import { useEffect, useState } from "react";
import { GraduationCap, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { academy, useAcademyStore, useCoach } from "@/hooks/useAcademy";
import { ACADEMY_STACKS, FEEDBACK, PRACTICES, type AcademySetup } from "@/lib/academy";
import { useAcademyText } from "@/lib/i18n/academy";
import type { ClientRoomView } from "@/lib/types";
import { CoachSheet } from "./CoachPanel";
import { SessionReport } from "./SessionReport";
import "../assist/strategist.css";
import "./academy.css";

/** A table at the Academy, on top of an ordinary one: the coach at work, a
 * tag that says what's being practised (and changes it), and how it's gone.
 * `leaving`: they're on their way out, and the summary's the last word. */
export default function AcademyTable({ room, leaving, onStay, onLeave }: { room: ClientRoomView; leaving: boolean; onStay: () => void; onLeave: () => void }) {
  useCoach(room);
  const a = useAcademyText(), { setup, hands } = room.academy!, coach = useAcademyStore((s) => s.coach);
  const [menu, setMenu] = useState(false), [asked, setAsked] = useState(false), report = asked || leaving;
  const closeReport = () => { setAsked(false); onStay(); };

  // The first hand's dealt as soon as there's a coach to talk about it.
  const fresh = hands === 0 && coach === "ready";
  useEffect(() => {
    if (fresh) void academy.next(room.id);
  }, [fresh, room.id]);

  const change = (patch: Partial<AcademySetup>) => void academy.change(room.id, patch).then((res) => { if (!res.ok) toast.error(res.error); });
  const deal = (what: Parameters<typeof academy.next>[1]) => { closeReport(); setMenu(false); void academy.next(room.id, what).then((res) => { if (!res.ok) toast.error(res.error); }); };
  return (
    <>
      <button type="button" data-keep-clear className="practice-tag academy-tag-button" data-testid="academy-menu" aria-haspopup="dialog" aria-label={`${a.name}: ${a.menu.open}`} onClick={() => setMenu(true)}>
        <GraduationCap aria-hidden /><span>{setup.trap ? a.leaks[setup.trap].name : a.practices[setup.practice].name}</span><SlidersHorizontal aria-hidden />
      </button>
      <CoachSheet room={room} />

      <Dialog open={menu} onOpenChange={setMenu}>
        <DialogContent className="academy-dialog">
          <DialogTitle>{a.menu.open}</DialogTitle>
          <DialogDescription>{a.menu.fromNext}</DialogDescription>
          <fieldset>
            <legend>{a.menu.dealing}</legend>
            <div className="academy-choices">
              {PRACTICES.filter((p) => p !== "multiway" || setup.opponents.length > 1).map((p) => <button key={p} type="button" aria-pressed={setup.practice === p && !setup.trap} onClick={() => change({ practice: p, trap: null })}><b>{a.practices[p].name}</b></button>)}
              {setup.trap && <button type="button" aria-pressed="true"><b>{a.leaks[setup.trap].name}</b></button>}
            </div>
            <p className="academy-small">{setup.trap ? a.leaks[setup.trap].tip : a.practices[setup.practice].line}</p>
          </fieldset>
          <fieldset>
            <legend>{a.menu.stops}</legend>
            <div className="academy-choices">{FEEDBACK.map((f) => <button key={f} type="button" data-testid={`academy-feedback-${f}`} aria-pressed={setup.feedback === f} onClick={() => change({ feedback: f })}><b>{a.feedback[f].name}</b></button>)}</div>
            <p className="academy-small">{a.feedback[setup.feedback].line}</p>
          </fieldset>
          <fieldset>
            <legend>{a.menu.stack}</legend>
            <div className="academy-choices">{[...ACADEMY_STACKS, null].map((s) => <button key={String(s)} type="button" aria-pressed={setup.stack === s} onClick={() => change({ stack: s })}><b>{s === null ? a.menu.anyStack : a.bb(String(s))}</b></button>)}</div>
          </fieldset>
          {setup.practice === "hands" && <label className="academy-switch"><Switch checked={setup.lively} onCheckedChange={(on) => change({ lively: on })} />{a.menu.lively}</label>}
          <button type="button" className="coach-key" data-main="" data-testid="academy-session" onClick={() => { setMenu(false); setAsked(true); }}>{a.menu.session}</button>
        </DialogContent>
      </Dialog>

      <Dialog open={report} onOpenChange={(open) => !open && closeReport()}>
        <DialogContent className="academy-dialog academy-report-dialog" data-testid="academy-summary">
          <DialogTitle>{leaving ? a.summary.ending : a.summary.title}</DialogTitle>
          <DialogDescription>{a.record.hands(String(hands))}</DialogDescription>
          <div className="academy-report-body">
            {report && <SessionReport roomId={room.id} onReplay={(kept) => deal({ kept })} onPractise={(trap) => deal({ practice: "mixed", trap })} />}
          </div>
          <div className="academy-report-foot">
            <button type="button" className="coach-key" onClick={closeReport}>{a.summary.keepGoing}</button>
            {leaving && <button type="button" className="coach-key" data-main="" data-testid="academy-leave" onClick={onLeave}>{a.summary.leave}</button>}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
