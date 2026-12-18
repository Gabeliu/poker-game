"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { THROW_FLIGHT_MS, chatBubbleLife, type ThrowItem } from "@/lib/club";
import type { ChatMessage, ClientRoomView } from "@/lib/types";
import { VIP_NAME } from "@/lib/vip";
import { useT } from "@/lib/i18n/LanguageProvider";
import { usePresentationPrefs } from "@/lib/presentationPrefs";
import { audioManager } from "@/audio/AudioManager";
import { cn } from "@/lib/utils";
import { BillArt, CoinArt, ThrowItemArt } from "./ClubArt";

/**
 * What plays across the table rather than inside one seat: things flying
 * from one player's picture to another's and bursting where they land, chat
 * lines over whoever just spoke, and G-Money's gold. Positions come from the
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

/** A repeatable random series from a string, so a burst looks the same on
 * every re-render. */
function seeded(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- throws

/** Each throw flies once per page, whichever render sees it first. */
const flown = new Set<string>();

interface FlightSpec { id: string; item: ThrowItem; from: Box; to: Box; vip: boolean }

/** How much each thing turns on its way over. */
const SPIN: Record<ThrowItem, number> = { tomato: 540, rose: 280, ice: 720, fish: -420, drink: 360, cash: 0 };

function Flights({ room, stage }: { room: ClientRoomView; stage: HTMLElement }) {
  const { showThrows } = usePresentationPrefs();
  const [flights, setFlights] = useState<FlightSpec[]>([]);
  const throws = room.club?.throws ?? [];
  const key = throws.map((t) => t.id).join();
  useLayoutEffect(() => {
    const fresh = throws.filter((t) => !flown.has(t.id) && room.serverNow - t.at < 1200);
    if (!fresh.length) return;
    const skip = !showThrows || reducedMotion();
    const me = room.you.playerId;
    const add: FlightSpec[] = [];
    for (const t of fresh) {
      flown.add(t.id);
      if (skip) continue;
      const to = boxIn(stage, avatarOf(stage, t.to, me));
      if (!to) continue;
      // Someone not at the table throws from the crowd: up from the bottom edge.
      const from = boxIn(stage, avatarOf(stage, t.from, me)) ??
        { x: stage.clientWidth / 2, y: stage.clientHeight + to.size / 2, size: to.size, top: stage.clientHeight, bottom: stage.clientHeight };
      const thrower = room.players.find((p) => p.id === t.from);
      add.push({ id: t.id, item: t.item, from, to, vip: !!thrower?.vip });
    }
    // Measured as the throw arrives; a layout effect is the place for it.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (add.length) setFlights((list) => [...list, ...add]);
    // Only new throws matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return flights.map((f) => (
    <Flight key={f.id} spec={f} onDone={() => setFlights((list) => list.filter((x) => x.id !== f.id))} />
  ));
}

/** One throw: an arc from picture to picture, turning as it goes, then a
 * comic burst and a spray of whatever it was, where it hits. */
function Flight({ spec, onDone }: { spec: FlightSpec; onDone: () => void }) {
  const fly = useRef<HTMLSpanElement>(null);
  const { from, to, item } = spec;
  const size = clamp(to.size * 0.95, 26, 64);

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
    const done = setTimeout(onDone, THROW_FLIGHT_MS + (item === "cash" ? 2400 : 1300));
    return () => {
      flight.cancel();
      clearTimeout(done);
    };
    // Once, as it's thrown.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <span ref={fly} className={cn("fly", `fly-${item}`)} data-vip={spec.vip || undefined} style={{ width: size, height: size }}>
        <ThrowItemArt item={item} />
      </span>
      <Burst id={spec.id} item={item} at={to} delay={THROW_FLIGHT_MS} />
    </>
  );
}

type Bit = "drop" | "seed" | "petal" | "shard" | "spark" | "foam" | "bill" | "coin";

/** What each thing breaks into. */
const SPRAY: Record<ThrowItem, { bit: Bit; color: string; count: number }[]> = {
  tomato: [{ bit: "drop", color: "#ff493b", count: 10 }, { bit: "seed", color: "#fff1a8", count: 4 }],
  rose: [{ bit: "petal", color: "#e8264f", count: 9 }, { bit: "petal", color: "#ff8aa2", count: 3 }],
  ice: [{ bit: "shard", color: "#bdf3ff", count: 8 }, { bit: "spark", color: "#ffffff", count: 5 }],
  fish: [{ bit: "drop", color: "#7fe3ef", count: 10 }],
  drink: [{ bit: "drop", color: "#ffb347", count: 9 }, { bit: "foam", color: "#fffbe8", count: 5 }],
  cash: [{ bit: "bill", color: "", count: 14 }, { bit: "coin", color: "", count: 10 }],
};

