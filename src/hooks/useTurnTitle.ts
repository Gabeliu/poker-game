"use client";

import { useEffect } from "react";
import { useT } from "@/lib/i18n/LanguageProvider";

/**
 * While it's this player's turn and the table is in a background tab, the
 * tab's title blinks "Your turn!", the way online rooms flag a table that
 * needs you. Back on the tab, or once the turn has passed, it's restored.
 */
export function useTurnTitle(isMyTurn: boolean): void {
  const alert = useT().meta.turnTitle;
  useEffect(() => {
    if (!isMyTurn) return;
    const original = document.title;
    let lit = false;
    const tick = () => {
      lit = document.hidden ? !lit : false;
      document.title = lit ? alert : original;
    };
    tick();
    const timer = setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      document.title = original;
    };
  }, [isMyTurn, alert]);
}
