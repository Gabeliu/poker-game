"use client";

import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { placeStamp, type Box, type StampPlacement } from "@/lib/stampPlacement";

/** A stamp on the pot, or a callout / payout at a seat. */
export type CueRole = "pot" | "seat";

const FACE_UP = ".card-3d:not([aria-label='Face-down card'])";
/** What each kind of lettering must never cover. A pot stamp stays off
 * every card, backs included; a seat's lettering stays off the board and
 * any card that is face up (a player's own card backs are its home). */
const CARDS: Record<CueRole, string> = {
  pot: ".community-board, .player-seat .opponent-cards, .self-seat .self-cards",
  seat: `.community-board, .self-seat .self-cards, .player-seat .opponent-cards:has(${FACE_UP})`,
};
/** Padding around cards, so a lifted winning card and its underline stay clear too. */
const CARD_PAD = 6;
/** Players' panels: a pot stamp covers one for a moment only if nothing else works. */
const SEATS = ".player-seat .seat-panel, .self-seat .self-identity";
/** One player's panel, or everybody else's. */
const panelOf = (id: string) => `[data-player-id="${CSS.escape(id)}"] :is(.seat-panel, .self-identity)`;
const panelsBut = (id: string) => `:is(.player-seat, .self-seat):not([data-player-id="${CSS.escape(id)}"]) :is(.seat-panel, .self-identity)`;
/** The pot, where a winning hand's name lands while the winner's "Takes" is
 * up at their seat. */
const POT = ".pot-display", POT_PAD = 10;
const MAX_LIFE_MS = 2400;
/** Where, between two keyframes that differ, a pose is looked at too: an
 * entrance's ease can overshoot its keyframes. */
const BETWEEN = [0.2, 0.4, 0.6, 0.8];
/** Fainter than this, a part doesn't count as covering anything. */
const SEEN_OPACITY = 0.25;

function union(boxes: Box[]): Box | null {
  if (!boxes.length) return null;
  return boxes.reduce((a, b) => ({
    left: Math.min(a.left, b.left), top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom),
  }));
}

/** How opaque an element really is, up to `root`: its own opacity times its
 * ancestors'. `known` keeps what one pose has already read. */
function seenOpacity(el: Element, root: Element, known: Map<Element, number>): number {
  let opacity = known.get(el);
  if (opacity === undefined) {
    const parent = el.parentElement;
    opacity = parseFloat(getComputedStyle(el).opacity) *
      (el === root || !parent ? 1 : seenOpacity(parent, root, known));
    known.set(el, opacity);
  }
  return opacity;
}

/** Animations that move together (on one element, or on elements inside one
 * another), so each group can be posed on its own while the others are posed
 * alongside it: a callout and its three slashes take one look per pose of
 * the busiest, not one per pose of any. */
function families(animations: Animation[]): Animation[][] {
  let groups: { elements: Element[]; animations: Animation[] }[] = [];
  for (const animation of animations) {
    const target = (animation.effect as KeyframeEffect | null)?.target;
    if (!target) continue;
    const related = groups.filter((g) => g.elements.some((el) => el.contains(target) || target.contains(el)));
    groups = groups.filter((g) => !related.includes(g));
    groups.push({
      elements: [target, ...related.flatMap((g) => g.elements)],
      animations: [animation, ...related.flatMap((g) => g.animations)],
    });
  }
  return groups.map((g) => g.animations);
}

/** Two keyframes that pose an element the same way: a hold. */
function holds(a: ComputedKeyframe, b: ComputedKeyframe): boolean {
  const skip = new Set(["offset", "computedOffset", "easing", "composite"]);
  const keys = new Set([...Object.keys(a), ...Object.keys(b)].filter((k) => !skip.has(k)));
  return [...keys].every((k) => a[k] === b[k]);
}

/** The moments worth looking at in some animations' lives, up to `life`:
 * every keyframe, and points along the way between two that differ. Far
 * fewer than a fixed tick, and exact at each keyframe's pose. */
function moments(animations: Animation[], life: number): number[] {
  const times = new Set<number>([0, life]);
  for (const animation of animations) {
    const effect = animation.effect;
    if (!(effect instanceof KeyframeEffect)) continue;
    const timing = effect.getComputedTiming();
    const duration = Number(timing.duration) || 0;
    if (duration <= 0) continue;
    const delay = timing.delay ?? 0;
    const frames = effect.getKeyframes();
    // Each run of the animation: forwards, and backwards when it alternates.
    const offsets: number[] = [];
    frames.forEach((frame, k) => {
      const next = frames[k + 1];
      offsets.push(frame.computedOffset);
      if (next && !holds(frame, next)) {
        for (const f of BETWEEN) offsets.push(frame.computedOffset + (next.computedOffset - frame.computedOffset) * f);
      }
    });
    const mirrored = timing.direction !== "normal";
    const runs = Math.min(Number(timing.iterations) || 1, Math.ceil((life - delay) / duration));
    for (let n = 0; n < runs; n++) {
      for (const offset of offsets) {
        times.add(delay + (n + offset) * duration);
        if (mirrored) times.add(delay + (n + 1 - offset) * duration);
      }
    }
  }
  return [...new Set([...times].filter((t) => t >= 0 && t <= life).map(Math.round))].sort((a, b) => a - b);
}