/** The hit: a comic "pow" star and a spray of pieces with a little gravity. */
function Burst({ id, item, at, delay }: { id: string; item: ThrowItem; at: Box; delay: number }) {
  const [bits] = useState(() => {
    const rnd = seeded(id);
    const k = clamp(at.size / 40, 0.75, 1.5);
    const out: { bit: Bit; style: CSSProperties }[] = [];
    for (const { bit, color, count } of SPRAY[item]) {
      for (let i = 0; i < count; i++) {
        if (bit === "bill") {
          // Bills rain down around them from above, swaying as they fall.
          out.push({ bit, style: {
            "--x0": `${(rnd() - 0.5) * at.size * 2.6}px`, "--y0": `${-at.size * (1 + rnd() * 1.4)}px`,
            "--sway": `${(rnd() < 0.5 ? -1 : 1) * (8 + rnd() * 16) * k}px`, "--fall": `${at.size * (0.9 + rnd() * 0.8)}px`,
            "--rot": `${(rnd() - 0.5) * 540}deg`, "--d": `${delay + rnd() * 900}ms`, "--t": `${1300 + rnd() * 700}ms`, "--s": k,
          } as CSSProperties });
          continue;
        }
        // Everything else sprays out and up, then drops.
        const a = (-90 + (rnd() - 0.5) * (bit === "petal" ? 220 : 250)) * (Math.PI / 180);
        const r = at.size * (0.55 + rnd() * 0.8) * (bit === "spark" ? 0.7 : 1);
        out.push({ bit, style: {
          "--dx": `${Math.cos(a) * r}px`, "--dy": `${Math.sin(a) * r}px`,
          "--fall": `${at.size * (bit === "petal" ? 0.9 : bit === "coin" ? 1.2 : 0.7) * (0.6 + rnd() * 0.7)}px`,
          "--rot": `${(rnd() - 0.5) * (bit === "petal" || bit === "shard" ? 720 : 240)}deg`,
          "--d": `${delay + rnd() * 60}ms`, "--t": `${(bit === "petal" ? 1100 : bit === "coin" ? 950 : 750) + rnd() * 350}ms`,
          "--s": k * (0.7 + rnd() * 0.6), "--c": color,
        } as CSSProperties });
      }
    }
    return out;
  });
  const pow = clamp(at.size * 1.7, 44, 110);
  return (
    <span className={cn("burst", `burst-${item}`)} style={{ left: at.x, top: at.y }}>
      <span className="pow" style={{ width: pow, height: pow, animationDelay: `${delay}ms` }}>
        <svg viewBox="0 0 100 100">
          <path d="M50 2 59 30 88 14 73 42 98 50 73 58 88 86 59 70 50 98 41 70 12 86 27 58 2 50 27 42 12 14 41 30Z" fill="#fff5de" stroke="#0b1012" strokeWidth="4" strokeLinejoin="round" />
          <path d="M50 22 56 40 74 32 64 47 80 52 63 57 70 73 55 63 50 80 45 63 30 73 37 57 20 52 36 47 26 32 44 40Z" fill="var(--pow)" />
        </svg>
      </span>
      {bits.map(({ bit, style }, i) => (
        <span key={i} className={cn("bit", `bit-${bit}`)} style={style}>
          {bit === "bill" ? <BillArt /> : bit === "coin" ? <CoinArt /> : null}
        </span>
      ))}
    </span>
  );
}

// ---------------------------------------------------------------- chat

/** Each player's latest line floats over their picture for a few seconds. */
function ChatPops({ room, stage }: { room: ClientRoomView; stage: HTMLElement }) {
  const latest = new Map<string, ChatMessage>();
  for (const m of room.chatMessages) if (m.type === "chat" && m.playerId) latest.set(m.playerId, m);
  const seated = new Set(room.players.filter((p) => p.seat !== null).map((p) => p.id));
  const shown = [...latest.values()].filter((m) => seated.has(m.playerId!) && room.serverNow - m.createdAt < chatBubbleLife(m.text));
  return shown.map((m) => (
    <ChatPop
      key={m.id}
      msg={m}
      stage={stage}
      me={room.you.playerId}
      left={chatBubbleLife(m.text) - Math.max(0, room.serverNow - m.createdAt)}
      vip={!!room.players.find((p) => p.id === m.playerId)?.vip}
    />
  ));
}

