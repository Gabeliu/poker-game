"use client";

import { Component, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Character } from "@/lib/characters";
import { abilityBeat, abilityExit, abilityHold, abilityLength, abilityRest, stretchHold, type AbilityKind, type AbilityPlan, type AbilityVariant } from "@/lib/abilityDirector";
import { LAYOUT_QUERIES, bannerRect, captionFit, findAbilitySpot, spotSizes, type Rect, type Spot, type TableLayout } from "@/lib/abilityPlacement";
import { characterFontVars } from "@/lib/characterFonts";
import { CharacterFx, Lettering } from "./characterMoves";
import { SafeImg } from "../SafeImg";
import { useT } from "@/lib/i18n/LanguageProvider";

export interface AbilityCue {
  key: string;
  playerId: string;
  playerName: string;
  self: boolean;
  character: Character;
  kind: AbilityKind;
  plan: AbilityPlan;
  /** "Raise to 300", "All in 1,250" — what actually happened, in words. */
  caption: string;
  /** Motion Studio only: stretches the performance's clock. */
  timeScale?: number;
}

/** How long after it starts a show may still move rather than go (see the
 * cover check in AbilityShow). */
const SETTLE_MS = 700;

/** Everything a performance must never be drawn over. */
const KEEP_CLEAR = [
  ".player-seat .seat-panel",
  ".player-seat .opponent-cards",
  ".player-seat .seat-bet",
  ".player-seat .seat-badge",
  ".self-seat .self-cards",
  ".self-seat .self-identity",
  ".self-bet",
  ".table-board-content",
  ".community-board",
  ".pot-display",
  ".table-lobby",
  ".spectator-hint",
  "[data-keep-clear]",
].join(",");

/** Avoided when there's a choice, but a phone has too little table to keep
 * clear of these as well: every show there shrank to a stamp. */
const SOFT = ".empty-seat, .table-deck";

/** The board and pot get a wider berth: nothing big ever plays behind them. */
const BOARD = ".table-board-content, .community-board, .pot-display";

export function measureStage(stage: HTMLElement, actorId: string, self: boolean) {
  const s = stage.getBoundingClientRect();
  const rel = (r: DOMRect, pad = 0): Rect => ({
    x: r.left - s.left - pad, y: r.top - s.top - pad, w: r.width + pad * 2, h: r.height + pad * 2,
  });
  const obstacles: Rect[] = [];
  stage.querySelectorAll(KEEP_CLEAR).forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) obstacles.push(rel(r, el.matches(BOARD) ? 14 : 0));
  });
  // Controls that float over the stage from outside it (the phone's drawer
  // buttons, a banner).
  document.querySelectorAll("[data-keep-clear]").forEach((el) => {
    if (stage.contains(el)) return;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.right > s.left && r.left < s.right && r.bottom > s.top && r.top < s.bottom) obstacles.push(rel(r));
  });
  const soft: Rect[] = [];
  stage.querySelectorAll(SOFT).forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) soft.push(rel(r));
  });
  const actorEl = self
    ? stage.querySelector(".self-seat .self-identity")
    : stage.querySelector(`.player-seat[data-player-id="${CSS.escape(actorId)}"] .seat-panel`);
  const feltEl = stage.querySelector(".table-dome-surface");
  return {
    stage: { w: s.width, h: s.height },
    obstacles,
    soft,
    actor: actorEl ? rel(actorEl.getBoundingClientRect()) : null,
    felt: feltEl ? rel(feltEl.getBoundingClientRect()) : null,
  };
}

function tableLayout(): TableLayout {
  const is = (query: string) => window.matchMedia(query).matches;
  return is(LAYOUT_QUERIES.sideways) ? "sideways" : is(LAYOUT_QUERIES.upright) ? "upright" : "wide";
}

/** Where the banner goes right now, relative to its mount in the header. */
function measureBanner(stage: HTMLElement, mount: HTMLElement): Rect | null {
  const table = stage.querySelector<HTMLElement>(".poker-table");
  const header = mount.parentElement;
  const plate = header?.querySelector(".room-title");
  if (!table || !header || !plate) return null;
  const o = mount.getBoundingClientRect();
  const rel = (el: Element): Rect => {
    const r = el.getBoundingClientRect();
    return { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height };
  };
  const controls = [
    ...header.querySelectorAll(":scope > div:last-child > *"),
    ...document.querySelectorAll("[data-keep-clear] > button"),
  ].map(rel).filter((r) => r.w > 0 && r.h > 0);
  return bannerRect({
    layout: tableLayout(),
    plateTop: rel(plate).y,
    visibleTop: -o.top,
    stage: rel(stage),
    table: rel(table),
    scale: parseFloat(getComputedStyle(table).getPropertyValue("--table-scale")) || 1,
    controls,
  });
}

