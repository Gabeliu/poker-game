"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { Eye } from "lucide-react";
import {
  CALL_REP, STREAK_BONUS, STREAK_LENGTH, dareById, holeCardDareMet, nextStreetName, repTitle, type CallKind,
} from "@/lib/club";
import { characterById } from "@/lib/characters";
import type { ClientRoomView } from "@/lib/types";
import { audioManager } from "@/audio/AudioManager";
import { useRoomStore } from "@/hooks/useRoomStore";
import { cn } from "@/lib/utils";
import { PlayerAvatar } from "../PlayerAvatar";
import { SafeImg } from "../SafeImg";

const STREET_LABEL = { flop: "Flop", turn: "Turn", river: "River" } as const;

/** Whether the viewer is playing the hand that's running (and so can't call it). */
export function isPlayingHand(room: ClientRoomView): boolean {
  const me = room.players.find((p) => p.id === room.you.playerId);
  return me?.handStatus === "active" || me?.handStatus === "all-in";
}

/**
 * "Call it!": Jinx's book, for everyone not playing the hand. Call the next
 * street red or black, and who takes the pot. Right calls earn Rep; three
 * in a row, a bonus. Calls lock in, and are public.
 */
export function RailCalls({ room }: { room: ClientRoomView }) {
  const makeCall = useRoomStore((s) => s.makeCall);
  const [sending, setSending] = useState(false);
  const me = room.you.playerId;
  const { hand } = room;
  const club = room.club;
  const calls = (club?.calls ?? []).filter((c) => c.handNumber === hand.handNumber);

  const boardCount = hand.communityCards.length;
  const street = nextStreetName(boardCount);
  const colorOpen = Boolean(street) && hand.runout?.activeRun !== 2;
  const colorCalls = calls.filter((c) => c.kind === "color" && c.boardCount === boardCount);
  const myColor = colorCalls.find((c) => c.playerId === me)?.pick;

  const contenders = room.players.filter((p) => p.handStatus === "active" || p.handStatus === "all-in");
  const winnerOpen = !hand.runout && !hand.runItDecision && contenders.length >= 2;
  const winnerCalls = calls.filter((c) => c.kind === "winner");
  const myWinner = winnerCalls.find((c) => c.playerId === me)?.pick;

  const rep = (me && club?.rep[me]) || 0;
  const streak = (me && club?.streak[me]) || 0;
  const lastAward = (club?.awards ?? []).filter((a) => a.playerId === me && room.serverNow - a.at < 4_000).at(-1);

  const call = async (kind: CallKind, pick: string) => {
    setSending(true);
    const res = await makeCall(kind, pick);
    setSending(false);
    if (res.ok) audioManager.play("club-call");
    else toast.error(res.error);
  };

  return (
    <section className="rail-calls" data-testid="rail-calls" aria-label="Call it: side bets for Rep, no chips">
      <div className="rail-host" title={`Right calls earn Rep, not chips. ${STREAK_LENGTH} in a row: +${STREAK_BONUS}★ more.`}>
        <SafeImg src="/characters/jinx/head.svg" alt="" />
        <span>Call it!</span>
      </div>

      <div className="rail-group" role="group" aria-label={street ? `${STREET_LABEL[street]}: red or black?` : "Board is out"}>
        <span className="rail-q" title={street === "flop" ? "Most of the flop's three cards" : undefined}>
          {street && colorOpen ? `${STREET_LABEL[street]}?` : "Board's out"}
        </span>
        {(["red", "black"] as const).map((color) => {
          const count = colorCalls.filter((c) => c.pick === color).length;
          return (
            <button
              key={color}
              type="button"
              className={cn("rail-chip", `is-${color}`)}
              aria-pressed={myColor === color}
              disabled={!colorOpen || Boolean(myColor) || sending}
              onClick={() => void call("color", color)}
              data-testid={`call-${color}`}
            >
              {color === "red" ? "Red" : "Black"}
              {count > 0 && <small>{count}</small>}
            </button>
          );
        })}
        <span className="rail-prize">+{CALL_REP.color}★</span>
      </div>

      {contenders.length >= 2 && (
        <div className="rail-group" role="group" aria-label="Who takes the pot?">
          <span className="rail-q">Pot?</span>
          {contenders.map((p) => {
            const count = winnerCalls.filter((c) => c.pick === p.id).length;
            return (
              <button
                key={p.id}
                type="button"
                className="rail-pick"
                aria-pressed={myWinner === p.id}
                aria-label={`${p.displayName} takes the pot`}
                disabled={!winnerOpen || Boolean(myWinner) || sending}
                onClick={() => void call("winner", p.id)}
                data-testid="call-winner"
                data-player-id={p.id}
              >
                <PlayerAvatar name={p.displayName} size="xs" illustrated character={p.character} />
                <span>{p.displayName}</span>
                {count > 0 && <small>{count}</small>}
              </button>
            );
          })}
          <span className="rail-prize">+{CALL_REP.winner}★</span>
        </div>
      )}

      <div className="rail-score" data-testid="rail-score" aria-live="polite">
        {lastAward ? (
          <strong key={lastAward.id} className="rail-won">{lastAward.reason}! +{lastAward.amount}★</strong>
        ) : (
          <>★{rep}{streak >= 2 && <small> · {streak} in a row</small>}</>
        )}
      </div>
    </section>
  );
}

