"use client";

import { SafeImg } from "@/components/poker/SafeImg";
import { useProgress } from "@/hooks/useBackRoom";
import { BOSS, STAGES, knowsTell } from "@/lib/backRoom";
import { REGULARS } from "@/lib/characters";
import { useT } from "@/lib/i18n/LanguageProvider";
import type { ClientRoomView } from "@/lib/types";
import { cn } from "@/lib/utils";

/** What you've written down about whoever's across the table (in the side
 * panel, where an ordinary table keeps its Rep). */
export function TellNotes({ room }: { room: ClientRoomView }) {
  const words = useT().backRoom;
  const progress = useProgress();
  // The owner has nothing to write down but this.
  if (room.run && STAGES[room.run.stage] === BOSS) {
    return (
      <div className="tell-notes" data-testid="tell-notes">
        <h3 className="px-1 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">{words.notes}</h3>
        <ul>
          <li className="is-known"><SafeImg src="/characters/tycoon/head.svg" /><span>{words.boss.noTell}</span></li>
        </ul>
      </div>
    );
  }
  const them = room.players.filter((p) => p.bot).flatMap((p) => REGULARS.filter((c) => c.id === p.character).map((c) => ({ p, c })));
  return (
    <div className="tell-notes" data-testid="tell-notes">
      <h3 className="px-1 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">{words.notes}</h3>
      <ul>
        {them.map(({ p, c }) => {
          const known = knowsTell(progress, c.id);
          return (
            <li key={p.id} className={cn(known && "is-known", p.chips <= 0 && p.handStatus !== "all-in" && p.handStatus !== "active" && "is-out")}>
              <SafeImg src={`/characters/${c.id}/head.svg`} />
              <span><b>{c.name}</b> {known ? words.tells[c.id].means : words.notesUnknown}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
