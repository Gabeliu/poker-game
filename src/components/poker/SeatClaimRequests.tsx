"use client";

import { useState } from "react";
import type { ClientRoomView, SeatClaim } from "@/lib/types";
import { canResolveSeatClaim } from "@/lib/seatClaims";
import { useT } from "@/lib/i18n/LanguageProvider";
import { DocumentFlag } from "./DocumentFlag";
import { PlayerAvatar } from "./PlayerAvatar";

/** Ready-made answers for turning a seat request down. The asker is shown
 * whichever one the host picks, so each is written to them directly. */
// Sent in English whatever the host reads, so the asker sees it in theirs
// (see messages.ts); shown to the host from their dictionary.
const REJECTION_REASONS = [
  "I couldn't confirm it's really you — message me first.",
  "That player is still at the table.",
  "Please join under a different name.",
] as const;
const OTHER = "other";
const MAX_REASON_LENGTH = 140;

interface SeatClaimRequestsProps {
  room: ClientRoomView;
  onResolve: (claimId: string, approve: boolean, reason?: string) => void;
}

/**
 * Floating cards for seat requests this viewer can answer: someone without a
 * seat's token (the same player in another browser, they say) asking to be
 * given it. Normally only the host sees these; see `canResolveSeatClaim` for
 * the one case where other players do.
 */
export function SeatClaimRequests({ room, onResolve }: SeatClaimRequestsProps) {
  const mine = (room.seatClaims ?? []).filter((claim) => canResolveSeatClaim(room, room.you.playerId, claim));
  if (mine.length === 0) return null;
  return (
    <div className="seat-claims" data-testid="seat-claims">
      <DocumentFlag name="claiming" />
      {mine.map((claim) => (
        <SeatClaimCard key={claim.id} room={room} claim={claim} onResolve={onResolve} />
      ))}
    </div>
  );
}

function SeatClaimCard({ room, claim, onResolve }: SeatClaimRequestsProps & { claim: SeatClaim }) {
  const t = useT();
  const [rejecting, setRejecting] = useState(false);
  const [choice, setChoice] = useState<string>(REJECTION_REASONS[0]);
  const [custom, setCustom] = useState("");

  const holder = room.players.find((p) => p.id === claim.playerId);
  const holderOnline = holder?.connectionStatus === "connected";
  const isOwnSeat = claim.playerId === room.you.playerId;
  const reason = choice === OTHER ? custom.trim() : choice;

  return (
    <div className="seat-claim-card" data-testid="seat-claim-card" data-claim-name={claim.playerDisplayName} role="group" aria-label={t.seatClaim.cardLabel(claim.playerDisplayName)}>
      <p className="seat-claim-eyebrow">{t.seatClaim.eyebrow}</p>
      {!rejecting ? (
        <>
          <div className="seat-claim-who">
            <PlayerAvatar name={claim.playerDisplayName} size="md" illustrated character={holder?.character} />
            <p className="seat-claim-title">
              {t.seatClaim.says(claim.playerDisplayName, isOwnSeat)}
            </p>
          </div>
          <p className="seat-claim-note" data-testid="seat-claim-status">
            {isOwnSeat
              ? t.seatClaim.ownNote
              : holderOnline
                ? t.seatClaim.holderOnline(claim.playerDisplayName)
                : t.seatClaim.holderOffline(claim.playerDisplayName)}{" "}
            {!isOwnSeat && t.seatClaim.caution}
          </p>
          <div className="seat-claim-actions">
            <button key="reject" type="button" className="seat-claim-reject" data-testid="seat-claim-reject" onClick={() => setRejecting(true)}>
              {t.common.reject}
            </button>
            <button key="approve" type="button" className="seat-claim-approve" data-testid="seat-claim-approve" onClick={() => onResolve(claim.id, true)}>
              {t.common.approve}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="seat-claim-title">{t.seatClaim.tellWhy}</p>
          <div className="seat-claim-reasons" role="radiogroup" aria-label={t.seatClaim.reasonGroup}>
            {[...REJECTION_REASONS, OTHER].map((value) => (
              <label key={value} className="seat-claim-reason">
                <input
                  type="radio"
                  name={`seat-claim-reason-${claim.id}`}
                  value={value}
                  checked={choice === value}
                  onChange={() => setChoice(value)}
                />
                <span>{value === OTHER ? t.seatClaim.other : t.seatClaim.reasons[REJECTION_REASONS.indexOf(value as (typeof REJECTION_REASONS)[number])]}</span>
              </label>
            ))}
            {choice === OTHER && (
              <input
                type="text"
                className="seat-claim-custom"
                data-testid="seat-claim-custom-reason"
                aria-label={t.seatClaim.yourReason}
                placeholder={t.seatClaim.typeReason}
                maxLength={MAX_REASON_LENGTH}
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
                autoFocus
              />
            )}
          </div>
          <div className="seat-claim-actions">
            <button key="back" type="button" className="seat-claim-back" onClick={() => setRejecting(false)}>
              {t.common.back}
            </button>
            <button
              key="reject-confirm"
              type="button"
              className="seat-claim-reject seat-claim-reject-confirm"
              data-testid="seat-claim-reject-confirm"
              disabled={reason.length === 0}
              onClick={() => onResolve(claim.id, false, reason)}
            >
              {t.seatClaim.send}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
