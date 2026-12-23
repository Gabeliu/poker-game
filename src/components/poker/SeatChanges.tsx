"use client";

import { useEffect, useState } from "react";
import { ArrowLeftRight, DoorOpen, MessageCircleQuestion, X } from "lucide-react";
import { toast } from "sonner";
import type { ArcPosition } from "@/lib/seatLayout";
import type { ClientRoomView, PublicPlayer, SeatNumber } from "@/lib/types";
import { useRoomStore } from "@/hooks/useRoomStore";
import { useT } from "@/lib/i18n/LanguageProvider";
import type { Dict } from "@/lib/i18n";
import { PlayerAvatar } from "./PlayerAvatar";
import "./seat-changes.css";

/** What's about to happen to someone's seat, if anything. */
export type SeatFate = "leaving" | "moving" | "asked";
export function seatFate(p: PublicPlayer): SeatFate | null {
  if (p.leaving || p.bot?.leaving) return "leaving";
  if (p.movingTo !== undefined) return "moving";
  return p.seatAsk !== undefined ? "asked" : null;
}

/** The same, in a sentence. */
export function fateLine(fate: SeatFate, t: Dict): string {
  return fate === "leaving" ? t.bots.leaving : fate === "moving" ? t.seats.movingLine : t.seats.askedLine;
}

/** A tag on a player's plate: leaving, moving, or being asked to. */
export function SeatFateTag({ player }: { player: PublicPlayer }) {
  const t = useT();
  const fate = seatFate(player);
  if (!fate) return null;
  const Icon = fate === "leaving" ? DoorOpen : fate === "moving" ? ArrowLeftRight : MessageCircleQuestion;
  return (
    <span className="seat-fate" data-fate={fate} data-testid="seat-fate" title={fateLine(fate, t)}>
      <Icon aria-hidden /><b>{t.seats.tags[fate]}</b>
    </span>
  );
}

/** While the host is choosing a seat for someone: who, and a way out. */
export function PlacingBar({ player, isSelf, onStop }: { player: PublicPlayer; isSelf: boolean; onStop: () => void }) {
  const t = useT();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onStop();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onStop]);
  return (
    <div className="placing-bar" role="status" data-testid="placing-bar">
      <PlayerAvatar name={player.displayName} size="xs" character={player.character} />
      <p>
        <strong>{t.seats.placing(player.displayName)}</strong>
        {!player.bot && !isSelf && <small>{t.seats.placingPerson}</small>}
      </p>
      <button type="button" onClick={onStop} aria-label={t.common.cancel} data-testid="placing-cancel"><X aria-hidden /></button>
    </div>
  );
}

/** Shown to the player the host wants to move, and to one who's agreed to
 * and is waiting for the hand to end. Nothing happens unless they say yes. */
export function SeatAskCard({ room, me }: { room: ClientRoomView; me: PublicPlayer }) {
  const t = useT();
  const answerSeat = useRoomStore((s) => s.answerSeat);
  const [busy, setBusy] = useState(false);
  const asking = me.seatAsk !== undefined;
  if (!asking && me.movingTo === undefined) return null;
  const host = room.players.find((p) => p.id === room.hostPlayerId)?.displayName ?? t.common.host;
  const inHand = room.status === "in-hand" && (me.handStatus === "active" || me.handStatus === "all-in" || me.handStatus === "folded");
  const answer = async (accept: boolean) => {
    setBusy(true);
    const res = await answerSeat(accept);
    setBusy(false);
    if (!res.ok) toast.error(res.error);
  };
  if (!asking) {
    return (
      <div className="seat-ask seat-ask-agreed" data-testid="seat-ask-agreed" role="status">
        <ArrowLeftRight aria-hidden />
        <p>{t.seats.youMove}</p>
        <button type="button" disabled={busy} onClick={() => void answer(false)} data-testid="seat-ask-stay">{t.seats.stay}</button>
      </div>
    );
  }
  return (
    <div className="seat-ask" data-testid="seat-ask" role="group" aria-label={t.seats.askTitle}>
      <p className="seat-ask-title"><ArrowLeftRight aria-hidden />{t.seats.askTitle}</p>
      <p>{t.seats.ask(host)}{inHand && <> {t.seats.askAfterHand}</>}</p>
      <div>
        <button type="button" disabled={busy} onClick={() => void answer(false)} data-testid="seat-ask-no">{t.seats.stay}</button>
        <button type="button" disabled={busy} onClick={() => void answer(true)} data-testid="seat-ask-yes" data-yes="">{t.seats.accept}</button>
      </div>
    </div>
  );
}

/** To the player the host is removing, while the hand they're in plays out. */
export function LeavingNotice() {
  const t = useT();
  return (
    <div className="seat-ask seat-ask-agreed seat-ask-leaving" role="status" data-testid="leaving-notice">
      <DoorOpen aria-hidden />
      <p>{t.seats.youLeave}</p>
    </div>
  );
}

type Gone = { key: number; seat: SeatNumber; name: string; at: ArcPosition };
let goneCount = 0;
const GONE_MS = 2600;

/** Someone's seat empties: their name goes out with the door, where they
 * sat. Only what this screen saw happen, never on arriving at a table. */
export function SeatsEmptied({ players, ring }: { players: PublicPlayer[]; ring: { seat: SeatNumber; position: ArcPosition }[] }) {
  const t = useT();
  const [seen, setSeen] = useState(players);
  const [gone, setGone] = useState<Gone[]>([]);
  if (seen !== players) {
    setSeen(players);
    const left = seen.filter((p) => p.seat !== null && !players.some((q) => q.id === p.id));
    if (left.length) {
      setGone((was) => [...was, ...left.flatMap((p) => {
        const at = ring.find((r) => r.seat === p.seat)?.position;
        return at ? [{ key: ++goneCount, seat: p.seat!, name: p.displayName, at }] : [];
      })]);
    }
  }
  const latest = gone.at(-1)?.key;
  useEffect(() => {
    if (latest === undefined) return;
    const timer = setTimeout(() => setGone((was) => was.filter((g) => g.key > latest)), GONE_MS);
    return () => clearTimeout(timer);
  }, [latest]);
  return gone.map((g) => (
    <div key={g.key} className="seat-gone" data-testid="seat-gone" role="status" style={{ left: `${g.at.xPct}%`, top: `${g.at.yPct}%` }}>
      <DoorOpen aria-hidden />
      <span>{t.seats.gone(g.name)}</span>
    </div>
  ));
}
