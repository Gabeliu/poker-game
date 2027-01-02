"use client";

import { use, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRoomStore } from "@/hooks/useRoomStore";
import { getStoredDisplayName, getStoredToken, storeDisplayName } from "@/lib/socketClient";
import { RoomControls } from "@/components/poker/RoomControls";
import { PokerTable } from "@/components/poker/PokerTable";
import { ActionDock } from "@/components/poker/ActionDock";
import { ClubBoard } from "@/components/poker/club/ClubPanels";
import { DareTicket, hasMissions } from "@/components/poker/club/MissionTicket";
import { HostDisconnectedBanner } from "@/components/poker/HostDisconnectedBanner";
import { AppShell } from "@/components/poker/AppShell";
import { HandHistoryPanel } from "@/components/poker/HandHistoryPanel";
import { PlayerListPanel } from "@/components/poker/PlayerListPanel";
import { ChatPanel } from "@/components/poker/ChatPanel";
import { LoadingExperience } from "@/components/poker/LoadingExperience";
import { useGameAudio } from "@/hooks/useGameAudio";
import { useMusicMood } from "@/hooks/useAudioSettings";
import { audioManager } from "@/audio/AudioManager";
import type { CharacterId } from "@/lib/characters";
import { SeatClaimRequests } from "@/components/poker/SeatClaimRequests";
import { canResolveSeatClaim } from "@/lib/seatClaims";
import { useRegularGate } from "@/components/poker/RegularPickerButton";
import { DocumentFlag } from "@/components/poker/DocumentFlag";
import { LostSlip } from "@/components/poker/LostSlip";
import { DoorOpen } from "lucide-react";
import "@/components/poker/seat-changes.css";
import { vipOf } from "@/lib/vip";
import { useVipPass } from "@/components/poker/VipPassField";
import { LanguageToggle } from "@/components/poker/LanguageToggle";
import { useLang, useT } from "@/lib/i18n/LanguageProvider";
import { isInChatToo, translateMessage } from "@/lib/i18n/messages";
import { STAGES, bossMusic } from "@/lib/backRoom";
import { GAME_NAME } from "@/lib/brand";
import { enterPressed } from "@/lib/enterKey";
import { roomTint } from "@/components/poker/backroom/StageArt";
import { useRunStart } from "@/components/poker/backroom/useRunStart";

// What the Back Room puts over its table: nothing an ordinary one loads.
const BackRoomLayer = dynamic(() => import("@/components/poker/backroom/BackRoomLayer").then((m) => m.BackRoomLayer), {
  ssr: false,
  loading: () => <div className="fixed inset-0 z-[70] bg-[#0c1113]" />,
});
// G-Money's strategist, and what everyone else is asked about it: only where it's out.
const Strategist = dynamic(() => import("@/components/poker/assist/Strategist"), { ssr: false });
const Reasoning = dynamic(() => import("@/components/poker/assist/Strategist").then((m) => m.Reasoning), { ssr: false });
const PracticeTag = dynamic(() => import("@/components/poker/assist/Strategist").then((m) => m.PracticeTag), { ssr: false });
// The Academy's coach, for the one person who has it.
const AcademyTable = dynamic(() => import("@/components/poker/academy/AcademyTable"), { ssr: false });
const AcademyDock = dynamic(() => import("@/components/poker/academy/AcademyDock"), { ssr: false });
const CoachPanel = dynamic(() => import("@/components/poker/academy/CoachPanel").then((m) => m.CoachPanel), { ssr: false });
const TellNotes = dynamic(() => import("@/components/poker/backroom/TellNotes").then((m) => m.TellNotes), { ssr: false });

