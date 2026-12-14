"use client";

import { useState, type CSSProperties } from "react";
import type { ClientRoomView } from "@/lib/types";
import { tableCues, type TableCue } from "@/lib/tableMotion";
import { ringPositionForSeat } from "@/lib/seatLayout";
import { formatChips } from "@/lib/format";
import { PokerChip } from "./PokerChip";

interface Cue {
  key: string;
  event: TableCue;
}

function Impact({ large = false }: { large?: boolean }) {
  return (
    <svg className="impact" viewBox="0 0 100 60" fill="currentColor">
      <path d="M22 24 5 17 9 12ZM78 24 91 12 95 17ZM20 32 6 37 5 33ZM80 32 95 33 94 37Z" />
      {large && <path d="M33 15 20 3 29 5ZM67 15 71 5 80 3ZM13 41Q14 49 21 49Q14 50 13 59Q12 50 5 49Q12 49 13 41M87 41Q88 49 95 49Q88 50 87 59Q86 50 79 49Q86 49 87 41" />}
    </svg>
  );
}

/** Actions that put chips in under pressure get an exclamation mark. */
const SHOUTED = new Set(["Raise", "Bet", "All in"]);

function tier(rank: number) {
  return rank >= 6 ? "crown" : rank >= 3 ? "star" : "snap";
}

function Effect({ event }: { event: TableCue }) {
  if (event.kind === "action") {
    return (
      <>
        {/* Folded cards flick toward the middle; the faded copies trailing
            them are the motion trail. */}
        {event.label === "Fold" && <div className="muck"><i /><i /><i /><i /><i /><i /></div>}
        {event.label === "All in" && <div className="allin-slashes"><i /><i /><i /></div>}
        <div className="callout" data-action={event.label}>
          {event.label === "All in" && <Impact large />}
          <strong>{event.label}{SHOUTED.has(event.label) && "!"}</strong>
        </div>
      </>
    );
  }
  if (event.kind === "showdown") {
    return (
      <div className="hand-stamp" data-tier={tier(event.rank)}>
        <Impact large={event.rank >= 3} />
        {event.rank >= 6 && <svg viewBox="0 0 48 26" fill="currentColor"><path d="M7 23 1 4 16 12 24 0 32 12 47 4 41 23Z"/></svg>}
        <strong>{event.run > 0 && <small>R{event.run} </small>}{event.title}</strong>
      </div>
    );
  }

  const win = event.kind === "win";
  const count = win ? 4 : event.heavy ? 5 : event.amount >= 100 ? 3 : 2;
  return (
    <>
      <div className="chip-volley" data-heavy={!win && event.heavy}>
        {Array.from({ length: count }, (_, i) => (
          <div className="chip-path" key={i} style={{
            "--index": i,
            "--fan": ((i % 2 ? -1 : 1) * i * (win ? 4 : 3)) + "px",
          } as CSSProperties}>
            <PokerChip size={22} denomination={i === 0 ? event.amount : [25, 100, 1000][i % 3]} />
          </div>
        ))}
      </div>
      {win ? (
        <div className="payout" data-testid="win-float" data-tier={tier(event.rank)}>
          <Impact large={event.rank >= 3} />
          {/* Chips collected from the pot — not profit, which is what the
              result card's +/− shows. */}
          <strong><small>Takes</small> {formatChips(event.amount)}</strong>
        </div>
      ) : <div className="pot-hit"><Impact large={event.heavy} /></div>}
    </>
  );
}

/** An isolated layer. React only adds/removes cues, CSS handles every frame.
 * Remounting this layer on resync quietly seeds the diff from the new view. */
export function TableMotion({ room }: { room: ClientRoomView }) {
  const [previous, setPrevious] = useState(room);
  const [queue, setQueue] = useState<Cue[]>([]);
  if (previous !== room) {
    setPrevious(room);
    const events = tableCues(previous, room);
    const fresh = events.map((event, i) => ({ event, key: room.stateVersion + "-" + i }));
    let retained = previous.hand.handNumber === room.hand.handNumber
      ? queue.filter(({ event }) => event.kind === "showdown" ||
          room.players.some(p => p.id === event.player && p.seat !== null))
      : [];
    if (events.length) {
      retained = retained.filter(({ event }) => event.kind !== "action" ||
        (!room.hand.result && !events.some(e => e.kind === "action" && e.player === event.player)));
    }
    if (fresh.length || retained.length !== queue.length) setQueue([...retained, ...fresh]);
  }

  const mySeat = room.players.find(p => p.id === room.you.playerId)?.seat ?? null;
  return queue.map(({ key, event }) => {
    const id = "player" in event ? event.player : null;
    const seat = room.players.find(p => p.id === id)?.seat;
    if (id && seat == null) return null;
    const self = id !== null && id === room.you.playerId;
    const pos = self || seat == null ? { xPct: 50, yPct: 91 } : ringPositionForSeat(seat, mySeat);
    return (
      <div key={key} className="table-cue" aria-hidden="true" data-cue={event.kind} data-self={self}
        style={{ "--seat-x": pos.xPct + "cqw", "--seat-y": pos.yPct + "cqh" } as CSSProperties}
        onAnimationEnd={e => {
          if (e.target === e.currentTarget) setQueue(q => q.filter(item => item.key !== key));
        }}>
        <Effect event={event} />
      </div>
    );
  });
}