/** How many shows are up on the banner (one may be leaving as the next
 * starts): the room's name plate steps aside while there's any. */
let bannersUp = 0;
function holdBanner(bottom: number): () => void {
  const root = document.documentElement;
  bannersUp++;
  root.dataset.banner = "";
  const toaster = document.querySelector<HTMLElement>("[data-sonner-toaster]");
  const from = toaster ? parseFloat(getComputedStyle(toaster).top) || 0 : 0;
  root.style.setProperty("--banner-push", Math.max(0, Math.round(bottom + 6 - from)) + "px");
  return () => {
    bannersUp = Math.max(0, bannersUp - 1);
    if (bannersUp) return;
    delete root.dataset.banner;
    root.style.removeProperty("--banner-push");
  };
}

/** A fresh spot for the same performance after the table moved, or null. */
function respot(stage: HTMLElement, cue: AbilityCue, from: Placed): Placed | null {
  try {
    const m = measureStage(stage, cue.playerId, cue.self);
    const sizes = spotSizes(m.stage, cue.plan.variant).filter((s) => s.variant === from.variant);
    const spot = findAbilitySpot({ ...m, sizes });
    if (!spot) return null;
    const ax = m.actor ? m.actor.x + m.actor.w / 2 : m.stage.w / 2;
    return { ...from, spot, art: ax < spot.rect.x + spot.rect.w / 2 ? "left" : "right" };
  } catch {
    return null;
  }
}

interface Placed {
  spot: Spot;
  variant: AbilityVariant;
  /** On screen for this long; the choreography is drawn on `beat`. */
  ms: number;
  beat: number;
  /** Which side of the panel the character stands on — the side nearer the
   * actor, so the move reads as coming from their seat. */
  art: "left" | "right";
  /** On the strip over the room's name plate, rather than beside a seat. */
  banner?: HTMLElement;
}

/**
 * One character performance. A win always plays on the banner (bannerRect):
 * the same spot for everyone, whoever won and wherever they sit. So does
 * every move on a phone, where there's no room beside a seat. Elsewhere a
 * move measures the table once and plays in free space beside the acting
 * seat (see findAbilitySpot), or on the banner if there's none. It never
 * takes input (pointer-events: none), covers nothing but the room's name,
 * and removes itself on a timer, so nothing about the hand ever waits on it.
 */
