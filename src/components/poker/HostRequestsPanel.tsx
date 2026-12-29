"use client";

import { useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Bell } from "lucide-react";
import type { BuyInRequest as BuyInRequestData, PublicPlayer } from "@/lib/types";
import { BuyInRequest } from "./BuyInRequest";
import { useT } from "@/lib/i18n/LanguageProvider";

interface HostRequestsPanelProps {
  requests: BuyInRequestData[];
  players: PublicPlayer[];
  onResolve: (requestId: string, approve: boolean) => void;
  /** Don't auto-surface the newest request as a floating card (the bell and
   * its list still work) — the corner is taken by something more urgent. */
  hideFloating?: boolean;
}

export function HostRequestsPanel({ requests, players, onResolve, hideFloating }: HostRequestsPanelProps) {
  const t = useT();
  const faceOf = (id: string) => players.find((p) => p.id === id)?.character;
  const pending = requests.filter((r) => r.status === "pending");
  const [dismissedFloating, setDismissedFloating] = useState<Set<string>>(new Set());
  /** The bell's own list is open: it has the same request in it. */
  const [listOpen, setListOpen] = useState(false);

  // Auto-surface the newest pending request as a floating card, independent
  // of the bell popover — the popover stays for browsing/queueing when
  // several requests are pending at once.
  const newest = pending.filter((r) => !dismissedFloating.has(r.id)).at(-1);

  const resolve = (id: string, approve: boolean) => {
    setDismissedFloating((prev) => new Set(prev).add(id));
    onResolve(id, approve);
  };

  return (
    <>
      {newest && !hideFloating && !listOpen && (
        <div className="absolute right-4 top-16 z-50 sm:right-6">
          <BuyInRequest
            playerName={newest.playerDisplayName}
            character={faceOf(newest.playerId)}
            amount={newest.amount}
            type={newest.type}
            deferred={newest.deferredToNextHand}
            onApprove={() => resolve(newest.id, true)}
            onReject={() => resolve(newest.id, false)}
          />
        </div>
      )}

      <Popover open={listOpen} onOpenChange={setListOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            data-testid="host-requests-trigger"
            aria-label={pending.length > 0 ? `${t.host.requests} (${pending.length})` : t.host.requests}
            className="relative text-[var(--text-secondary)] hover:bg-white/8 hover:text-[var(--text-primary)]"
          >
            <Bell className="h-4 w-4" />
            {pending.length > 0 && (
              <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-[1px] bg-[#c42a1f] px-1 text-[10px] font-bold text-white">
                {pending.length}
              </span>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" collisionPadding={8} className="panel-fits w-[min(20rem,calc(100vw-1rem))] p-2">
          <p className="panel-title mx-1.5 mt-1">
            {t.host.requests}
          </p>
          {pending.length === 0 ? (
            <p className="px-2 py-2 text-sm text-[var(--text-primary)]">{t.host.noRequests}</p>
          ) : (
            <div className="flex flex-col gap-2 p-1">
              {pending.map((req) => (
                <div key={req.id} data-testid="buyin-request-row">
                  <BuyInRequest
                    playerName={req.playerDisplayName}
                    character={faceOf(req.playerId)}
                    amount={req.amount}
                    type={req.type}
                    deferred={req.deferredToNextHand}
                    onApprove={() => resolve(req.id, true)}
                    onReject={() => resolve(req.id, false)}
                    className="w-full animate-none"
                  />
                </div>
              ))}
            </div>
          )}
        </PopoverContent>
      </Popover>
    </>
  );
}