export default function TablePage({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId: roomIdParam } = use(params);
  // Room ids are upper-case everywhere else (the server, the stored token
  // key); a hand-typed lower-case link has to mean the same table, or the
  // join succeeds while this page keeps waiting for a room id that never
  // matches and sits on the join form forever.
  const roomId = roomIdParam.toUpperCase();
  const router = useRouter();
  const t = useT();
  const { lang } = useLang();
  const room = useRoomStore((s) => s.room);
  const connected = useRoomStore((s) => s.connected);
  const joinError = useRoomStore((s) => s.joinError);
  const nameTaken = useRoomStore((s) => s.nameTaken);
  const seatClaim = useRoomStore((s) => s.seatClaim);
  const removed = useRoomStore((s) => s.removed);
  const toasts = useRoomStore((s) => s.toasts);
  const dismissToast = useRoomStore((s) => s.dismissToast);
  const {
    initListeners,
    joinRoom,
    tableOpen,
    requestBuyIn,
    resolveBuyIn,
    updateSettings,
    startHand,
    removePlayer,
    transferOwnership,
    sitOut,
    submitAction,
    sendChat,
    takeSeat,
    chooseRunIt,
    leaveRoom,
    leaveSoon,
    cancelLeave,
    requestSeatClaim,
    cancelSeatClaim,
    resolveSeatClaim,
  } = useRoomStore.getState();

  // Seeded empty (not read from localStorage) so the client's first render
  // matches the server-rendered HTML exactly — localStorage isn't available
  // during SSR, and reading it in a useState initializer here caused a
  // hydration mismatch (and a visible flash) for returning players. The
  // real stored values are applied client-side, after mount, below.
  const [displayName, setDisplayName] = useState("");
  const [joining, setJoining] = useState(false);
  // What to show while we aren't at the table yet:
  //  - "checking": nothing is known yet (the server render, and the first
  //    client render before localStorage has been read) — a neutral loading
  //    screen, never the join form;
  //  - "resuming": a saved seat for this room was found and is being reclaimed;
  //  - "form": there's genuinely nothing to resume, so ask for a name;
  //  - "gone": there's no such table, so there's nothing to ask a name for.
  // Starting on the form instead flashed "Join table" at a returning player
  // every time they opened or reloaded the page, before snapping to the table.
  const [entry, setEntry] = useState<"checking" | "resuming" | "form" | "gone">("checking");
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    initListeners();
  }, [initListeners]);

  useEffect(() => {
    const stored = getStoredDisplayName();
    if (stored) setTimeout(() => setDisplayName(stored), 0);
  }, []);

  // Arriving at the table, and going away from it. Leaving by any route —
  // the browser's Back button, a link, not just the header's Leave button —
  // tells the server, so the seat shows as away instead of "connected" and
  // being dealt into hands nobody is there to play. (Closing the tab is
  // covered by the socket disconnecting.)
  useEffect(() => {
    cancelLeave();
    const departing = () => leaveSoon(roomId);
    // Already at this table (we just created it, or came straight back to
    // it) — the store has the live room, so there's nothing to rejoin, and
    // rejoining would announce "… reconnected" to everyone.
    const current = useRoomStore.getState().room;
    if (current && current.id === roomId && current.you.playerId) return departing;
    // Deferred a tick so these land as their own commit rather than
    // synchronously within the effect.
    if (!getStoredToken(roomId)) {
      let here = true;
      void tableOpen(roomId).then((open) => here && setEntry(open ? "form" : "gone"));
      return () => {
        here = false;
        departing();
      };
    }
    setTimeout(() => setEntry("resuming"), 0);
    // Only a failure falls back to the form (where the reason is shown). On
    // success the loading screen stays up for the beat between the server's
    // "ok" and the room snapshot that follows it.
    void joinRoom(roomId, getStoredDisplayName() || "Player").then((res) => {
      if (!res.ok) setEntry("form");
    });
    return departing;
  }, [roomId, joinRoom, tableOpen, leaveSoon, cancelLeave]);

  useEffect(() => {
    for (const item of toasts) {
      // The server speaks English; each player reads it in their own language.
      const message = translateMessage(item.message, lang);
      if (item.variant === "error") toast.error(message);
      else if (item.variant === "success") toast.success(message);
      else toast(message, { className: isInChatToo(item.message) ? "in-chat-too" : undefined });
      dismissToast(item.id);
    }
  }, [toasts, dismissToast, lang]);

  const isJoined = room && room.id === roomId && room.you.playerId;
  // Once at the table, anything that takes us back out of it (the host
  // removing us, the table closing) should land on the join form with its
  // explanation — not on a loading screen that would never resolve.
  if (isJoined && entry !== "form") setEntry("form");
  if (isJoined && joining) setJoining(false);

  useGameAudio(isJoined ? room : null);
  useMusicMood(isJoined ? (bossMusic(room.run) ?? "table") : "home");
  // The Regulars sitting here: their stingers are fetched ahead of their
  // first move (a few small files), so a raise never waits on the network.
  const castKey = isJoined
    ? [...new Set(room.players.flatMap((p) => (p.character ? [p.character] : [])))].sort().join(",")
    : "";
  useEffect(() => {
    if (castKey) audioManager.preloadCharacters(castKey.split(",") as CharacterId[]);
  }, [castKey]);

  const gate = useRegularGate();
  const vipPass = useVipPass(displayName, "grid gap-1.5 mb-4");
  const handleJoin = async () => {
    if (!displayName.trim() || vipPass.checking) return;
    if (!(await vipPass.check())) return;
    void gate.ensure(() => void joinAsSelf(), undefined, roomId);
  };
  const joinAsSelf = async () => {
    const name = displayName.trim();
    if (!name) return;
    setJoining(true);
    storeDisplayName(name);
    const res = await joinRoom(roomId, name);
    // On success the overlay stays until the room snapshot lands (cleared
    // above), so the form never flashes back in between.
    if (!res.ok) {
      setJoining(false);
      // A taken name gets its own explanation and next step on the form.
      if (res.code !== "name-taken") toast.error(res.error);
    }
  };

  // "That taken name is me" — offered only for the exact name just refused.
  const canAskForSeat =
    nameTaken !== null && nameTaken.toLowerCase() === displayName.trim().toLowerCase() && seatClaim.status === "idle";
  const [askingForSeat, setAskingForSeat] = useState(false);
  const handleAskForSeat = async () => {
    setAskingForSeat(true);
    await requestSeatClaim(roomId, displayName.trim());
    setAskingForSeat(false);
  };

  const leaveNow = () => {
    const at = useRoomStore.getState().room;
    setLeaving(true);
    leaveRoom();
    router.push(at?.run ? "/back-room" : at?.academy ? "/academy" : "/");
  };
  // At the Academy, how it went comes first.
  const [closing, setClosing] = useState(false);
  const handleLeave = () => {
    const table = useRoomStore.getState().room?.academy;
    if (table && (table.hands > 1 || table.decided.length)) setClosing(true);
    else leaveNow();
  };
  // From one Back Room game to the next: another table, without going by the wall.
  const nextRun = useRunStart(() => router.push("/back-room"));

  if (!isJoined && !leaving && !nextRun.starting && (entry === "gone" || (entry === "form" && joinError === "Room not found."))) {
    return <LostSlip testId="table-gone" title={t.entry.goneTitle} line={t.entry.tableGone} />;
  }

  if (leaving || nextRun.starting || (!isJoined && entry !== "form")) {
    return (
      <main className="ambient-page-bg min-h-screen" data-testid="table-entry-loading">
        <LoadingExperience
          show
          text={leaving ? t.entry.leaving : nextRun.starting ? t.backRoom.dealing : entry === "resuming" ? t.entry.reconnecting : t.entry.finding}
        />
      </main>
    );
  }

  if (!isJoined) {
    return (
      <main className="invite-entry">
        {gate.picker}
        <LanguageToggle />
        <LoadingExperience show={joining || seatClaim.status === "approved"} text={t.entry.takingSeat} />
        <div className="table-wordmark" role="img" aria-label={GAME_NAME} />

        <div className="opening-dialog entry-slip">
          <DocumentFlag name="opening" />
          {removed?.roomId === roomId && (
            <div role="alert" className="removed-note" data-testid="removed-note">
              <DoorOpen aria-hidden />
              <div>
                <strong>{t.seats.removedTitle}</strong>
                <p>{translateMessage(removed.reason, lang)}</p>
              </div>
            </div>
          )}
          <h1 className="mb-2">{t.common.joinTable}</h1>
          <p className="mb-4">
            {t.common.roomCode}{" "}
            <strong className="room-code-value">{roomId}</strong>
          </p>

          {joinError && seatClaim.status !== "pending" && (
            <p role="alert" className="mb-3 rounded-md bg-[var(--danger)]/10 px-3 py-2 text-center text-sm text-[var(--danger)]">
              {translateMessage(joinError, lang)}
            </p>
          )}

          {/* The host said no: their reason, in their words. */}
          {seatClaim.status === "rejected" && (
            <div role="alert" data-testid="seat-claim-rejected" className="mb-3 rounded-md bg-[var(--danger)]/10 px-3 py-2 text-center text-sm text-[var(--danger)]">
              <p className="font-semibold">{t.entry.rejected(seatClaim.name)}</p>
              <p className="mt-0.5">{t.club.quote(translateMessage(seatClaim.reason, lang))}</p>
            </div>
          )}

          {/* That name is taken — possibly by this very person, in another
              browser. They can ask the host to hand the seat over. */}
          {canAskForSeat && (
            <div data-testid="seat-claim-offer" className="mb-4 rounded-xl border border-[var(--accent-lime)]/30 bg-[var(--accent-lime)]/8 px-3 py-3 text-center">
              <p className="text-sm font-semibold text-[var(--text-primary)]">{t.entry.isThatYou}</p>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{t.entry.joinedAs(nameTaken ?? "")}</p>
              <Button
                variant="outline"
                className="mt-2.5 w-full border-[var(--accent-lime)]/50 text-[var(--accent-lime)] hover:bg-[var(--accent-lime)]/10 hover:text-[var(--accent-lime)]"
                disabled={askingForSeat || !connected}
                data-testid="seat-claim-request"
                onClick={handleAskForSeat}
              >
                {t.entry.askSeat}
              </Button>
              <p className="mt-2 text-[11px] text-[var(--text-secondary)]">{t.entry.notYou}</p>
            </div>
          )}

          {seatClaim.status === "pending" ? (
            <div data-testid="seat-claim-pending" role="status" className="rounded-xl border border-white/10 bg-black/25 px-4 py-5 text-center">
              <span className="mx-auto mb-3 block h-5 w-5 animate-spin rounded-full border-2 border-[var(--accent-lime)]/30 border-t-[var(--accent-lime)]" aria-hidden />
              <p className="text-sm font-semibold text-[var(--text-primary)]">{t.entry.asked(seatClaim.name)}</p>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">{t.entry.waitingAnswer}</p>
              <Button variant="ghost" size="sm" className="mt-3 text-[var(--text-secondary)]" data-testid="seat-claim-cancel" onClick={() => cancelSeatClaim(roomId)}>
                {t.entry.cancelRequest}
              </Button>
            </div>
          ) : (
          <>
          <div className="grid gap-1.5 mb-4">
            <Label htmlFor="name">{t.common.displayName}</Label>
            <Input
              id="name"
              value={displayName}
              data-vip={vipOf(displayName) ?? undefined}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder={t.common.namePlaceholder}
              maxLength={24}
              autoFocus
              onKeyDown={(e) => enterPressed(e) && handleJoin()}
            />
          </div>
          {vipPass.field}

          <button
            className="opening-action"
            disabled={!displayName.trim() || joining || vipPass.checking || !connected}
            data-testid="table-join-submit"
            onClick={handleJoin}
          >
            {connected ? t.entry.join : t.entry.connecting}
          </button>
          </>
          )}

          <button
            className="mt-3 w-full text-center text-sm font-semibold underline underline-offset-4"
            onClick={() => router.push("/")}
          >
            {t.entry.backHome}
          </button>
        </div>
      </main>
    );
  }

  const isHost = room.hostPlayerId === room.you.playerId;
  const { run } = room, Dock = room.academy ? AcademyDock : ActionDock;
  // One floating card at a time in that corner: a seat request waits on a
  // person who can't do anything else meanwhile, so it goes first (buy-in
  // requests stay reachable from the bell).
  const hasSeatClaimToAnswer = (room.seatClaims ?? []).some((claim) => canResolveSeatClaim(room, room.you.playerId, claim));

  const handleSit = async (seat: Parameters<typeof takeSeat>[0]) => {
    const res = await takeSeat(seat);
    if (!res.ok) toast.error(res.error);
  };

  return (
    <main className="ambient-page-bg game-page">
      {nextRun.picker}
      {run && (
        <BackRoomLayer
          room={room}
          run={run}
          onDeal={startHand}
          onLeave={handleLeave}
          onPlay={(stage) => nextRun.begin(stage, room.players.find((p) => p.id === room.you.playerId)?.displayName ?? "Player")}
        />
      )}
      <div className="game-client">
        <DocumentFlag name="game" />
        <RoomControls
          room={room}
          isHost={isHost}
          onResolveBuyIn={resolveBuyIn}
          onUpdateSettings={updateSettings}
          onRemovePlayer={removePlayer}
          onTransferOwnership={transferOwnership}
          onLeave={handleLeave}
          hideFloatingRequests={hasSeatClaimToAnswer}
        />
        <SeatClaimRequests
          room={room}
          onResolve={async (claimId, approve, reason) => {
            const res = await resolveSeatClaim(claimId, approve, reason);
            if (!res.ok) toast.error(res.error);
          }}
        />

        <AppShell
          quietRight={Boolean(room.academy)}
          left={
            <>
              {room.academy && <CoachPanel room={room} />}
              {room.assist?.by === room.you.playerId && <Reasoning room={room} />}
              <HandHistoryPanel entries={room.you.handHistory} />
              <PlayerListPanel players={room.players} meId={room.you.playerId} handInProgress={room.status === "in-hand"} bigBlind={room.settings.bigBlind} />
              {run ? <TellNotes room={room} /> : !room.academy && <ClubBoard room={room} />}
            </>
          }
          right={<ChatPanel messages={room.chatMessages} meId={room.you.playerId} onSend={sendChat} players={room.players} />}
          newest={room.chatMessages.findLast((m) => m.type === "chat" && m.playerId !== room.you.playerId)?.id ?? null}
        >
          {/* The Back Room takes on the colour of whoever's in it. */}
          <div className="table-stage" data-hand={room.status === "in-hand" || undefined} data-mission={hasMissions(room) || undefined} data-rule={run ? STAGES[run.stage].rule : undefined} data-final={run?.cases === 0 || undefined} style={run ? roomTint(STAGES[run.stage].id) : undefined}>
            {/* Cut-paper blocks and giant printed suits around the table. */}
            <div className="stage-decor" aria-hidden>
              <b /><b /><i /><i />
            </div>
            <HostDisconnectedBanner room={room} />
            <DareTicket room={room} />
            {room.assist?.open && <PracticeTag room={room} />}
            {room.academy && <AcademyTable room={room} leaving={closing} onStay={() => setClosing(false)} onLeave={leaveNow} />}
            <PokerTable room={room} isHost={isHost} onSit={handleSit} onStartHand={startHand} />
          </div>

          <div data-keep-clear className={`action-area${room.hand.activePlayerId === room.you.playerId ? " action-area-my-turn" : ""}`} data-untimed={!!room.academy || undefined}>
            {room.assist?.by === room.you.playerId && <Strategist room={room} />}
            <Dock
              room={room}
              isHost={isHost}
              onAction={submitAction}
              onStartHand={startHand}
              onSitOut={sitOut}
              onRequestBuyIn={requestBuyIn}
              onChooseRunIt={chooseRunIt}
            />
          </div>
        </AppShell>
      </div>
    </main>
  );
}