interface Sweep {
  core: Box;
  full: Box;
}

/** Swept areas already measured, by what the lettering is and where it
 * sits: a repeated callout ("Call", "Raise" …) is never measured twice. */
const sweeps = new Map<string, Sweep | null>();
/** How the lettering is placed now, whose it is, or that it is leaving: never
 * part of what is measured. (Measured already "tight", its slashes would not be there to
 * measure, and it would wrongly be found to fit in full.) */
const UNMEASURED = ["data-fit", "data-at", "data-leaving"];
const MAX_SWEEPS = 120;

/**
 * The area some lettering ever visibly covers, relative to its anchor —
 * every pose of its entrance and exit, not just the settled one. The
 * lettering itself keeps playing: a copy is stepped through, in a hidden
 * stand-in for the table (same classes, same size) inside the game's own
 * always-there sandbox (see TableMotion), so nothing else is restyled for it.
 */
function sweep(cue: HTMLElement, art: HTMLElement, sandbox: HTMLElement, width: number, height: number): Sweep | null {
  const key = [
    // To 8px: a hand's name is sized to the table, but not that finely.
    Math.round(width / 8), Math.round(height / 8), window.innerWidth,
    ...[...cue.attributes].filter((a) => a.name.startsWith("data-") && !UNMEASURED.includes(a.name)).map((a) => `${a.name}=${a.value}`),
    art.innerHTML,
  ].join("|");
  const known = sweeps.get(key);
  if (known !== undefined) return known;

  const twin = document.createElement("div");
  twin.className = "poker-table";
  twin.style.width = `${width}px`;
  twin.style.height = `${height}px`;
  const cueTwin = cue.cloneNode(false) as HTMLElement;
  for (const name of ["style", ...UNMEASURED]) cueTwin.removeAttribute(name);
  const probe = art.cloneNode(true) as HTMLElement;
  probe.querySelectorAll("[data-testid]").forEach((el) => el.removeAttribute("data-testid"));
  cueTwin.append(probe);
  twin.append(cueTwin);
  sandbox.append(twin);
  const coreParts: Box[] = [];
  const allParts: Box[] = [];
  try {
    // The stand-in is never scaled: its pixels are the table's own.
    const origin = cueTwin.getBoundingClientRect();
    const local = (r: DOMRect): Box => ({
      left: r.left - origin.left, top: r.top - origin.top,
      right: r.right - origin.left, bottom: r.bottom - origin.top,
    });
    const animations = probe.getAnimations({ subtree: true });
    animations.forEach((a) => a.pause());
    const life = Math.min(MAX_LIFE_MS, Math.max(0, ...animations.map((a) => Number(a.effect?.getComputedTiming().endTime) || 0)));
    const groups = families(animations).map((group) => ({ group, times: moments(group, life) }));
    const parts = [...probe.querySelectorAll(":is(.hand-stamp, .callout, .payout) > *, .allin-slashes i")]
      .map((el) => ({ el, core: !el.matches(".impact, .allin-slashes i") }));
    // Without animations (reduced motion) there is just the one pose.
    const poses = Math.max(1, ...groups.map(({ times }) => times.length));
    for (let n = 0; n < poses; n++) {
      for (const { group, times } of groups) {
        const t = times[Math.min(n, times.length - 1)];
        group.forEach((a) => (a.currentTime = t));
      }
      const opacities = new Map<Element, number>();
      for (const { el, core } of parts) {
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0 || seenOpacity(el, probe, opacities) < SEEN_OPACITY) continue;
        const box = local(r);
        allParts.push(box);
        if (core) coreParts.push(box);
      }
    }
  } finally {
    twin.remove();
  }
  const core = union(coreParts);
  const full = union(allParts);
  const result = core && full ? { core, full } : null;
  if (sweeps.size >= MAX_SWEEPS) sweeps.clear();
  sweeps.set(key, result);
  return result;
}

