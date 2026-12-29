"use client";

import { useCallback, useEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { toast } from "sonner";
import { FIRE_AT, FIRE_OUT_REP, THROW_FLIGHT_MS, THROW_ITEMS, THROW_REPEAT_MS, VIP_THROWS, repTier, vipThrower, type TableThrow, type ThrowItem } from "@/lib/club";
import { useT } from "@/lib/i18n/LanguageProvider";
import { characterById } from "@/lib/characters";
import type { CSSProperties } from "react";
import type { ClientRoomView, PublicPlayer } from "@/lib/types";
import { audioManager } from "@/audio/AudioManager";
import type { SoundEventName } from "@/audio/types";
import type { VipKind } from "@/lib/vip";
import { useRoomStore } from "@/hooks/useRoomStore";
import { useThrowStore } from "@/hooks/useThrowStore";
import { getPresentationPrefs, usePresentationPrefs } from "@/lib/presentationPrefs";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { FlameArt, SplatArt, ThrowItemArt } from "./ClubArt";
import { SafeImg } from "../SafeImg";

/** An award this much older than the view (server time) is history: it has
 * already played, so a resync or a late joiner doesn't replay it. */
const FRESH_MS = 2_500;
const NONE: TableThrow[] = [];
/** Where each throw of a run lands, in turn (% of its own size), so a
 * pile-on covers the picture rather than one spot. */
const SCATTER = [[0, 0], [36, 30], [8, 46], [42, -6], [-6, 24], [24, 12]];

/** Thrown once something earlier in the run had already landed: the Regular
 * under it is pulling a face by now, and just keeps it up. */
const faceHeld = (t: TableThrow) => t.at - t.since >= THROW_FLIGHT_MS + 200;

/**
 * What the club puts on one player's avatar, all inside the avatar's own
 * square so it never covers cards, names or chips: what something thrown at
 * them leaves behind once it lands (the flight itself is TableOverlay's),
 * the Rep they just earned, their night's Rep in one corner, and the flame
 * of whoever keeps winning in another. Decorative only.
 */
export function AvatarFx({ room, playerId }: { room: ClientRoomView; playerId: string }) {
  const t = useT();
  const club = room.club;
  const now = room.serverNow;
  const awards = (club?.awards ?? []).filter((a) => a.playerId === playerId && now - a.at < FRESH_MS);
  const rep = club?.rep[playerId] ?? 0;
  const wins = club?.hot?.playerId === playerId ? club.hot.wins : 0;
  const name = room.players.find((p) => p.id === playerId)?.displayName ?? "";
  const onFire = t.club.onFire(name, wins) + (wins >= FIRE_AT ? ` · ${t.club.fireOut(FIRE_OUT_REP)}` : "");

  return (
    <>
      <div className="avatar-fx absolute" aria-hidden>
        <Landed playerId={playerId} character={room.players.find((p) => p.id === playerId)?.character} />
        {awards.map((a) => (
          <span key={a.id} className={cn("rep-pop", a.reason === "Dare done" && "is-dare")} data-testid="rep-pop">
            +{a.amount}★
          </span>
        ))}
      </div>
      {rep > 0 && (
        <span className="seat-rep absolute" data-testid="seat-rep" title={t.club.repTonight(rep, t.club.titles[repTier(rep)])}>
          ★{rep}
        </span>
      )}
      {/* Two in a row is a spark, three a fire (FIRE_AT). */}
      {wins >= 2 && (
        <span key={wins} className="seat-fire absolute" data-testid="seat-fire" data-lit={wins >= FIRE_AT || undefined} role="img" title={onFire} aria-label={onFire}>
          <FlameArt /><b aria-hidden>{wins}</b>
        </span>
      )}
    </>
  );
}

/** What's been thrown at them. Redrawn on its own as each one arrives. */
function Landed({ playerId, character }: { playerId: string; character: PublicPlayer["character"] }) {
  const { showThrows } = usePresentationPrefs();
  const landed = useThrowStore((s) => s.landed[playerId] ?? NONE);
  const throws = showThrows ? landed : NONE;
  // A Regular reacts to what hits them: a scowl, or a grin. One face for the
  // whole run, not one per tomato.
  const regular = characterById(character);
  const face = regular?.ready ? ({ "--c": (regular.ground ?? regular).color, "--d": (regular.ground ?? regular).deep } as CSSProperties) : null;
  const faceOn = throws.findLast((t) => t.n === 1 || faceHeld(t))?.id;
  const pile = throws.at(-1);
  return (
    <>
      {throws.map((t) => (
        <span
          key={t.id}
          className={cn("throw-land", `throw-${t.item}`)}
          data-throw={t.item}
          style={{ "--ox": `${SCATTER[(t.n - 1) % SCATTER.length][0]}%`, "--oy": `${SCATTER[(t.n - 1) % SCATTER.length][1]}%` } as CSSProperties}
        >
          <span className="throw-obj"><ThrowItemArt item={t.item} /></span>
          {t.item === "tomato" && <span className="throw-splat"><SplatArt /></span>}
          {t.item === "ice" && <span className="throw-frost" />}
          {face && t.id === faceOn && (
            <span className={cn("throw-face", faceHeld(t) && "is-held")} style={face}>
              <SafeImg src={`/characters/${regular!.id}/head-${REACTION[t.item]}.svg`} />
            </span>
          )}
        </span>
      ))}
      {pile && pile.n > 2 && (
        <span key={`${pile.id}-n`} className="throw-count" data-testid="throw-count">×{pile.n}</span>
      )}
    </>
  );
}

const REACTION: Record<ThrowItem, "win" | "lose"> = { tomato: "lose", rose: "win", ice: "lose", fish: "lose", drink: "win", cash: "win", petals: "win" };

/** How long a press is held before it starts repeating. */
const HOLD_AFTER_MS = 300;
/** Never more than this many throws unanswered by the server: on a bad
 * connection they'd all arrive in a lump. */
const MAX_PENDING = 6;

/** Throws on each press, and keeps throwing while it's held. */
function useThrower(throwOnce: (item: ThrowItem) => Promise<boolean>) {
  const hand = useRef<{ timer?: ReturnType<typeof setTimeout>; last: number; pending: number; pointer: boolean }>({ last: 0, pending: 0, pointer: false });
  const stop = useCallback(() => clearTimeout(hand.current.timer), []);
  useEffect(() => {
    // Let go anywhere, or switch away, and it stops.
    const ends = ["pointerup", "pointercancel", "blur"] as const;
    for (const e of ends) window.addEventListener(e, stop);
    return () => {
      for (const e of ends) window.removeEventListener(e, stop);
      stop();
    };
  }, [stop]);

  const toss = async (item: ThrowItem) => {
    const h = hand.current;
    const now = performance.now();
    // Answers lost with a dropped connection never come: start over.
    if (now - h.last > 3_000) h.pending = 0;
    if (h.pending >= MAX_PENDING) return;
    h.last = now;
    h.pending += 1;
    const ok = await throwOnce(item);
    h.pending = Math.max(0, h.pending - 1);
    if (!ok) stop();
  };
  const press = (item: ThrowItem) => {
    stop();
    void toss(item);
    const again = () => {
      hand.current.timer = setTimeout(again, THROW_REPEAT_MS);
      void toss(item);
    };
    hand.current.timer = setTimeout(again, HOLD_AFTER_MS);
  };
  return {
    stop,
    buttonProps: (item: ThrowItem) => ({
      onPointerDown: (e: PointerEvent) => {
        if (e.button !== 0) return;
        hand.current.pointer = true;
        press(item);
      },
      // The keyboard and screen readers only click; a press already threw.
      // (A key held down clicks much faster than a press repeats.)
      onClick: (e: MouseEvent) => {
        const h = hand.current;
        if ((e.detail === 0 || !h.pointer) && performance.now() - h.last >= THROW_REPEAT_MS) void toss(item);
        h.pointer = false;
      },
      // A long press on a phone is a hold, not a menu.
      onContextMenu: (e: MouseEvent) => e.preventDefault(),
    }),
  };
}

/** Tap someone's avatar to throw something at it, as often as you like: the
 * menu stays open until you tap away. G-Money and Cindy each have one more. */
export function ThrowMenu({ target, vip }: { target: PublicPlayer; vip?: VipKind }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const throwAt = useRoomStore((s) => s.throwAt);
  const { stop, buttonProps } = useThrower(async (item) => {
    const res = await throwAt(target.id, item);
    if (!res.ok) {
      setOpen(false);
      toast.error(res.error, { id: "throw" });
    }
    return res.ok;
  });
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (!next) stop();
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className="throw-trigger absolute"
          aria-label={t.club.throwAt(target.displayName)}
          data-testid="throw-trigger"
        />
      </PopoverTrigger>
      <PopoverContent side="top" sideOffset={8} className="throw-menu w-auto p-2" data-testid="throw-menu">
        <p className="throw-menu-title">{t.club.throwMenu(target.displayName)}</p>
        <div className="throw-menu-items">
          {[...THROW_ITEMS, ...(vip ? [VIP_THROWS[vip]] : [])].map((item) => (
            <button key={item} type="button" {...buttonProps(item)} data-testid={`throw-${item}`} data-vip={vipThrower(item) ?? undefined}>
              <ThrowItemArt item={item} />
              <span>{t.club.throws[item]}</span>
            </button>
          ))}
        </div>
        <p className="throw-menu-hint">{t.club.throwHint}</p>
      </PopoverContent>
    </Popover>
  );
}