/** What the ticket must never cover, on the table or over it. */
const WALL_KEEP_CLEAR = [
  ".player-seat .seat-panel", ".player-seat .opponent-cards", ".player-seat .seat-bet", ".empty-seat", ".self-seat",
  ".self-bet", ".community-board", ".pot-display", ".table-lobby", "[data-keep-clear]",
].join(", ");
const WALL_SPOTS = ["tl", "top", "bl", "br"] as const;
const WALL_FITS = ["full", "compact", "mini"] as const;
/** Breathing room kept between the ticket and anything it mustn't cover. */
const WALL_GAP = 6;

/** Puts the ticket in the first spot on the wall, at the largest size,
 * where it covers nothing: tried again whenever the room or the window
 * changes. With nowhere left, it isn't shown. Works on the element
 * directly, so a resize never re-renders the room. */
function useWallSpot(ref: React.RefObject<HTMLElement | null>, version: number) {
  useLayoutEffect(() => {
    const el = ref.current;
    // (Not offsetParent: that is null while the ticket is hidden.)
    const stage = el?.closest<HTMLElement>(".table-stage") ?? null;
    if (!el || !stage) return;
    const place = () => {
      const s = stage.getBoundingClientRect();
      const blockers = [...document.querySelectorAll(WALL_KEEP_CLEAR)]
        .filter((b) => !el.contains(b))
        .map((b) => b.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0);
      for (const fit of WALL_FITS) {
        for (const spot of WALL_SPOTS) {
          el.dataset.fit = fit;
          el.dataset.spot = spot;
          // Layout box, so the pin-in animation's transform doesn't count.
          const left = s.left + el.offsetLeft, top = s.top + el.offsetTop;
          const right = left + el.offsetWidth, bottom = top + el.offsetHeight;
          const inside = left >= s.left && top >= s.top && right <= s.right && bottom <= s.bottom;
          const clear = blockers.every((r) =>
            r.right + WALL_GAP <= left || r.left - WALL_GAP >= right || r.bottom + WALL_GAP <= top || r.top - WALL_GAP >= bottom);
          if (inside && clear) return;
        }
      }
      el.dataset.fit = "hidden";
    };
    place();
    // Again once the deal and the seats' own entrances have settled.
    const later = [setTimeout(place, 450), setTimeout(place, 1400)];
    const resize = new ResizeObserver(() => place());
    resize.observe(stage);
    return () => {
      later.forEach(clearTimeout);
      resize.disconnect();
    };
  }, [ref, version]);
}

/**
 * The hand's dare, set by one of the Regulars, pinned to the wall by the
 * table. Win a pot the way it says for Rep. Decorative: it never covers the
 * game and nothing can be pressed on it.
 */
export function DareTicket({ room }: { room: ClientRoomView }) {
  const ref = useRef<HTMLElement>(null);
  const dare = room.club?.dare;
  const live = Boolean(dare && room.hand.handNumber > 0 && dare.handNumber === room.hand.handNumber);
  useWallSpot(ref, live ? room.stateVersion : -1);
  if (!dare || !live) return null;
  const def = dareById(dare.id);
  const patron = characterById(def?.patron);
  if (!def || !patron) return null;
  const doneBy = dare.doneBy.map((id) => room.players.find((p) => p.id === id)?.displayName).filter(Boolean);
  return (
    <aside
      key={dare.handNumber}
      ref={ref}
      className={cn("dare-ticket", doneBy.length > 0 && "is-done")}
      data-testid="dare-ticket"
      data-dare={def.id}
      style={{ "--c": patron.color, "--d": patron.deep } as CSSProperties}
      aria-label={`${patron.name}'s dare: ${def.title}. ${def.rep} Rep.`}
    >
      <SafeImg className="dare-head" src={`/characters/${patron.id}/${doneBy.length ? "head-win" : "head"}.svg`} alt="" />
      <div className="dare-text">
        <span className="dare-kicker">{patron.name}&rsquo;s dare <b>+{def.rep}★</b></span>
        <strong>{def.title}</strong>
        <span className="dare-line">{doneBy.length ? `Done by ${doneBy.join(", ")}!` : `“${def.line}”`}</span>
      </div>
      <b className="dare-mini">+{def.rep}★</b>
    </aside>
  );
}

/** This player turned their cards over after a pot nobody contested (not a
 * showdown, where everyone's are up anyway). */
export function shownToTable(room: ClientRoomView, playerId: string): boolean {
  const { hand } = room;
  return hand.phase === "hand-complete" && !!hand.result && Object.keys(hand.result.revealedHands).length === 0 &&
    !!room.players.find((p) => p.id === playerId)?.holeCardsRevealed;
}

