"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { audioManager } from "@/audio/AudioManager";
import { useRegularGate } from "@/components/poker/RegularPickerButton";
import { rememberTable } from "@/hooks/useBackRoom";
import { myUnlocks, useRoomStore } from "@/hooks/useRoomStore";
import { STAGES } from "@/lib/backRoom";
import { canPlay } from "@/lib/entitlements";
import { useT } from "@/lib/i18n/LanguageProvider";
import { getPresentationPrefs } from "@/lib/presentationPrefs";

/** Sits a player down for one of the Back Room's games, from the wall of
 * portraits or straight from the last one. Asks for a Regular first only if
 * there's none saved, or it's the one across the table. */
export function useRunStart(onFail?: () => void) {
  const t = useT();
  const router = useRouter();
  const gate = useRegularGate();
  const [starting, setStarting] = useState(false);

  const begin = (stage: number, name: string) => {
    const { id } = STAGES[stage];
    const go = async () => {
      setStarting(true);
      const res = await useRoomStore.getState().createRoom(name, {}, stage);
      if (!res.ok || !res.roomId) {
        toast.error(!res.ok ? res.error : t.backRoom.failed);
        if (onFail) onFail();
        else setStarting(false);
        return;
      }
      rememberTable(res.roomId);
      audioManager.play("card-deal");
      router.push(`/table/${res.roomId}`);
    };
    const mine = getPresentationPrefs().character;
    if (canPlay(mine, myUnlocks(useRoomStore.getState())) && mine !== id) void go();
    else void gate.ensure(() => void go(), undefined, undefined, id === "house" ? [] : [id]);
  };

  return { begin, starting, picker: gate.picker };
}