function ChatPop({ msg, stage, me, left, vip }: { msg: ChatMessage; stage: HTMLElement; me: string | null; left: number; vip: boolean }) {
  const el = useRef<HTMLDivElement>(null);
  // Counted from when it first showed, on this device's clock.
  const [endsAt] = useState(() => Date.now() + left);
  const [phase, setPhase] = useState<"in" | "out" | "gone">("in");
  useEffect(() => {
    const remaining = endsAt - Date.now();
    const out = setTimeout(() => setPhase("out"), Math.max(0, remaining - 260));
    const gone = setTimeout(() => setPhase("gone"), Math.max(0, remaining));
    return () => {
      clearTimeout(out);
      clearTimeout(gone);
    };
  }, [endsAt]);

  // Follows the picture every frame (the table re-fits, a phone turns), above
  // it, or below it when there's no room above. Kept inside the stage.
  const live = phase !== "gone";
  useLayoutEffect(() => {
    if (!live) return;
    let frame = 0;
    let target: HTMLElement | null = null;
    const place = () => {
      const b = el.current;
      if (b) {
        if (!target?.isConnected) target = avatarOf(stage, msg.playerId!, me);
        const a = boxIn(stage, target);
        if (!a) {
          b.style.visibility = "hidden";
        } else {
          const w = b.offsetWidth;
          const h = b.offsetHeight;
          const below = a.top - h - 10 < 2;
          const x = clamp(a.x - w / 2, 4, stage.clientWidth - w - 4);
          const y = below ? a.bottom + 10 : a.top - h - 10;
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
  }, [live, stage, msg.playerId, me]);

  if (!live) return null;
  return (
    <div ref={el} className={cn("chat-pop", phase === "out" && "is-out")} data-vip={vip || undefined} data-testid="chat-pop" data-player-id={msg.playerId}>
      <span>{msg.text}</span>
    </div>
  );
}

// ---------------------------------------------------------------- G-Money

interface Rain { key: string; playerId: string }

/** G-Money's entrance (a gold banner and the fanfare, once as they arrive)
 * and a shower of coins on every pot they win. */
function VipMoments({ room, stage }: { room: ClientRoomView; stage: HTMLElement }) {
  const t = useT();
  const vips = room.players.filter((p) => p.vip);
  const vipKey = vips.map((p) => p.id).sort().join();
  const seen = useRef<Set<string> | null>(null);
  const [entrance, setEntrance] = useState<string | null>(null);

  useEffect(() => {
    const ids = new Set(vips.map((p) => p.id));
    const first = seen.current === null;
    const arrived = first
      // Opening the table: only your own arrival is announced, once a visit.
      ? vips.filter((p) => p.id === room.you.playerId && claimOnce(`felt:vip-in:${room.id}:${p.id}`))
      : vips.filter((p) => !seen.current!.has(p.id));
    seen.current = ids;
    if (!arrived.length) return;
    const key = `${arrived[0].id}:${Date.now()}`;
    // A moment that starts when they arrive.
    setEntrance(key);
    audioManager.play("vip-fanfare");
    audioManager.play("vip-cash", { delaySeconds: 0.55, gain: 0.8 });
    const t = setTimeout(() => setEntrance((e) => (e === key ? null : e)), 3200);
    return () => clearTimeout(t);
    // Only arrivals matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vipKey]);

  // A pot won: coins burst out of their picture.
  const [rains, setRains] = useState<(Rain & { at: Box })[]>([]);
  const { hand } = room;
  const winners = new Set([...(hand.result?.winners ?? []), ...(hand.secondBoard?.result?.winners ?? [])].map((w) => w.playerId));
  const vipWinners = hand.phase === "hand-complete" ? vips.filter((p) => winners.has(p.id)).map((p) => p.id) : [];
  const winKey = vipWinners.length ? `${hand.handNumber}:${vipWinners.join()}` : "";
  const lastWin = useRef("");
  useLayoutEffect(() => {
    if (!winKey || winKey === lastWin.current) return;
    lastWin.current = winKey;
    if (reducedMotion()) return;
    const add: (Rain & { at: Box })[] = [];
    for (const id of vipWinners) {
      const at = boxIn(stage, avatarOf(stage, id, room.you.playerId));
      if (at) add.push({ key: `${winKey}:${id}`, playerId: id, at });
    }
    if (!add.length) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRains((r) => [...r, ...add]);
    audioManager.play("vip-cash", { delaySeconds: 0.15 });
    const t = setTimeout(() => setRains((r) => r.filter((x) => !add.includes(x))), 2600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [winKey]);

  return (
    <>
      {entrance && (
        <div key={entrance} className="vip-entrance" data-testid="vip-entrance">
          <div className="vip-ribbon">
            <b>{t.vip.hail(VIP_NAME)}</b>
          </div>
          <VipCoins seed={entrance} />
        </div>
      )}
      {rains.map((r) => (
        <Burst key={r.key} id={r.key} item="cash" at={r.at} delay={0} />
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