/** What each sounds like landing. Everything lands as its flight ends
 * (THROW_FLIGHT_MS), on every screen. */
const THROW_SOUND: Record<ThrowItem, SoundEventName> = {
  tomato: "throw-splat",
  rose: "throw-soft",
  ice: "throw-ice",
  fish: "throw-splat",
  drink: "throw-soft",
  cash: "vip-cash",
  petals: "fairy-petals",
};
const LANDS_AT = THROW_FLIGHT_MS / 1000;

/** Each award is heard once, whichever views it arrives in. */
const heard = new Set<string>();

/** The club's sounds: something landing on anyone, Rep for this player, and
 * a dare done by anyone. */
export function useClubSounds(room: ClientRoomView) {
  const club = room.club;
  const me = room.you.playerId;
  const fresh = (at: number) => room.serverNow - at < FRESH_MS;
  const awardKey = (club?.awards ?? []).filter((a) => fresh(a.at) && !heard.has(a.id)).map((a) => a.id).join();
  useEffect(() => useThrowStore.subscribe(({ latest }, before) => {
    if (latest === before.latest || !getPresentationPrefs().showThrows) return;
    for (const t of latest) {
      // A long run settles into the background: fewer whooshes, softer hits,
      // and the till or the strings only now and then.
      const long = t.n > 2;
      if (!long || t.n % 3 === 0) audioManager.play("throw-whoosh", { gain: long ? 0.4 : 0.7 });
      if (!long || !vipThrower(t.item) || t.n % 4 === 0) {
        audioManager.play(THROW_SOUND[t.item], { delaySeconds: LANDS_AT, gain: long ? 0.45 : 0.8 });
      }
    }
  }), []);
  useEffect(() => {
    if (!club) return;
    for (const a of club.awards) {
      if (heard.has(a.id) || !awardKey.includes(a.id)) continue;
      heard.add(a.id);
      if (a.reason === "Dare done") audioManager.play("club-dare", { gain: a.playerId === me ? 1 : 0.6 });
      else if (a.playerId === me) audioManager.play("club-rep");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [awardKey]);
}
