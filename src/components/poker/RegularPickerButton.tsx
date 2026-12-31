"use client";

import { useRef, useState, type CSSProperties } from "react";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import { CHARACTERS, characterById, type CharacterId } from "@/lib/characters";
import { canPlay, type Entitlement } from "@/lib/entitlements";
import { getPresentationPrefs, storeCharacter } from "@/lib/presentationPrefs";
import { audioManager } from "@/audio/AudioManager";
import { myUnlocks, useMyUnlocks, useRoomStore } from "@/hooks/useRoomStore";
import { PlayerAvatar } from "./PlayerAvatar";
import { SafeImg } from "./SafeImg";
import { useT } from "@/lib/i18n/LanguageProvider";

// The picker (and the art, fonts and stingers it pulls in) loads only when
// someone opens it — nothing of it is in the table's or home page's first load.
const CharacterPicker = dynamic(() => import("./CharacterPicker").then((m) => m.CharacterPicker), { ssr: false });

/**
 * Opens "Choose your Regular". On the home page it shows the stored pick; at
 * the table it is the player's own chip in the header. It never stands
 * between a player and their turn: when the action comes to them the picker
 * closes itself.
 */
export function RegularPickerButton({ variant, name, current, pending, taken, yourTurn = false, before, onChoose }: {
  variant: "home" | "table";
  /** The player's display name, for the fallback avatar at the table. */
  name?: string;
  current: CharacterId | null;
  pending?: CharacterId | null;
  /** The Regulars other players at the table have, with who has them. */
  taken?: Partial<Record<CharacterId, string>>;
  /** True while the action is on this player. */
  yourTurn?: boolean;
  /** Asked first; the picker only opens on a yes. */
  before?: () => Promise<boolean>;
  onChoose: (id: CharacterId) => void | Promise<unknown>;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const unlocks = useMyUnlocks();
  const earn = useEarn(() => setOpen(false));

  // Sat down without a Regular (the one they'd picked went to someone else
  // a moment before they joined): the picker asks, once, if any are free.
  const unpicked = variant === "table" && !current && !pending &&
    CHARACTERS.some((c) => canPlay(c.id, unlocks) && taken?.[c.id] === undefined);
  const [asked, setAsked] = useState(false);
  if (unpicked && !asked && !yourTurn) {
    setAsked(true);
    setOpen(true);
  }
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The action reaching this player shuts the picker on the spot: the
  // betting controls must never sit under a full-screen overlay.
  const [turnSeen, setTurnSeen] = useState(yourTurn);
  if (yourTurn !== turnSeen) {
    setTurnSeen(yourTurn);
    if (yourTurn && open) setOpen(false);
  }

  const shown = characterById(pending ?? current);
  const label = shown ? t.picker.triggerLabel(shown.name) : t.picker.title;

  return (
    <>
      <button
        type="button"
        className={variant === "home" ? "opening-guide regular-trigger" : "regular-chip"}
        data-testid="regular-trigger"
        aria-label={label}
        title={label}
        style={shown ? ({ "--c": shown.color, "--d": shown.deep, "--ground": (shown.ground ?? shown).color } as CSSProperties) : undefined}
        // Fetch the picker's code on intent, so the first open is instant.
        onPointerEnter={warmPicker}
        onFocus={warmPicker}
        onClick={() => {
          audioManager.play("ui-click", { gain: 0.7 });
          if (before) void before().then((ok) => ok && setOpen(true));
          else setOpen(true);
        }}
      >
        {variant === "home" ? (
          <>
            {shown?.ready
              ? <SafeImg src={`/characters/${shown.id}/head.svg`} />
              : <span className="regular-trigger-blank" aria-hidden />}
            {shown ? shown.name : t.picker.pick}
          </>
        ) : (
          <PlayerAvatar name={name ?? "?"} size="sm" character={pending ?? current} />
        )}
      </button>
      {open && (
        <CharacterPicker
          open
          current={current}
          pending={pending}
          taken={taken}
          unlocks={unlocks}
          onEarn={variant === "home" ? earn : undefined}
          onClose={() => setOpen(false)}
          onChoose={(id) => {
            void Promise.resolve(onChoose(id)).catch(() => {});
            // A beat on "Selected" (and the confirm sting) before it closes.
            if (closeTimer.current) clearTimeout(closeTimer.current);
            closeTimer.current = setTimeout(() => setOpen(false), 380);
          }}
        />
      )}
    </>
  );
}

/** To where the Kraken's won: the Back Room, or if this is it, back to it. */
function useEarn(close: () => void): () => void {
  const router = useRouter(), here = usePathname() === "/back-room";
  return () => {
    close();
    if (!here) router.push("/back-room");
  };
}

function warmPicker() {
  void import("./CharacterPicker").catch(() => {});
}

interface PendingSeat {
  next: () => void;
  dialog?: (open: boolean) => void;
  last: CharacterId | null;
  taken: Partial<Record<CharacterId, string>>;
  unlocks: Entitlement[];
}

/**
 * Nobody sits down without a Regular, and everyone gets to choose again on
 * the way in: `ensure(next)` opens the picker (on the saved pick, if there
 * is one) and carries on once one is confirmed (closing the picker cancels).
 *
 * Asked from inside a modal dialog, pass its setter as `dialog`: a modal
 * blocks everything outside it, picker included, so it steps aside while
 * the picker is up and comes back if the picker is closed without a pick.
 *
 * Joining a table that exists, pass its `roomId`: the Regulars already
 * playing there are looked up first (one per player), and offered only to
 * look at. If every one is taken there's nothing to choose, and the player
 * goes in as themselves. (Or say who's taken outright, as `known`.)
 */
export function useRegularGate() {
  const [pending, setPending] = useState<PendingSeat | null>(null);
  const earn = useEarn(() => setPending(null));
  const ensure = async (next: () => void, dialog?: (open: boolean) => void, roomId?: string, known?: CharacterId[]) => {
    const saved = getPresentationPrefs().character;
    warmPicker();
    const ids = roomId ? await useRoomStore.getState().peekCharacters(roomId) : known;
    const taken: Partial<Record<CharacterId, string>> = Object.fromEntries((ids ?? []).map((id) => [id, ""]));
    const unlocks = myUnlocks();
    if (!CHARACTERS.some((c) => canPlay(c.id, unlocks) && taken[c.id] === undefined)) {
      next();
      return;
    }
    dialog?.(false);
    setPending({ next, dialog, taken, unlocks, last: canPlay(saved, unlocks) ? saved : null });
  };
  const picker = pending ? (
    <CharacterPicker
      open
      current={null}
      last={pending.last}
      taken={pending.taken}
      unlocks={pending.unlocks}
      onEarn={earn}
      onClose={() => { setPending(null); pending.dialog?.(true); }}
      onChoose={(id) => {
        storeCharacter(id);
        // A beat on "Selected" (and the confirm sting), then on to the table.
        setTimeout(() => { setPending(null); pending.next(); }, 380);
      }}
    />
  ) : null;
  return { ensure, picker };
}
