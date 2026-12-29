"use client";

import { useEffect, useState } from "react";
import { UserPlus } from "lucide-react";
import type { ClientRoomView } from "@/lib/types";
import { inviteFriends } from "@/lib/invite";
import { useT } from "@/lib/i18n/LanguageProvider";
import { PlayerAvatar } from "./PlayerAvatar";

const TIP_MS = 7_000;

/** Before the first hand there's nothing to decide, so your Regular fills you
 * in on what goes on at this table, a thing at a time, over the key that asks
 * friends to it. */
export function LobbyDock({ room, canInvite }: { room: ClientRoomView; canInvite: boolean }) {
  const t = useT();
  const me = room.players.find((p) => p.id === room.you.playerId);
  const [at, setAt] = useState(0);
  useEffect(() => {
    const next = setInterval(() => setAt((n) => n + 1), TIP_MS);
    return () => clearInterval(next);
  }, []);
  if (!me) return null;
  const tip = at % t.lobbyTips.length;

  return (
    <div className="lobby-dock" data-testid="lobby-dock">
      <div className="lobby-tip" onClick={() => setAt((n) => n + 1)}>
        <PlayerAvatar name={me.displayName} size="sm" illustrated character={me.character} />
        {/* Every tip is laid out, one shown: the longest sets the height, so
            the table above never changes size as they go by. */}
        <p data-testid="lobby-tip">
          {t.lobbyTips.map((line, i) => <span key={i} data-on={i === tip || undefined} aria-hidden={i !== tip}>{line}</span>)}
        </p>
      </div>
      {canInvite && (
        <button type="button" className="lobby-invite" data-testid="lobby-invite" onClick={() => void inviteFriends(room.id, room.settings.roomName)}>
          <UserPlus aria-hidden />{t.invite.bring}
        </button>
      )}
    </div>
  );
}