/** Where some lettering can go, given what's on the table right now. */
function measure(cue: HTMLElement, role: CueRole): StampPlacement | null {
  const table = cue.closest<HTMLElement>(".poker-table");
  const art = cue.querySelector<HTMLElement>(":scope > .cue-art");
  const sandbox = document.querySelector<HTMLElement>(".cue-sandbox");
  if (!table || !art || !sandbox) return null;
  // Everything on the table is read first, while its layout is settled.
  // Screen pixels to the table's own (it may be scaled to fit the window).
  const scale = parseFloat(getComputedStyle(table).getPropertyValue("--table-scale")) || 1;
  const origin = cue.getBoundingClientRect();
  const rel = (r: DOMRect, pad = 0): Box => ({
    left: (r.left - origin.left) / scale - pad,
    top: (r.top - origin.top) / scale - pad,
    right: (r.right - origin.left) / scale + pad,
    bottom: (r.bottom - origin.top) / scale + pad,
  });
  const boxes = (selector: string, pad = 0) =>
    [...table.querySelectorAll(selector)]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => rel(r, pad));
  const tableBox = table.getBoundingClientRect();
  const cards = boxes(CARDS[role], CARD_PAD);
  const winner = cue.dataset.cue === "win" ? cue.dataset.at ?? "" : null;
  const seats = role === "pot" ? boxes(SEATS, 3) : winner !== null ? [...boxes(POT, POT_PAD), ...boxes(panelsBut(winner), 3)] : [];

  const swept = sweep(cue, art, sandbox, tableBox.width / scale, tableBox.height / scale);
  if (!swept) return null;
  return placeStamp({
    ...swept,
    cards,
    seats,
    // On a phone the side seats hang over the table's edge.
    bounds: union([rel(tableBox, -4), ...(winner !== null ? boxes(panelOf(winner)) : [])])!,
    // A pot stamp stays on the pot; a seat's lettering may step aside.
    axes: role === "pot" ? "y" : "xy",
    owned: winner !== null,
  });
}

/** Where lettering goes when it can't be measured: under the cards is always safe. */
const UNDER: StampPlacement = { dx: 0, dy: 0, scale: 1, tier: "under" };

/**
 * Table lettering that keeps off the cards. It is placed one frame after it
 * mounts — by then the board has been fitted for this view, and the lettering
 * is still waiting out its entrance — and stays hidden until it has been. If
 * the table then changes under it, it is placed again before the next paint.
 * `loose` parts (chips, mucked cards) travel on their own and are not moved.
 * The face-off's rays and sparks (`under`) are drawn beneath the board and the
 * seats. `leaving` cuts a pot stamp short — a street is being dealt.
 */
export function PlacedCue({ role, kind, under, loose, leaving, attrs, style, onDone, children }: {
  role: CueRole;
  kind: string;
  under?: ReactNode;
  loose?: ReactNode;
  leaving?: boolean;
  attrs?: Record<`data-${string}`, string | boolean | undefined>;
  style?: CSSProperties;
  onDone: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const cue = ref.current;
    if (!cue) return;
    // Set on the element itself (React never renders these), so a change to
    // the table is answered within the same frame, before it is painted.
    let shown = "";
    const place = () => {
      let next: StampPlacement | null = null;
      try {
        next = measure(cue, role);
      } catch {
        // Never let a measurement stop the game.
      }
      const fit = next ?? UNDER;
      const key = `${fit.dx} ${fit.dy} ${fit.scale} ${fit.tier}`;
      if (key === shown) return;
      shown = key;
      cue.style.setProperty("--stamp-dx", `${fit.dx}px`);
      cue.style.setProperty("--stamp-dy", `${fit.dy}px`);
      cue.style.setProperty("--stamp-fit", String(fit.scale));
      cue.dataset.fit = fit.tier;
    };
    const frame = requestAnimationFrame(place);
    // The table can change under lettering that is still playing: the window
    // is resized, a phone's table shrinks as the action bar grows, the board
    // is fitted around cards being shown, a second board is dealt. Each one
    // resizes or restyles the table (see useTableScale, useBoardFit); the
    // observers answer after layout, before paint. What the lettering sweeps
    // is remembered, so placing it again is cheap.
    const again = () => {
      if (shown) place();
    };
    const table = cue.closest<HTMLElement>(".poker-table");
    const resized = new ResizeObserver(again);
    const restyled = new MutationObserver(again);
    if (table) {
      resized.observe(table);
      const fitted = [table.closest(".poker-table-wrap"), table, table.querySelector(".table-board"), table.querySelector(".table-board-content")];
      for (const el of fitted) if (el) restyled.observe(el, { attributes: true, attributeFilter: ["style", "class"] });
    }
    return () => {
      cancelAnimationFrame(frame);
      resized.disconnect();
      restyled.disconnect();
    };
  }, [role]);

  return <>
    {under && <div className="table-cue" aria-hidden="true" data-cue={kind} data-layer="under" data-leaving={leaving || undefined}>{under}</div>}
    <div ref={ref} className="table-cue" aria-hidden="true" data-cue={kind} data-role={role} {...attrs}
      data-leaving={leaving || undefined} style={style}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget) onDone();
      }}>
      {loose}
      <div className="cue-art">{children}</div>
    </div>
  </>;
}
