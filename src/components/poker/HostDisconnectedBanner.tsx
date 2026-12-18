"use client";

import { WifiOff } from "lucide-react";
import type { ClientRoomView } from "@/lib/types";
import { useT } from "@/lib/i18n/LanguageProvider";

/**
 * The host is the only one who can approve buy-ins, start hands, or change
 * settings — if they drop, the room effectively stalls with no explanation
 * unless we say so. Shows a persistent banner (not a toast, since the
 * condition can last a while) whenever the current host's socket is down.
 */
export function HostDisconnectedBanner({ room }: { room: ClientRoomView }) {
  const t = useT();
  const host = room.players.find((p) => p.id === room.hostPlayerId);
  if (!host || host.connectionStatus !== "disconnected") return null;

  return (
    <div role="status" data-keep-clear className="host-banner flex items-center gap-2 rounded-full border border-[var(--danger)]/30 bg-[var(--danger)]/10 px-4 py-1.5 text-xs font-medium text-[var(--danger)]">
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      {t.table.hostGone(host.displayName)}
    </div>
  );
}