export function AbilityShow({ cue, stage, leaving, onDone: finish }: {
  cue: AbilityCue;
  stage: HTMLElement;
  leaving?: boolean;
  /** Must be stable (it's called with this cue's key). */
  onDone: (key: string) => void;
}) {
  const t = useT();
  const [placed, setPlaced] = useState<Placed | null>(null);
  const key = cue.key;

  useLayoutEffect(() => {
    let spot: Spot | null = null;
    try {
      const m = measureStage(stage, cue.playerId, cue.self);
      const mount = stage.closest(".game-client")?.querySelector<HTMLElement>(".ability-banner") ?? null;
      const onBanner = (): Placed | null => {
        const strip = mount && measureBanner(stage, mount);
        if (!mount || !strip) return null;
        const { variant, ms, beat } = cue.plan;
        // A stamp is a badge, not a panel: centred on the strip.
        const w = variant === "stamp" ? Math.min(170, strip.w) : strip.w, h = variant === "stamp" ? Math.min(56, strip.h) : strip.h;
        return { spot: { rect: { x: strip.x + (strip.w - w) / 2, y: strip.y, w, h }, variant, toward: "down" }, variant, ms, beat, art: "left", banner: mount };
      };
      const always = cue.kind === "win" || tableLayout() !== "wide";
      const strip = always ? onBanner() : null;
      if (strip) {
        spot = strip.spot;
        // Measured once, on mount; a layout effect is the place for it.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setPlaced(strip);
        return;
      }
      spot = findAbilitySpot({ ...m, sizes: spotSizes(m.stage, cue.plan.variant) });
      // Nowhere beside the seat, or only room for a badge: the banner.
      const instead = !always && (!spot || (spot.variant === "stamp" && cue.plan.variant !== "stamp")) ? onBanner() : null;
      if (instead) {
        spot = instead.spot;
        setPlaced(instead);
      } else if (spot) {
        const variant = spot.variant;
        // Squeezed into a smaller size than planned: that size's length.
        const same = variant === cue.plan.variant, scale = cue.timeScale ?? 1;
        const ms = same ? cue.plan.ms : Math.round(abilityLength(cue.kind, variant) * scale);
        const beat = same ? cue.plan.beat : Math.round(abilityBeat(cue.kind, variant) * scale);
        const ax = m.actor ? m.actor.x + m.actor.w / 2 : m.stage.w / 2;
        const art = ax < spot.rect.x + spot.rect.w / 2 ? "left" : "right";
        setPlaced({ spot, variant, ms, beat, art });
      }
    } catch {
      spot = null;
    }
    if (!spot) {
      const id = setTimeout(() => finish(key), 0);
      return () => clearTimeout(id);
    }
    // Only the first measurement matters: a performance never chases the
    // layout around.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The choreography is drawn on the beat clock; stretch its hold so the
  // landed move (and its name) stays up for the whole on-screen time.
  const stretched = useRef(false);
  useLayoutEffect(() => {
    if (!placed || !el.current || stretched.current) return;
    stretched.current = true;
    try {
      const scale = cue.timeScale ?? 1;
      stretchHold(el.current.getAnimations({ subtree: true }), placed.beat, placed.ms, abilityHold(cue.kind, placed.variant), {
        rest: abilityRest(cue.kind, placed.variant) * scale,
        exit: abilityExit(placed.variant) * scale,
      });
    } catch {
      // Unstretched is still a whole performance, just a shorter one.
    }
    // Once, as it mounts: never re-time a performance mid-flight.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placed]);

  // Ends on a timer rather than on animation events, so a throttled
  // background tab or a failed animation can't leave one on screen. The
  // clock starts when the animation really starts (a cold first show can
  // sit pending while its art decodes), but never more than 300ms late.
  const el = useRef<HTMLDivElement>(null);
  const total = leaving ? 110 : placed ? placed.ms + 60 : null;
  useLayoutEffect(() => {
    if (total === null) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let started = false;
    const start = () => {
      if (started) return;
      started = true;
      timer = setTimeout(() => finish(key), total);
    };
    const cap = setTimeout(start, 300);
    const first = leaving ? undefined : el.current?.getAnimations({ subtree: true })[0];
    if (first) first.ready.then(start, start);
    else start();
    return () => {
      started = true;
      clearTimeout(cap);
      clearTimeout(timer);
    };
  }, [total, finish, key, leaving]);

  // The table can still change under a show: your turn arrives and the
  // action controls grow into the stage, your own bet controls fold away, a
  // seat fills. A show never chases the layout — if anything that must stay
  // readable ends up under it, or it no longer fits, it goes at once. The
  // one exception is its first moments: the player who just acted sees
  // their bet controls fold away in the same instant their show starts, and
  // on a phone that moves the whole table. Then it finds a new spot (the
  // same size of performance, still mid-entrance) rather than vanishing.
  //
  // On the banner there's nothing to cover, but opening the bet controls
  // can still shrink the table under it: it draws itself in to match.
  useEffect(() => {
    const mount = placed?.banner;
    if (!mount || leaving) return;
    let frame = 0;
    const check = () => {
      const strip = measureBanner(stage, mount);
      const r = placed.spot.rect;
      if (strip && strip.y + strip.h < r.y + r.h - 1) {
        setPlaced({ ...placed, spot: { ...placed.spot, rect: { ...r, h: strip.y + strip.h - r.y } } });
        return;
      }
      frame = requestAnimationFrame(check);
    };
    frame = requestAnimationFrame(check);
    return () => cancelAnimationFrame(frame);
  }, [placed, leaving, stage]);
  const banner = placed?.banner, bannerBottom = banner ? placed.spot.rect.y + placed.spot.rect.h : 0;
  useLayoutEffect(() => {
    if (banner) return holdBanner(banner.getBoundingClientRect().top + bannerBottom);
    // Once per show: the few pixels it may draw in don't matter here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [banner]);

  const born = useRef(0);
  useEffect(() => {
    if (!placed || placed.banner || leaving) return;
    if (!born.current) born.current = performance.now();
    const r = placed.spot.rect;
    let frame = 0;
    const check = () => {
      try {
        const { obstacles, stage: size } = measureStage(stage, cue.playerId, cue.self);
        // The stage shrank (the action controls grew into it): no room.
        if (r.x + r.w > size.w + 1 || r.y + r.h > size.h + 1) throw new Error("clipped");
        if (obstacles.some((o) => o.x < r.x + r.w && r.x < o.x + o.w && o.y < r.y + r.h && r.y < o.y + o.h)) throw new Error("covered");
      } catch {
        const moved = performance.now() - born.current < SETTLE_MS && respot(stage, cue, placed);
        if (moved) {
          setPlaced(moved);
          return;
        }
        // Hidden this frame, before React gets round to removing it.
        if (el.current) el.current.style.visibility = "hidden";
        finish(key);
        return;
      }
      frame = requestAnimationFrame(check);
    };
    frame = requestAnimationFrame(check);
    return () => cancelAnimationFrame(frame);
  }, [placed, leaving, stage, cue, finish, key]);

  if (!placed) return null;
  const { spot, variant, beat, art } = placed;
  const c = cue.character;
  const move = t.picker.chars[c.id]?.[cue.kind] ?? c[cue.kind];
  const win = cue.kind === "win";
  const style = {
    left: spot.rect.x, top: spot.rect.y, width: spot.rect.w, height: spot.rect.h,
    "--c": c.color, "--d": c.deep, "--dur": beat + "ms", "--dir": art === "left" ? 1 : -1,
  } as CSSProperties;
  const wide = variant !== "stamp" && spot.rect.w / spot.rect.h > 2.4;
  const caption = captionFit(spot.rect, wide, cue.playerName, cue.caption);

  const show = (
    <div
      className={`ability ${characterFontVars}`}
      ref={el}
      data-testid="ability"
      data-char={c.id}
      data-kind={cue.kind}
      data-variant={variant}
      data-shape={wide ? "wide" : undefined}
      data-place={placed.banner ? "banner" : "seat"}
      data-art={art}
      data-leaving={leaving || undefined}
      data-player={cue.playerId}
      style={style}
      aria-hidden="true"
    >
      {variant === "stamp" ? (
        <div className="ab-stamp">
          <ArtImage className="ab-stamp-face" src={`/characters/${c.id}/${win ? "head-win" : "head"}.svg`} />
          <span>
            <Lettering character={c.id} text={move.name} small />
            <small>{cue.caption}</small>
          </span>
        </div>
      ) : (
        <>
          {win && <i className="ab-rays" />}
          <div className="ab-frame"><i className="ab-band" /></div>
          {win && <b className="ab-win-tag">{t.motion.winner}</b>}
          {cue.kind === "ultimate" && variant === "full" && (
            <div className="ab-eyes">
              <ArtImage src={`/characters/${c.id}/eyes.svg`} />
              <b>{t.motion.abilityAllIn}</b>
            </div>
          )}
          <Smears />
          <div className="ab-alive">
            <ArtImage className="ab-art" src={`/characters/${c.id}/${ART[cue.kind]}${art === "right" && c.written?.includes(ART[cue.kind]) ? "-right" : ""}.svg`} />
          </div>
          <CharacterFx character={c.id} kind={cue.kind} variant={variant} />
          <div className="ab-title">
            <Lettering character={c.id} text={move.name} />
            <small data-lines={caption.lines} style={{ "--cap": caption.size + "px" } as CSSProperties}><b>{cue.playerName}</b> <span>{cue.caption}</span></small>
          </div>
        </>
      )}
    </div>
  );
  return placed.banner ? createPortal(show, placed.banner) : show;
}

/** Each kind's pose. */
const ART: Record<AbilityKind, string> = { skill: "skill", ultimate: "allin", win: "win" };

/** Art that fails to load simply isn't drawn — the panel and lettering still play. */
const ArtImage = SafeImg;

/** Hand-drawn speed smears: tapered brush strokes, thick at the leading end. */
function Smears() {
  return (
    <svg className="ab-smears" viewBox="0 0 200 100" preserveAspectRatio="none">
      <path d="M0 34C40 30 92 27 150 26 172 26 188 28 197 31 186 34 168 35 148 36 96 38 44 37 0 34Z" />
      <path d="M8 58C50 54 102 52 142 53 158 53 170 55 176 57 166 60 150 61 134 61 92 62 46 61 8 58Z" />
      <path d="M0 80C36 77 74 75 112 76 126 76 136 78 140 80 132 82 118 83 104 83 70 83 34 82 0 80Z" />
    </svg>
  );
}

/** A performance that throws while rendering is dropped; the table carries on. */
export class AbilityBoundary extends Component<{ children: ReactNode; onError: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
