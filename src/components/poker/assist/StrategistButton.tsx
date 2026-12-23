"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";
import { toast } from "sonner";
import { othersHere } from "@/lib/assist";
import { STAGES, BOSS } from "@/lib/backRoom";
import { hasFeature } from "@/lib/entitlements";
import { useT } from "@/lib/i18n/LanguageProvider";
import type { ClientRoomView } from "@/lib/types";
import { useRoomStore } from "@/hooks/useRoomStore";
import "./strategist.css";

const StrategistAsk = dynamic(() => import("./Strategist").then((m) => m.StrategistAsk), { ssr: false });

/** The feather fan every strategist in every old story carries. */
export function Fan() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 16C5.8 14.6 3.4 10 4.2 4.9 7 5.2 9 6.6 10 8.6 10.200 5.800 10.900 3.700 12 2c1.100 1.700 1.800 3.800 2 6.600 1-2 3-3.400 5.800-3.700C20.600 10 18.200 14.600 12 16Z" />
      <path d="M12 6.500V22M8 9.500l4 6.500M16 9.500 12 16M10.300 18.700h3.400" />
    </svg>
  );
}

/** In the header, G-Money's alone: brings the strategist in and sends it
 * away again. The server has the last word on both. */
export function StrategistButton({ room }: { room: ClientRoomView }) {
  const t = useT();
  const setAssist = useRoomStore((s) => s.setAssist);
  const [busy, setBusy] = useState(false);
  /** What to say first: that people will see it, or that the seal's lost. */
  const [ask, setAsk] = useState<"people" | "seal" | null>(null);
  const me = room.players.find((p) => p.id === room.you.playerId);
  const has = hasFeature("assistant", room.you.unlocks);
  const on = me !== undefined && room.assist?.by === me.id;
  const others = me !== undefined && othersHere(room.players, me.id).length > 0;

  // On its own business, and gone with someone else here: they sat down.
  const alone = on && !room.assist?.open;
  const wasAlone = useRef(alone);
  const { steppedOut } = t.assist;
  useEffect(() => {
    if (wasAlone.current && !on && others) toast(steppedOut);
    wasAlone.current = alone;
  }, [on, alone, others, steppedOut]);

  if (!me || (!has && me.vip !== "gmoney")) return null;
  const label = on ? t.assist.close : t.assist.open;
  const set = async (to: boolean) => {
    setAsk(null);
    setBusy(true);
    const res = await setAssist(to, to && others);
    setBusy(false);
    if (!res.ok) toast.error(res.error);
  };
  const press = () => {
    if (!has) return void toast.error(t.assist.needsPasscode);
    const { run } = room;
    const first = on ? null : others ? "people" : run && STAGES[run.stage] === BOSS && !run.helped ? "seal" : null;
    if (first) return setAsk((v) => (v ? null : first));
    void set(!on);
  };
  const stage = ask ? document.querySelector(".table-stage") : null;
  return (
    <>
      <button type="button" className="strategist-button" data-testid="strategist-button" aria-pressed={on} data-locked={!has || undefined} disabled={busy} aria-label={label} title={label} onClick={press}>
        <Fan />
      </button>
      {stage && createPortal(
        <StrategistAsk
          {...(ask === "seal" ? { line: t.assist.noSeal, no: t.assist.alone, yes: t.assist.useAnyway } : { line: t.assist.peopleHere, no: t.assist.notNow, yes: t.assist.bringIn })}
          onYes={() => void set(true)}
          onClose={() => setAsk(null)}
        />,
        stage
      )}
    </>
  );
}
