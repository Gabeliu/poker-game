"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { THROW_ITEMS, THROW_LABELS, repTitle, type ThrowItem } from "@/lib/club";
import { characterById } from "@/lib/characters";
import type { CSSProperties } from "react";
import type { ClientRoomView, PublicPlayer } from "@/lib/types";
import { audioManager } from "@/audio/AudioManager";
import type { SoundEventName } from "@/audio/types";
import { useRoomStore } from "@/hooks/useRoomStore";
import { getPresentationPrefs, usePresentationPrefs } from "@/lib/presentationPrefs";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { SplatArt, ThrowItemArt } from "./ClubArt";
import { SafeImg } from "../SafeImg";

/** A throw or award this much older than the view (server time) is history:
 * it has already played, so a resync or a late joiner doesn't replay it. */
const FRESH_MS = 2_500;

/**
 * What the club puts on one player's avatar, all inside the avatar's own
 * square so it never covers cards, names or chips: things thrown at them
 * (and leaving the thrower's hand), the Rep they just earned, and their
 * night's Rep in the corner. Decorative only.
 */
export function AvatarFx({ room, playerId }: { room: ClientRoomView; playerId: string }) {
  const club = room.club;
  const now = room.serverNow;
  const { showThrows } = usePresentationPrefs();
  const throws = showThrows
    ? (club?.throws ?? []).filter((t) => now - t.at < FRESH_MS && (t.to === playerId || t.from === playerId))
    : [];
  const awards = (club?.awards ?? []).filter((a) => a.playerId === playerId && now - a.at < FRESH_MS);
  const rep = club?.rep[playerId] ?? 0;
  // A Regular reacts to what hits them: a scowl, or a grin.
  const regular = characterById(room.players.find((p) => p.id === playerId)?.character);
  const face = regular?.ready ? ({ "--c": regular.color, "--d": regular.deep } as CSSProperties) : null;

  return (
    <>
      <div className="avatar-fx absolute" aria-hidden>
        {throws.map((t) =>
          t.to === playerId ? (
            <span key={t.id} className={cn("throw-land", `throw-${t.item}`)} data-throw={t.item}>
              <span className="throw-obj"><ThrowItemArt item={t.item} /></span>
              {t.item === "tomato" && <span className="throw-splat"><SplatArt /></span>}
              {t.item === "ice" && <span className="throw-frost" />}
              {face && (
                <span className="throw-face" style={face}>
                  <SafeImg src={`/characters/${regular!.id}/head-${REACTION[t.item]}.svg`} />
                </span>
              )}
            </span>
          ) : (
            <span key={t.id} className="throw-launch"><ThrowItemArt item={t.item} /></span>
          )
        )}
        {awards.map((a) => (
          <span key={a.id} className={cn("rep-pop", a.reason === "Dare done" && "is-dare")} data-testid="rep-pop">
            +{a.amount}★
          </span>
        ))}
      </div>
      {rep > 0 && (
        <span className="seat-rep absolute" data-testid="seat-rep" title={`${rep} Rep tonight · ${repTitle(rep)}`}>
          ★{rep}
        </span>
      )}
    </>
  );
}

const REACTION: Record<ThrowItem, "win" | "lose"> = { tomato: "lose", rose: "win", ice: "lose", fish: "lose", drink: "win" };

/** Tap someone's avatar to throw something at it. */
export function ThrowMenu({ target }: { target: PublicPlayer }) {
  const [open, setOpen] = useState(false);
  const throwAt = useRoomStore((s) => s.throwAt);
  const send = async (item: ThrowItem) => {
    setOpen(false);
    const res = await throwAt(target.id, item);
    if (!res.ok) toast.error(res.error);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="throw-trigger absolute"
          aria-label={`Throw something at ${target.displayName}`}
          data-testid="throw-trigger"
        />
      </PopoverTrigger>
      <PopoverContent side="top" sideOffset={8} className="throw-menu w-auto p-2" data-testid="throw-menu">
        <p className="throw-menu-title">Throw at {target.displayName}</p>
        <div className="throw-menu-items">
          {THROW_ITEMS.map((item) => (
            <button key={item} type="button" onClick={() => void send(item)} data-testid={`throw-${item}`}>
              <ThrowItemArt item={item} />
              <span>{THROW_LABELS[item].name}</span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** What each sounds like landing, and when it lands (table-fun.css: a
 * 0.3s wait, then each item's own moment of impact in its 1.9s). */
const THROW_SOUND: Record<ThrowItem, { sound: SoundEventName; at: number }> = {
  tomato: { sound: "throw-splat", at: 0.76 },
  rose: { sound: "throw-soft", at: 0.95 },
  ice: { sound: "throw-ice", at: 0.76 },
  fish: { sound: "throw-splat", at: 0.76 },
  drink: { sound: "throw-soft", at: 0.87 },
};

/** Each throw and award is heard once, whichever views it arrives in. */
const heard = new Set<string>();

/** The club's sounds: something landing on anyone, Rep for this player, and
 * a dare done by anyone. */
export function useClubSounds(room: ClientRoomView) {
  const club = room.club;
  const me = room.you.playerId;
  const fresh = (at: number) => room.serverNow - at < FRESH_MS;
  const throwKey = (club?.throws ?? []).filter((t) => fresh(t.at) && !heard.has(t.id)).map((t) => t.id).join();
  const awardKey = (club?.awards ?? []).filter((a) => fresh(a.at) && !heard.has(a.id)).map((a) => a.id).join();
  useEffect(() => {
    if (!club) return;
    for (const t of club.throws) {
      if (heard.has(t.id) || !throwKey.includes(t.id)) continue;
      heard.add(t.id);
      if (getPresentationPrefs().showThrows) audioManager.play(THROW_SOUND[t.item].sound, { delaySeconds: THROW_SOUND[t.item].at, gain: 0.8 });
    }
    for (const a of club.awards) {
      if (heard.has(a.id) || !awardKey.includes(a.id)) continue;
      heard.add(a.id);
      if (a.reason === "Dare done") audioManager.play("club-dare", { gain: a.playerId === me ? 1 : 0.6 });
      else if (a.playerId === me) audioManager.play("club-rep");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [throwKey, awardKey]);
}
