"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { THROW_FLIGHT_MS, VIP_THROWS, chatBubbleLife, vipThrower, type ThrowItem } from "@/lib/club";
import type { ChatMessage, ClientRoomView } from "@/lib/types";
import type { VipKind } from "@/lib/vip";
import { useLang, useT } from "@/lib/i18n/LanguageProvider";
import { translateTalk } from "@/lib/i18n/messages";
import { banterText } from "@/lib/banter";
import { characterById, type PremiumId } from "@/lib/characters";
import { useBanterStore } from "@/hooks/useBanterStore";
import { useTellStore } from "@/hooks/useBackRoom";
import type { Tell } from "@/lib/backRoom";
import { COVER_COST, TAIL, coveredAt, placeBubble, worthMoving, type Blocker, type BubbleSize, type BubbleSpot } from "@/lib/bubblePlacement";
import { usePresentationPrefs } from "@/lib/presentationPrefs";
import { useThrowStore } from "@/hooks/useThrowStore";
import { audioManager } from "@/audio/AudioManager";
import { cn } from "@/lib/utils";
import type { SoundEventName } from "@/audio/types";
import { BillArt, BlossomArt, CoinArt, ThrowItemArt } from "./ClubArt";
import { FAIRY_MS, FairyEntrance } from "./Fairy";
import { PREMIUM_ENTRANCES } from "./premiumEntrances";
import { seeded } from "./seeded";

/**
 * What plays across the table rather than inside one seat: things flying
 * from one player's picture to another's and bursting where they land, chat
 * lines over whoever just spoke, and what G-Money and Cindy bring with them
 * (gold, and blossoms). Positions come from the
 * seats as they are on screen, at any size. Decorative only: it takes no
 * input (pointer-events: none) and never moves anything.
 */
export function TableOverlay({ room }: { room: ClientRoomView }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const [stage, setStage] = useState<HTMLElement | null>(null);
  useEffect(() => {
    // Found once the table is in the document.
    setStage(anchor.current?.closest<HTMLElement>(".table-stage") ?? null);
  }, []);
  return (
    <>
      <span ref={anchor} hidden />
      {stage && createPortal(
        <div className="table-overlay" aria-hidden="true">
          <Flights room={room} stage={stage} />
          <ChatPops room={room} stage={stage} />
          <BanterPops room={room} stage={stage} />
          {room.run && <TellPops room={room} stage={stage} />}
          <VipMoments room={room} stage={stage} />
        </div>,
        stage,
      )}
    </>
  );
}

// ---------------------------------------------------------------- measuring

interface Box { x: number; y: number; size: number; top: number; bottom: number }

/** A player's picture on this screen: a seat's, or the viewer's own. */
function avatarOf(stage: HTMLElement, playerId: string, me: string | null): HTMLElement | null {
  if (playerId === me) return stage.querySelector<HTMLElement>(".self-avatar");
  return stage.querySelector<HTMLElement>(`.player-seat[data-player-id="${CSS.escape(playerId)}"] .seat-avatar`);
}