/** After winning a pot nobody contested: turn your cards over for the
 * table, as online rooms allow. Says so when it would do the dare. Once
 * they're over, it says that instead: on your own screen your cards look
 * the same face up as face down, so without it nothing seemed to happen. */
export function ShowCardsButton({ room }: { room: ClientRoomView }) {
  const showCards = useRoomStore((s) => s.showCards);
  const [sent, setSent] = useState<number | null>(null);
  const me = room.players.find((p) => p.id === room.you.playerId);
  const { hand } = room;
  const result = hand.result;
  const uncontestedWin =
    hand.phase === "hand-complete" && result && Object.keys(result.revealedHands).length === 0 && !hand.secondBoard &&
    result.winners.some((w) => w.playerId === me?.id);
  if (!me || !uncontestedWin || room.you.holeCards.length !== 2) return null;
  if (me.holeCardsRevealed || sent === hand.handNumber) {
    return (
      <p className="cards-shown-note" data-testid="cards-shown-note" role="status" data-done={me.holeCardsRevealed || undefined}>
        <Eye aria-hidden />
        {me.holeCardsRevealed ? "Face up: the table can see your cards" : "Turning them over…"}
      </p>
    );
  }
  const dare = room.club?.dare?.handNumber === hand.handNumber ? dareById(room.club.dare.id) : undefined;
  const forDare = dare?.needsCards && holeCardDareMet(dare.id, room.you.holeCards) && !room.club!.dare!.doneBy.includes(me.id);
  return (
    <button
      type="button"
      className={cn("show-cards-button", forDare && "is-dare")}
      data-testid="show-cards"
      onClick={async () => {
        setSent(hand.handNumber);
        const res = await showCards();
        if (!res.ok) {
          setSent(null);
          toast.error(res.error);
        } else audioManager.play("card-flip");
      }}
    >
      {forDare ? `Show them · dare +${dare!.rep}★` : "Show your cards"}
    </button>
  );
}

/** After a hand that ended early: see what would have come. Once a hand,
 * for the whole table. */
export function RabbitHuntButton({ room }: { room: ClientRoomView }) {
  const rabbitHunt = useRoomStore((s) => s.rabbitHunt);
  const [sent, setSent] = useState<number | null>(null);
  const { hand } = room;
  const huntable =
    hand.phase === "hand-complete" && hand.result && !hand.secondBoard && hand.communityCards.length < 5 &&
    room.club?.rabbit?.handNumber !== hand.handNumber;
  if (!huntable || !room.you.playerId || sent === hand.handNumber) return null;
  return (
    <button
      type="button"
      className="rabbit-button"
      data-testid="rabbit-hunt"
      title="See the cards that would have come. Just for fun: the hand is over."
      onClick={async () => {
        setSent(hand.handNumber);
        const res = await rabbitHunt();
        if (!res.ok) {
          setSent(null);
          toast.error(res.error);
        }
      }}
    >
      <RabbitIcon /> Rabbit hunt
    </button>
  );
}

function RabbitIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden width="16" height="16">
      <path d="M8 11C6 7 6 2 8 2s3 5 2 9m4 0c-1-4 0-9 2-9s2 5 0 9" fill="#fff5de" stroke="#0c1113" strokeWidth="1.6" />
      <ellipse cx="12" cy="16" rx="7" ry="6" fill="#fff5de" stroke="#0c1113" strokeWidth="1.6" />
      <circle cx="9.5" cy="15" r="1" fill="#0c1113" />
      <circle cx="14.5" cy="15" r="1" fill="#0c1113" />
      <path d="M11 18h2" stroke="#ff7fb8" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** Tonight's Rep, best first, with how the club works. */
export function ClubBoard({ room }: { room: ClientRoomView }) {
  const rep = room.club?.rep ?? {};
  const ranked = room.players
    .map((p) => ({ p, rep: rep[p.id] ?? 0 }))
    .sort((a, b) => b.rep - a.rep || a.p.displayName.localeCompare(b.p.displayName));
  return (
    <div className="club-board flex flex-col gap-2" data-testid="club-board">
      <h3 className="px-1 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">Tonight&rsquo;s Rep</h3>
      <ol className="flex flex-col gap-1">
        {ranked.map(({ p, rep: r }, i) => (
          <li key={p.id} className={cn("club-board-row", p.id === room.you.playerId && "is-me")}>
            <span className="club-board-rank">{r > 0 ? i + 1 : "–"}</span>
            <span className={cn("min-w-0 flex-1 truncate", p.vip && "vip-name")}>{p.displayName}</span>
            <span className="club-board-title">{repTitle(r)}</span>
            <span className="club-board-rep">★{r}</span>
          </li>
        ))}
      </ol>
      <p className="club-board-help">
        Rep is for bragging, never chips. Earn it by doing the Regular&rsquo;s dare on the wall, or by calling cards and
        pots from the rail once you&rsquo;ve folded. Tap someone&rsquo;s picture to throw them a rose, or a tomato.
      </p>
    </div>
  );
}
