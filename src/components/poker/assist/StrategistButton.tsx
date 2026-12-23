"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";
import { toast } from "sonner";
import { STAGES, BOSS } from "@/lib/backRoom";
import { hasFeature } from "@/lib/entitlements";
import { useT } from "@/lib/i18n/LanguageProvider";
import type { ClientRoomView } from "@/lib/types";
import { useRoomStore } from "@/hooks/useRoomStore";
import "./strategist.css";

const SealWarning = dynamic(() => import("./Strategist").then((m) => m.SealWarning), { ssr: false });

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
  const [warn, setWarn] = useState(false);
  const me = room.players.find((p) => p.id === room.you.playerId);
  const has = hasFeature("assistant", room.you.unlocks);
  if (!me || (!has && me.vip !== "gmoney")) return null;
  const on = room.assist?.by === me.id;
  const label = on ? t.assist.close : t.assist.open;
  const set = async (to: boolean) => {
    setWarn(false);
    setBusy(true);
    const res = await setAssist(to);
    setBusy(false);
    if (!res.ok) toast.error(res.error);
    else if (res.how === "asked") toast(t.assist.asked(room.players.filter((p) => !p.bot && p.id !== me.id).map((p) => p.displayName).join(t.assist.and)));
  };
  const press = () => {
    if (!has) return void toast.error(t.assist.needsPasscode);
    const { run } = room;
    if (!on && run && STAGES[run.stage] === BOSS && !run.helped) return setWarn((v) => !v);
    void set(!on);
  };
  const stage = warn ? document.querySelector(".table-stage") : null;
  return (
    <>
      <button type="button" className="strategist-button" data-testid="strategist-button" aria-pressed={on} data-locked={!has || undefined} disabled={busy} aria-label={label} title={label} onClick={press}>
        <Fan />
      </button>
      {stage && createPortal(<SealWarning onUse={() => void set(true)} onClose={() => setWarn(false)} />, stage)}
    </>
  );
}