/** Where an element sits inside the stage, in stage pixels. */
function boxIn(stage: HTMLElement, el: Element | null): Box | null {
  if (!el) return null;
  const s = stage.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  return { x: r.left - s.left + r.width / 2, y: r.top - s.top + r.height / 2, size: Math.max(r.width, r.height), top: r.top - s.top, bottom: r.bottom - s.top };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function reducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// ---------------------------------------------------------------- throws

/** How much of a show each throw gets where it hits. One on its own gets
 * everything; one of many in a row a third of the pieces; then, as they pile
 * up, the star alone, and then nothing but the mark it leaves on the picture,
 * so a slow phone keeps up with a whole table throwing. The flight itself is
 * never what's cut: without it, things just appear on people. */
type Show = "full" | "some" | "star" | "none";

interface FlightSpec { id: string; item: ThrowItem; from: Box; to: Box; vip?: VipKind; show: Show; mine: boolean; thrownAt: number }

/** With this many hits playing out, the next is a star alone... */
const CROWDED = 7;
/** ...and with this many, not even that. */
const MAX_HITS = 12;
/** Other people's throws in the air at once: more than anyone could tell
 * apart. Your own always fly. */
const MAX_IN_AIR = 30;

/** How much each thing turns on its way over. */
const SPIN: Record<ThrowItem, number> = { tomato: 540, rose: 280, ice: 720, fish: -420, drink: 360, cash: 0, petals: 200 };

function Flights({ room, stage }: { room: ClientRoomView; stage: HTMLElement }) {
  const { showThrows } = usePresentationPrefs();
  const [flights, setFlights] = useState<FlightSpec[]>([]);
  useEffect(() => useThrowStore.subscribe(({ latest }, before) => {
    if (latest === before.latest || !showThrows || reducedMotion()) return;
    const now = performance.now();
    const me = room.you.playerId;
    const deciding = me !== null && room.hand.activePlayerId === me;
    const add: FlightSpec[] = [];
    for (const t of latest) {
      // A run keeps landing on the pictures, but while it's your turn none of
      // it crosses your cards, the pot or the stacks, unless you threw it.
      const mine = t.from === me;
      if (deciding && t.n > 2 && !mine) continue;
      const to = boxIn(stage, avatarOf(stage, t.to, me));
      if (!to) continue;
      // Someone not at the table throws from the crowd: up from the bottom edge.
      const from = boxIn(stage, avatarOf(stage, t.from, me)) ??
        { x: stage.clientWidth / 2, y: stage.clientHeight + to.size / 2, size: to.size, top: stage.clientHeight, bottom: stage.clientHeight };
      const thrower = room.players.find((p) => p.id === t.from);
      add.push({ id: t.id, item: t.item, from, to, vip: thrower?.vip, show: t.n > 2 ? "some" : "full", mine, thrownAt: now });
    }
    if (!add.length) return;
    setFlights((list) => {
      const next = [...list];
      let hits = list.filter((f) => f.show !== "none").length;
      let inAir = list.filter((f) => now - f.thrownAt < THROW_FLIGHT_MS).length;
      for (const f of add) {
        if (inAir >= MAX_IN_AIR && !f.mine) continue;
        const show = hits >= MAX_HITS ? "none" : hits >= CROWDED ? "star" : f.show;
        next.push({ ...f, show });
        inAir += 1;
        if (show !== "none") hits += 1;
      }
      return next;
    });
  }), [room, stage, showThrows]);

  const land = useCallback((id: string) => setFlights((list) => list.filter((x) => x.id !== id)), []);
  return flights.map((f) => <Flight key={f.id} spec={f} onDone={land} />);
}

/** One throw: an arc from picture to picture, turning as it goes, then a
 * comic burst and a spray of whatever it was, where it hits. */
const Flight = memo(function Flight({ spec, onDone }: { spec: FlightSpec; onDone: (id: string) => void }) {
  const fly = useRef<HTMLSpanElement>(null);
  const { from, to, item } = spec;
  // One of many is smaller, so a stream of them doesn't hide the table.
  const size = clamp(to.size * 0.95, 26, 64) * (spec.show === "full" ? 1 : 0.7);

  useLayoutEffect(() => {
    const el = fly.current;
    if (!el) return;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const arc = clamp(Math.hypot(dx, dy) * 0.32, 34, 150);
    const frames: Keyframe[] = [];
    const steps = 18;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = from.x + dx * t - size / 2;
      const y = from.y + dy * t - arc * 4 * t * (1 - t) - size / 2;
      // Bigger at the top of the arc, as if it comes up toward the glass.
      const s = 0.6 + 0.4 * t + 0.32 * Math.sin(Math.PI * t);
      frames.push({ offset: t, opacity: i === 0 ? 0 : 1, transform: `translate(${x}px, ${y}px) rotate(${SPIN[item] * t}deg) scale(${s})` });
    }
    const flight = el.animate(frames, { duration: THROW_FLIGHT_MS, easing: "linear", fill: "forwards" });
    // Gone the instant it hits: the burst and the picture take it from there.
    flight.finished.then(() => { el.style.visibility = "hidden"; }, () => {});
    const after = spec.show === "none" ? 50 : spec.show === "star" ? 400 : vipThrower(item) ? 2400 : spec.show === "some" ? 900 : 1300;
    const done = setTimeout(() => onDone(spec.id), THROW_FLIGHT_MS + after);
    return () => {
      flight.cancel();
      clearTimeout(done);
    };
    // Once, as it's thrown.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <span ref={fly} className={cn("fly", `fly-${item}`)} data-vip={spec.vip} data-plain={spec.show !== "full" || undefined} style={{ width: size, height: size }}>
        <ThrowItemArt item={item} />
      </span>
      {spec.show !== "none" && <Burst id={spec.id} item={item} at={to} delay={THROW_FLIGHT_MS} show={spec.show} />}
    </>
  );
});

type Bit = "drop" | "seed" | "petal" | "shard" | "spark" | "foam" | "bill" | "coin" | "blossom";
/** These don't spray, they rain down from above. */
const RAINS: readonly Bit[] = ["bill", "blossom"];

/** What each thing breaks into. */
const SPRAY: Record<ThrowItem, { bit: Bit; color: string; count: number }[]> = {
  tomato: [{ bit: "drop", color: "#ff493b", count: 10 }, { bit: "seed", color: "#fff1a8", count: 4 }],
  rose: [{ bit: "petal", color: "#e8264f", count: 9 }, { bit: "petal", color: "#ff8aa2", count: 3 }],
  ice: [{ bit: "shard", color: "#bdf3ff", count: 8 }, { bit: "spark", color: "#ffffff", count: 5 }],
  fish: [{ bit: "drop", color: "#7fe3ef", count: 10 }],
  drink: [{ bit: "drop", color: "#ffb347", count: 9 }, { bit: "foam", color: "#fffbe8", count: 5 }],
  cash: [{ bit: "bill", color: "", count: 14 }, { bit: "coin", color: "", count: 10 }],
  petals: [
    { bit: "blossom", color: "", count: 9 }, { bit: "petal", color: "#ff9ecb", count: 9 },
    { bit: "petal", color: "#ffe3ee", count: 6 }, { bit: "spark", color: "#fff8e4", count: 5 },
  ],
};

/** The hit: a comic "pow" star (a flower opening, for blossoms) and a spray
 * of pieces with a little gravity. */
function Burst({ id, item, at, delay, show = "full" }: { id: string; item: ThrowItem; at: Box; delay: number; show?: Show }) {
  const [bits] = useState(() => {
    const rnd = seeded(id);
    const k = clamp(at.size / 40, 0.75, 1.5);
    const out: { bit: Bit; style: CSSProperties }[] = [];
    if (show === "star") return out;
    for (const { bit, color, count } of SPRAY[item]) {
      for (let i = 0; i < (show === "some" ? Math.ceil(count / 3) : count); i++) {
        if (RAINS.includes(bit)) {
          // Down around them from above, swaying on the way.
          out.push({ bit, style: {
            "--x0": `${(rnd() - 0.5) * at.size * 2.6}px`, "--y0": `${-at.size * (1 + rnd() * 1.4)}px`,
            "--sway": `${(rnd() < 0.5 ? -1 : 1) * (8 + rnd() * 16) * k}px`, "--fall": `${at.size * (0.9 + rnd() * 0.8)}px`,
            "--rot": `${(rnd() - 0.5) * 540}deg`, "--d": `${delay + rnd() * 900}ms`, "--t": `${1300 + rnd() * 700}ms`, "--s": k,
          } as CSSProperties });
          continue;
        }
        // Everything else sprays out and up, then drops.
        const a = (-90 + (rnd() - 0.5) * (bit === "petal" ? 220 : 250)) * (Math.PI / 180);
        const r = at.size * (0.55 + rnd() * 0.8) * (bit === "spark" ? 0.7 : 1) * (show === "full" ? 1 : 0.6);
        out.push({ bit, style: {
          "--dx": `${Math.cos(a) * r}px`, "--dy": `${Math.sin(a) * r}px`,
          "--fall": `${at.size * (bit === "petal" ? 0.9 : bit === "coin" ? 1.2 : 0.7) * (0.6 + rnd() * 0.7)}px`,
          "--rot": `${(rnd() - 0.5) * (bit === "petal" || bit === "shard" ? 720 : 240)}deg`,
          "--d": `${delay + rnd() * 60}ms`, "--t": `${((bit === "petal" ? 1100 : bit === "coin" ? 950 : 750) + rnd() * 350) * (show === "some" ? 0.6 : 1)}ms`,
          "--s": k * (0.7 + rnd() * 0.6), "--c": color,
        } as CSSProperties });
      }
    }
    return out;
  });
  // In a run the star stays on the picture, off the name and stack beside it.
  const pow = show === "full" ? clamp(at.size * 1.7, 44, 110) : at.size * 1.1;
  return (
    <span className={cn("burst", `burst-${item}`)} style={{ left: at.x, top: at.y }}>
      <span className="pow" style={{ width: pow, height: pow, animationDelay: `${delay}ms` }}>
        {item === "petals" ? <BlossomArt petal="#ffd3e6" /> : (
          <svg viewBox="0 0 100 100">
            <path d="M50 2 59 30 88 14 73 42 98 50 73 58 88 86 59 70 50 98 41 70 12 86 27 58 2 50 27 42 12 14 41 30Z" fill="#fff5de" stroke="#0b1012" strokeWidth="4" strokeLinejoin="round" />
            <path d="M50 22 56 40 74 32 64 47 80 52 63 57 70 73 55 63 50 80 45 63 30 73 37 57 20 52 36 47 26 32 44 40Z" fill="var(--pow)" />
          </svg>
        )}
      </span>
      {bits.map(({ bit, style }, i) => (
        <span key={i} className={cn("bit", `bit-${bit}`)} style={style}>
          {bit === "bill" ? <BillArt /> : bit === "coin" ? <CoinArt /> : bit === "blossom" ? <BlossomArt /> : null}
        </span>
      ))}
    </span>
  );
}

// ---------------------------------------------------------------- chat

/** Each player's latest line floats over their picture for a few seconds. */
function ChatPops({ room, stage }: { room: ClientRoomView; stage: HTMLElement }) {
  const { lang } = useLang();
  const latest = new Map<string, ChatMessage>();
  for (const m of room.chatMessages) if (m.type === "chat" && m.playerId) latest.set(m.playerId, m);
  const seated = new Set(room.players.filter((p) => p.seat !== null).map((p) => p.id));
  const shown = [...latest.values()].filter((m) => seated.has(m.playerId!) && room.serverNow - m.createdAt < chatBubbleLife(m.text));
  return shown.map((m) => (
    <ChatPop
      key={m.id}
      playerId={m.playerId!}
      text={translateTalk(m.text, lang)}
      stage={stage}
      me={room.you.playerId}
      left={chatBubbleLife(m.text) - Math.max(0, room.serverNow - m.createdAt)}
      vip={room.players.find((p) => p.id === m.playerId)?.vip}
    />
  ));
}

/** What the AI players' Regulars say (lib/banter.ts), in the same place, in
 * their own colour and their own voice: a few notes in their register. */
function BanterPops({ room, stage }: { room: ClientRoomView; stage: HTMLElement }) {
  const { lang } = useLang();
  const lines = useBanterStore((s) => s.lines);
  const newest = Object.values(lines).reduce<string | null>((at, l) => (at === null || l.heardAt >= (lines[at]?.heardAt ?? 0) ? l.from : at), null);
  const newestId = newest ? lines[newest].id : null;
  const spoken = useRef<string | null>(null);
  useEffect(() => {
    if (!newest || !newestId || spoken.current === newestId) return;
    spoken.current = newestId;
    const line = useBanterStore.getState().lines[newest];
    if (line && Date.now() - line.heardAt < 1_000) audioManager.play(`mutter-${line.character}`);
  }, [newest, newestId]);
  return room.players.flatMap((p) => {
    const line = p.bot && p.seat !== null ? lines[p.id] : undefined;
    if (!line) return [];
    const text = banterText(line, lang);
    if (!text) return [];
    return [
      <ChatPop
        key={line.id}
        kind="banter"
        playerId={p.id}
        text={text}
        stage={stage}
        me={room.you.playerId}
        left={chatBubbleLife(text) + (lang === "zh" ? 600 : 0)}
        color={characterById(line.character)?.color}
        onGone={() => useBanterStore.getState().clear(line.id)}
      />,
    ];
  });
}

/** How long a Regular keeps at it, and how long it's spelled out over them. */
const TELL_MS = 1_500;
const TELL_POP_MS = 2_300;

/** In the Back Room, what gives a Regular away (lib/backRoom.ts): their
 * picture does it, a small tag says what it was, and it makes a sound. What
 * it means is for the player to work out. */
function TellPops({ room, stage }: { room: ClientRoomView; stage: HTMLElement }) {
  const tells = useTellStore((s) => s.tells);
  return room.players.flatMap((p) => {
    const tell = p.bot && p.seat !== null ? tells[p.id] : undefined;
    return tell ? [<TellPop key={tell.id} tell={tell} stage={stage} me={room.you.playerId} />] : [];
  });
}

function TellPop({ tell, stage, me }: { tell: Tell; stage: HTMLElement; me: string | null }) {
  const t = useT();
  useEffect(() => {
    audioManager.play("tell");
    const picture = avatarOf(stage, tell.from, me);
    // On elements React draws but never gives these to, so it leaves them be.
    picture?.setAttribute("data-tell", tell.character);
    if (tell.character === "ghost") stage.setAttribute("data-lamp", "");
    const stop = () => {
      picture?.removeAttribute("data-tell");
      stage.removeAttribute("data-lamp");
    };
    const timer = setTimeout(stop, TELL_MS);
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [tell, stage, me]);
  return (
    <ChatPop
      kind="tell"
      playerId={tell.from}
      text={t.backRoom.tells[tell.character].shows}
      stage={stage}
      me={me}
      left={TELL_POP_MS}
      color={characterById(tell.character)?.color}
      onGone={() => useTellStore.getState().clear(tell.id)}
    />
  );
}

/** What a bubble keeps off, and how hard it tries to (lib/bubblePlacement). */
const COVERS: [keyof typeof COVER_COST, string][] = [
  ["card", ".community-board .card-3d, .opponent-cards-revealed"],
  ["slot", ".community-board .card-placeholder"],
  ["pot", ".pot-display"],
  ["bet", ".seat-bet, .self-bet"],
  ["name", ".player-seat .seat-info"],
  ["self", ".self-cards .card-3d, .self-name, .self-identity .chip-stack, .self-identity .dealer-puck"],
  ["back", ".opponent-cards:not(.opponent-cards-revealed)"],
  ["deck", ".table-deck"],
  ["control", ".table-lobby button"],
  ["bubble", ".dare-ticket"],
];
/** Over the table, but not part of it. */
const CONTROLS = "[data-keep-clear]";

function blockersFor(stage: HTMLElement, bubble: HTMLElement): Blocker[] {
  const s = stage.getBoundingClientRect();
  const found: Blocker[] = [];
  const add = (el: Element, cost: number) => {
    const r = el.getBoundingClientRect();
    if (r.width && r.height) found.push({ left: r.left - s.left, top: r.top - s.top, right: r.right - s.left, bottom: r.bottom - s.top, cost });
  };
  for (const [what, selector] of COVERS) stage.querySelectorAll(selector).forEach((el) => add(el, COVER_COST[what]));
  document.querySelectorAll(CONTROLS).forEach((el) => add(el, COVER_COST.control));
  stage.querySelectorAll(".chat-pop:not(.is-out):not([data-hushed])").forEach((el) => {
    // One already up keeps its spot; a newer one goes around it.
    if (bubble.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING) add(el, COVER_COST.bubble);
  });
  return found;
}

/** The bubble's natural size, and its narrower, taller one. */
function bubbleSizes(b: HTMLElement): BubbleSize[] {
  const measure = (narrow: boolean) => {
    b.toggleAttribute("data-narrow", narrow);
    return { width: b.offsetWidth, height: b.offsetHeight };
  };
  const narrow = measure(true);
  const wide = measure(false);
  return narrow.width < wide.width ? [wide, narrow] : [wide];
}

/** A Regular's line isn't worth covering this much for: it's kept back until
 * there's room, or missed. What a person says always shows. */
const HUSH_OVER = 34;
/** How often a bubble looks again at what it's covering. */
const RECHECK_MS = 220;

interface ChatPopProps {
  /** Someone talking, a Regular's line, or something a Regular let slip. */
  kind?: "chat" | "banter" | "tell";
  playerId: string;
  text: string;
  stage: HTMLElement;
  me: string | null;
  left: number;
  vip?: VipKind;
  /** A Regular's own colour, for its line or its tell. */
  color?: string;
  onGone?: () => void;
}

function ChatPop({ kind = "chat", playerId, text, stage, me, left, vip, color, onGone }: ChatPopProps) {
  const el = useRef<HTMLDivElement>(null);
  // Counted from when it first showed, on this device's clock.
  const [endsAt] = useState(() => Date.now() + left);
  const [phase, setPhase] = useState<"in" | "out" | "gone">("in");
  useEffect(() => {
    const remaining = endsAt - Date.now();
    const out = setTimeout(() => setPhase("out"), Math.max(0, remaining - 260));
    const gone = setTimeout(() => {
      setPhase("gone");
      onGone?.();
    }, Math.max(0, remaining));
    return () => {
      clearTimeout(out);
      clearTimeout(gone);
    };
    // Counted once, from when it first showed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endsAt]);

  // Follows the picture every frame (the table re-fits, a phone turns), in
  // the spot by it that covers least (lib/bubblePlacement), looked at again
  // now and then: a bet goes in, a card comes out.
  const live = phase !== "gone";
  useLayoutEffect(() => {
    if (!live) return;
    let frame = 0;
    let target: HTMLElement | null = null;
    let sizes: BubbleSize[] | null = null;
    // Where it is, from the picture's centre: it stays put as that moves.
    let spot: (BubbleSpot & { dx: number }) | null = null;
    let checkedAt = 0;
    const place = (now = performance.now()) => {
      const b = el.current;
      if (b) {
        if (!target?.isConnected) target = avatarOf(stage, playerId, me);
        const a = boxIn(stage, target);
        if (!a) {
          b.style.visibility = "hidden";
        } else {
          sizes ??= bubbleSizes(b);
          const from = { left: a.x - a.size / 2, right: a.x + a.size / 2, top: a.top, bottom: a.bottom };
          const topOf = (s: BubbleSpot) => (s.below ? a.bottom + TAIL : a.top - TAIL - sizes![s.size].height);
          if (!spot || now - checkedAt > RECHECK_MS) {
            checkedAt = now;
            const blockers = blockersFor(stage, b);
            const banter = b.classList.contains("is-banter");
            const best = placeBubble(from, sizes, { width: stage.clientWidth, height: stage.clientHeight }, blockers);
            if (!spot || worthMoving(coveredAt(a.x + spot.dx, topOf(spot), sizes[spot.size], blockers), best.covers)) {
              spot = { ...best, dx: best.x - a.x };
              b.toggleAttribute("data-narrow", best.size === 1);
            }
            b.toggleAttribute("data-hushed", banter && coveredAt(a.x + spot.dx, topOf(spot), sizes[spot.size], blockers) > HUSH_OVER);
          }
          const { below } = spot;
          const x = clamp(a.x + spot.dx, 4, stage.clientWidth - sizes[spot.size].width - 4);
          const y = topOf(spot);
          b.style.visibility = "";
          b.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
          b.style.setProperty("--tail", `${Math.round(a.x - x)}px`);
          b.toggleAttribute("data-below", below);
        }
      }
      frame = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, [live, stage, playerId, me]);

  if (!live) return null;
  return (
    <div
      ref={el}
      className={cn("chat-pop", kind !== "chat" && `is-${kind}`, phase === "out" && "is-out")}
      style={color ? ({ "--c": color } as CSSProperties) : undefined}
      data-vip={vip}
      data-testid={`${kind}-pop`}
      data-player-id={playerId}
    >
      <span>{text}</span>
    </div>
  );
}

// ---------------------------------------------------------------- G-Money and Cindy

/** Someone who comes in with a show: one of the two special names, or anyone
 * playing a premium character (whose own entrance it then is). */
interface Guest { id: string; name: string; vip: VipKind | null; premium: PremiumId | null }
interface Entrance { key: string; guest: Guest }
interface Shower { key: string; kind: VipKind; at: Box }

/** How long each is on screen, and what's heard: as they come in, and on
 * every pot they win. */
const ENTRANCE_MS: Record<VipKind, number> = { gmoney: 3200, cindy: FAIRY_MS };
const WIN_SOUND: Record<VipKind, SoundEventName> = { gmoney: "vip-cash", cindy: "fairy-petals" };

function announce({ vip, premium }: Guest) {
  if (premium) {
    audioManager.playEntrance(premium);
    return;
  }
  if (vip === "cindy") {
    audioManager.play("fairy-descend");
    return;
  }
  audioManager.play("vip-fanfare");
  audioManager.play("vip-cash", { delaySeconds: 0.55, gain: 0.8 });
}

/** An entrance, once as they arrive (a gold banner and a fanfare, a fairy on
 * a cloud, or a premium character's own), and a shower of coins or blossoms
 * on every pot G-Money or Cindy wins. */
function VipMoments({ room, stage }: { room: ClientRoomView; stage: HTMLElement }) {
  const t = useT();
  const vips = room.players.flatMap((p) => (p.vip ? [{ id: p.id, vip: p.vip }] : []));
  const guests = room.players.flatMap((p): Guest[] => {
    const premium = characterById(p.character)?.premium?.id ?? null;
    return p.vip || premium ? [{ id: p.id, name: p.displayName, vip: p.vip ?? null, premium }] : [];
  });
  // Walking in counts, and so does first sitting down as a premium character.
  const guestKey = guests.map((g) => `${g.id}:${g.premium ?? ""}`).sort().join();
  const seen = useRef<Set<string> | null>(null);
  const [entrance, setEntrance] = useState<Entrance | null>(null);

  useEffect(() => {
    const before = seen.current;
    const here = new Set(guests.map((g) => g.id));
    const marks = (g: Guest) => (g.premium ? [g.id, `${g.id}:${g.premium}`] : [g.id]);
    const arrived = before === null
      // Opening the table: only your own arrival is announced, once a visit.
      ? guests.filter((g) => g.id === room.you.playerId && claimOnce(`felt:vip-in:${room.id}:${g.id}`))
      : guests.filter((g) => marks(g).some((m) => !before.has(m)));
    // Remembered for as long as they stay, so changing character and back
    // doesn't bring the doors down again.
    seen.current = new Set([...[...(before ?? [])].filter((m) => here.has(m.split(":")[0])), ...guests.flatMap(marks)]);
    if (!arrived.length) return;
    const guest = arrived[0];
    const key = `${guest.id}:${Date.now()}`;
    // A moment that starts when they arrive.
    setEntrance({ key, guest });
    announce(guest);
    const ms = guest.premium ? PREMIUM_ENTRANCES[guest.premium].ms : ENTRANCE_MS[guest.vip!];
    // Not cancelled when someone else comes or goes: this one still has to end.
    setTimeout(() => setEntrance((e) => (e?.key === key ? null : e)), ms);
    // Only arrivals matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guestKey]);

  // A pot won: coins or blossoms burst out of their picture.
  const [showers, setShowers] = useState<Shower[]>([]);
  const { hand } = room;
  const winners = new Set([...(hand.result?.winners ?? []), ...(hand.secondBoard?.result?.winners ?? [])].map((w) => w.playerId));
  const vipWinners = hand.phase === "hand-complete" ? vips.filter((p) => winners.has(p.id)) : [];
  const winKey = vipWinners.length ? `${hand.handNumber}:${vipWinners.map((p) => p.id).join()}` : "";
  const lastWin = useRef("");
  useLayoutEffect(() => {
    if (!winKey || winKey === lastWin.current) return;
    lastWin.current = winKey;
    if (reducedMotion()) return;
    const add: Shower[] = [];
    for (const { id, vip: kind } of vipWinners) {
      const at = boxIn(stage, avatarOf(stage, id, room.you.playerId));
      if (at) add.push({ key: `${winKey}:${id}`, kind, at });
    }
    if (!add.length) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setShowers((r) => [...r, ...add]);
    for (const { kind } of add) audioManager.play(WIN_SOUND[kind], { delaySeconds: 0.15 });
    const t = setTimeout(() => setShowers((r) => r.filter((x) => !add.includes(x))), 2600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [winKey]);

  // The hand's mission steps aside for them (table-fun.css): a phone has one
  // free strip for the two of them.
  const arriving = Boolean(entrance);
  useLayoutEffect(() => {
    stage.toggleAttribute("data-visitor", arriving);
    return () => stage.removeAttribute("data-visitor");
  }, [stage, arriving]);

  // Cards on the table, unless it's their own arrival and they aren't playing yet.
  const mine = entrance?.guest.id === room.you.playerId && !room.you.holeCards?.length;
  const busy = hand.phase !== "waiting" && !mine;

  const { vip, premium, name, id } = entrance?.guest ?? {};
  const Premium = premium && PREMIUM_ENTRANCES[premium].Entrance;

  return (
    <>
      {entrance && Premium && (
        <Premium key={entrance.key} seed={entrance.key} line={vip ? t.vip[vip].hail : t.motion.arrives(name!)} vip={vip ?? undefined} busy={busy} />
      )}
      {entrance && !premium && vip === "gmoney" && (
        <div key={entrance.key} className="vip-entrance" data-vip="gmoney" data-testid="vip-entrance">
          <div className="vip-ribbon">
            <b>{t.vip.gmoney.hail}</b>
          </div>
          <VipCoins seed={entrance.key} />
        </div>
      )}
      {entrance && !premium && vip === "cindy" && (
        <FairyEntrance key={entrance.key} seed={entrance.key} character={room.players.find((p) => p.id === id)?.character} busy={busy} />
      )}
      {showers.map((r) => (
        <Burst key={r.key} id={r.key} item={VIP_THROWS[r.kind]} at={r.at} delay={0} />
      ))}
    </>
  );
}

/** Coins tumbling down the whole stage behind the entrance banner. */
function VipCoins({ seed }: { seed: string }) {
  const [coins] = useState(() => {
    const rnd = seeded(seed);
    return Array.from({ length: 22 }, () => ({
      "--x": `${rnd() * 100}%`, "--d": `${rnd() * 1200}ms`, "--t": `${1400 + rnd() * 900}ms`,
      "--rot": `${(rnd() - 0.5) * 900}deg`, "--s": 0.7 + rnd() * 0.7,
    }) as CSSProperties);
  });
  return (
    <div className="vip-coins">
      {coins.map((style, i) => (
        <span key={i} style={style}>{i % 4 === 0 ? <BillArt /> : <CoinArt />}</span>
      ))}
    </div>
  );
}

/** True the first time a key is claimed this browser session. */
function claimOnce(key: string): boolean {
  try {
    if (sessionStorage.getItem(key)) return false;
    sessionStorage.setItem(key, "1");
    return true;
  } catch {
    return true;
  }
}
