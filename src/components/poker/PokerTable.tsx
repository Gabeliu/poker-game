"use client";

import { useEffect, useRef, useState } from "react";
import type { Card, ClientRoomView, HandResult, SeatNumber } from "@/lib/types";
import { isTopCenterPosition, playerAtSeat, ringSeatPositions } from "@/lib/seatLayout";
import { copyInviteLink } from "@/lib/invite";
import { TableMotion } from "./TableMotion";
import { useBoardFit } from "@/hooks/useBoardFit";
import { useTableScale } from "@/hooks/useTableScale";
import { useRoomStore } from "@/hooks/useRoomStore";
import { PlayerSeat } from "./PlayerSeat";
import { EmptySeat } from "./EmptySeat";
import { CommunityCards } from "./CommunityCards";
import { Pot } from "./Pot";
import { HoleCards } from "./HoleCards";
import { Deck } from "./Deck";
import { Button } from "@/components/ui/button";
import { getEligiblePlayers, getStartHandError } from "@/server/engine/seats";
import { formatChips } from "@/lib/format";
import { summarizeHandResult } from "@/lib/handResultSummary";
import { PlayerAvatar } from "./PlayerAvatar";
import { ChipStack } from "./ChipStack";
import { SeatName } from "./SeatName";
import { RunResultTags } from "./RunResultTags";
import { SeatOdds } from "./SeatOdds";
import { useShownOdds } from "@/hooks/useShownOdds";
import { isSolo } from "@/lib/solo";
import { cn } from "@/lib/utils";
import { useLang, useT } from "@/lib/i18n/LanguageProvider";
import { translateMessage } from "@/lib/i18n/messages";
import { AvatarFx, ThrowMenu, useClubSounds } from "./club/AvatarFx";
import { TableOverlay } from "./club/TableOverlay";
import { shownToTable } from "./club/ClubPanels";
import { Bot, Eye } from "lucide-react";
import { toast } from "sonner";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { AddBotMenu } from "./AddBotMenu";
import { HostPlayerMenu } from "./HostPlayerMenu";
import { LeavingNotice, PlacingBar, SeatAskCard, SeatsEmptied } from "./SeatChanges";
import { useSeatPlacing } from "@/hooks/useSeatPlacing";
import type { BotDifficulty } from "@/lib/bots";
import { FIRE_AT } from "@/lib/club";
import type { CharacterId } from "@/lib/characters";

interface PokerTableProps {
  room: ClientRoomView;
  isHost: boolean;
  onSit: (seat: SeatNumber) => void;
  onStartHand: () => void;
}

export function PokerTable({ room, isHost, onSit, onStartHand }: PokerTableProps) {
  const t = useT();
  const { lang } = useLang();
  const resyncNonce = useRoomStore(s => s.resyncNonce);
  // A focus resync should reset the visual baseline without dismissing a
  // host's open seat dialog. Only remount the cards and transient effects.
  const session = room.id + ":" + resyncNonce;
  const [baseline, setBaseline] = useState({ session, hand: room.hand.handNumber });
  if (baseline.session !== session) setBaseline({ session, hand: room.hand.handNumber });
  const dealing = baseline.session === session && baseline.hand !== room.hand.handNumber;
  const dealKey = session + ":" + room.hand.handNumber;
  const odds = useShownOdds(room);
  useClubSounds(room);
  const addBot = useRoomStore((s) => s.addBot);
  const [lobbyBotOpen, setLobbyBotOpen] = useState(false);
  const seatBot = async (difficulty: BotDifficulty, character: CharacterId | null, seat?: SeatNumber) => {
    const res = await addBot(difficulty, character, seat);
    if (!res.ok) toast.error(res.error);
  };
  const me = room.players.find((p) => p.id === room.you.playerId);
  const mySeat = me?.seat ?? null;

  // The host choosing someone's new seat, on the table itself. It's put
  // away when their turn comes round (one they start during it carries on),
  // when they stop being the host, or when whoever it was for has gone.
  const { playerId: placingId, stop: stopPlacing } = useSeatPlacing();
  const moveSeat = useRoomStore((s) => s.moveSeat);
  const solo = isSolo(room);
  const placing = isHost && !solo
    ? room.players.find((p) => p.id === placingId && !p.leaving && !p.bot?.leaving) : undefined;
  const placingOver = placingId !== null && !placing;
  useEffect(() => {
    if (placingOver) stopPlacing();
  }, [placingOver, stopPlacing]);
  const myTurn = room.hand.activePlayerId === room.you.playerId;
  useEffect(() => {
    if (myTurn) stopPlacing();
  }, [myTurn, stopPlacing]);
  useEffect(() => stopPlacing, [stopPlacing]);
  const place = async (player: { id: string; displayName: string }, seat: SeatNumber) => {
    stopPlacing();
    const res = await moveSeat(player.id, seat);
    if (!res.ok) toast.error(res.error);
    else if (res.how === "asked") toast(t.seats.asked(player.displayName));
    else if (res.how === "queued") toast(t.seats.queued(player.displayName));
  };
  /** An open seat someone's about to have, as far as this player knows. */
  const keptSeat = (seat: SeatNumber): { by: "you" | "other"; label: string } | undefined => {
    if (me && (me.seatAsk === seat || me.movingTo === seat)) return { by: "you", label: me.movingTo === seat ? t.seats.yours : t.seats.thisOne };
    const other = room.players.find((p) => p.movingTo === seat || p.seatAsk === seat);
    return other && { by: "other", label: t.seats.keptFor(other.displayName) };
  };
  const canSit = Boolean(me) && mySeat === null;
  const isOnFire = (id: string) => room.club?.hot?.playerId === id && room.club.hot.wins >= FIRE_AT;
  const handInProgress = room.hand.phase !== "waiting" && room.hand.phase !== "hand-complete";
  const ringSeats = ringSeatPositions(mySeat);
  const topSeatPlayer = ringSeats
    .map(({ seat, position }) => (isTopCenterPosition(position) ? playerAtSeat(room.players, seat) : null))
    .find(Boolean) ?? null;
  const tableRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  // Declared before useBoardFit: the board is fitted inside the scaled table,
  // so the scale has to be in place by the time it measures.
  useTableScale(wrapRef);
  const eligibleCount = getEligiblePlayers(room.players).length;
  const startError = getStartHandError(room.players);
  const waiting = room.hand.phase === "waiting";
  // Anything that changes where another player's seat or cards are drawn —
  // the board is laid out around them, so it has to be measured again.
  const seatObstacleKey = room.players
    .map((p) => `${p.seat}:${p.hasHoleCards ? 1 : 0}${p.holeCardsRevealed ? 1 : 0}${p.handStatus === "folded" ? 1 : 0}`)
    .join("|");
  // What's straight across from the viewer: a player, or — for someone who
  // hasn't sat down yet — a solid "Sit Here" button if that seat is free.
  const topSeatKey = topSeatPlayer?.id ?? (canSit ? "open-seat" : null);
  useBoardFit(tableRef, topSeatKey, waiting, `${session}|${mySeat}|${seatObstacleKey}`);
  const result = room.hand.result;
  const secondResult = room.hand.secondBoard?.result ?? null;
  // Run 2 is dealt and revealed strictly after run 1 finishes — don't show
  // the dual-board layout (or Run 2's board at all) until the server has
  // actually moved on to it (activeRun flips to 2 the instant run 1
  // resolves) or the hand is fully done. Until then this stays a single,
  // fully-focused board on run 1, even though `secondBoard` already exists
  // as an empty placeholder the moment both players agree to run it twice.
  const showDualBoard = Boolean(room.hand.secondBoard) && (room.hand.runout?.activeRun === 2 || !room.hand.runout);
  // A runout waiting on its run's last card (the river slot).
  const lastCardDue = room.hand.runout?.streetsRemaining === 1;
  const winners = result?.winners ?? [];
  const allWinnerIds = new Set([...winners, ...(secondResult?.winners ?? [])].map((w) => w.playerId));
  // Reached showdown (present in revealedHands) but didn't win a share of
  // either board, and the hand is fully resolved — dim distinctly from a
  // fold, which dims immediately rather than only once the hand ends.
  const isLoser = (playerId: string) =>
    room.hand.phase === "hand-complete" &&
    Boolean(result?.revealedHands[playerId]) &&
    !allWinnerIds.has(playerId);

  // Once Run 1 has resolved, every contributor's net result and per-run
  // outcome — the single source of truth both the seats' compact tags and
  // the bottom summary panel read from, so they can never show different
  // winners or different colours for the same run.
  const isRunItTwice = Boolean(room.hand.secondBoard);
  const runResultByPlayerId = new Map(
    result
      ? summarizeHandResult(
          room.players.filter((p) => p.totalCommittedThisHand > 0),
          result,
          secondResult
        ).map((s) => [s.playerId, s] as const)
      : []
  );

  /** The specific board cards that made up a board's winning hand(s), so
   * CommunityCards can outline just those — bestFive includes hole cards
   * too, but CommunityCards only ever matches against its own rendered
   * community cards, so passing the full set through is safe. */
  const highlightForBoard = (boardResult: HandResult | null): Card[] | undefined => {
    if (!boardResult) return undefined;
    const cards: Card[] = [];
    for (const w of boardResult.winners) {
      const best = boardResult.revealedHands[w.playerId]?.bestFive;
      if (best) cards.push(...best);
    }
    return cards.length > 0 ? cards : undefined;
  };

  const winningCards = (id: string) =>
    [result, secondResult].flatMap(board =>
      board?.winners.some(w => w.playerId === id) ? board.revealedHands[id]?.bestFive ?? [] : []
    );

  const badgeFor = (seatNum: number): "D" | "SB" | "BB" | null => {
    if (!handInProgress) return null;
    if (seatNum === room.hand.dealerSeat) return "D";
    if (seatNum === room.hand.smallBlindSeat) return "SB";
    if (seatNum === room.hand.bigBlindSeat) return "BB";
    return null;
  };

  return (
    <div className="poker-table-wrap" ref={wrapRef}>
      <div className="poker-table" ref={tableRef}>
        {/* A printed board: hard coral shadow, cream-and-ink rail, felt (table-club.css). */}
        <div className="table-shadow" aria-hidden />
        <div className="table-dome-rim absolute inset-0" aria-hidden />
        <div className="table-dome-surface absolute inset-[4.5%]">
          <div className={cn("table-board", showDualBoard && "table-board-dual")} data-top-seat={topSeatPlayer ? "" : undefined}>
            {!waiting && <div className="table-board-content" key={session}>
            <Pot
              pots={room.hand.pots}
              bigBlind={room.settings.bigBlind}
              liveTotal={room.players.reduce((s, p) => s + p.totalCommittedThisHand, 0)}
              uncalled={
                room.hand.uncalledBet
                  ? {
                      amount: room.hand.uncalledBet.amount,
                      playerName: room.players.find((p) => p.id === room.hand.uncalledBet!.playerId)?.displayName ?? t.table.aPlayer,
                    }
                  : null
              }
            />
            {showDualBoard && room.hand.secondBoard ? (
              <div className="dual-board" data-boards="2">
                <CommunityCards
                  cards={room.hand.communityCards}
                  label={t.dock.run(1)}
                  highlightCards={highlightForBoard(result)}
                  sweat={lastCardDue && (room.hand.runout?.activeRun ?? 1) === 1}
                  runout={Boolean(room.hand.runout)}
                />
                <CommunityCards
                  cards={room.hand.secondBoard.communityCards}
                  label={t.dock.run(2)}
                  highlightCards={highlightForBoard(secondResult)}
                  sweat={lastCardDue && room.hand.runout?.activeRun === 2}
                  runout={Boolean(room.hand.runout)}
                />
              </div>
            ) : (
              <CommunityCards
                cards={room.hand.communityCards}
                highlightCards={highlightForBoard(result)}
                sweat={lastCardDue}
                runout={Boolean(room.hand.runout)}
                rabbit={room.hand.phase === "hand-complete" && room.club?.rabbit?.handNumber === room.hand.handNumber ? room.club.rabbit.cards : undefined}
              />
            )}
            </div>}
            {waiting && !solo && (
              <div className="table-lobby">
                <span className="room-eyebrow">{t.table.privateTable}</span>
                <h1>{room.settings.roomName}</h1>
                <p className="table-stakes">{formatChips(room.settings.smallBlind)} <span>/</span> {formatChips(room.settings.bigBlind)}</p>
                <span className="room-eyebrow">{t.table.game}</span>
                <div className="seated-count"><span />{t.table.seated(room.players.filter((p) => p.seat !== null).length)}</div>
                {isHost && eligibleCount >= 2 ? (
                  <Button className="room-primary" disabled={Boolean(startError)} aria-describedby="start-hand-status" onClick={onStartHand} data-testid="start-hand-button">{t.table.startHand}</Button>
                ) : (
                  <Button variant="outline" className="table-invite" onClick={() => copyInviteLink(room.id)}>{t.table.copyInvite}</Button>
                )}
                {/* Play now, with or without friends: AI players take open seats. */}
                {isHost && mySeat !== null && room.players.filter((p) => p.seat !== null).length < 8 && (
                  <Popover open={lobbyBotOpen} onOpenChange={setLobbyBotOpen}>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className="table-invite table-add-bot" data-testid="lobby-add-bot"><Bot aria-hidden />{t.bots.add}</Button>
                    </PopoverTrigger>
                    <PopoverContent side="bottom" sideOffset={8} collisionPadding={8} className="throw-menu seat-menu seat-menu-bot w-auto p-2">
                      <AddBotMenu room={room} onPick={(difficulty, character) => { setLobbyBotOpen(false); void seatBot(difficulty, character); }} />
                    </PopoverContent>
                  </Popover>
                )}
                <p id="start-hand-status" className="lobby-hint" role="status">{startError ? translateMessage(startError, lang) : isHost ? t.table.readyHost : t.table.waitingToDeal}</p>
              </div>
            )}
          </div>
          <div className="felt-print" aria-hidden="true"><i /><i /><i /></div>
          <Deck handNumber={room.hand.handNumber} dealing={dealing} className="table-deck absolute left-[68%] top-[20%] opacity-90" />
        </div>

        {ringSeats.map(({ seat, position }) => {
          const player = playerAtSeat(room.players, seat);
          if (player) {
            return (
              <PlayerSeat
                key={seat}
                player={player}
                position={position}
                badge={badgeFor(seat)}
                isActiveTurn={player.id === room.hand.activePlayerId}
                isWinner={allWinnerIds.has(player.id)}
                isLoser={isLoser(player.id)}
                turnDeadline={room.hand.turnDeadline}
                turnTimeLimitSeconds={room.settings.turnTimeLimitSeconds}
                dealKey={dealKey}
                dealing={dealing}
                highlightCards={winningCards(player.id)}
                runResult={runResultByPlayerId.get(player.id) ?? null}
                isRunItTwice={isRunItTwice}
                odds={odds?.[player.id] ?? null}
                onFire={isOnFire(player.id)}
                avatarExtras={<><AvatarFx room={room} playerId={player.id} />{me && <ThrowMenu target={player} vip={me.vip} />}</>}
                nameMenu={isHost && !solo ? (name) => <HostPlayerMenu room={room} player={player} trigger={name} /> : undefined}
              />
            );
          }
          // In the Back Room or at the Academy nobody else is coming.
          if (solo) return null;
          return (
            <EmptySeat
              key={seat}
              position={position}
              canSit={canSit}
              canMove={mySeat !== null}
              moveBlocked={room.status === "in-hand"}
              kept={keptSeat(seat)}
              placing={placing && { name: placing.displayName, onPlace: () => void place(placing, seat) }}
              onSit={() => onSit(seat)}
              canInvite={!canSit}
              onInvite={() => copyInviteLink(room.id)}
              botMenu={isHost && mySeat !== null ? (close) => (
                <AddBotMenu room={room} onPick={(difficulty, character) => { close(); void seatBot(difficulty, character, seat); }} />
              ) : undefined}
            />
          );
        })}

        {!solo && <SeatsEmptied key={"gone" + session} players={room.players} ring={ringSeats} />}
        <TableMotion key={session} room={room} />
        <TableOverlay room={room} />
        {me &&
        (mySeat !== null ? (
          <div className={cn("self-seat", me.id === room.hand.activePlayerId && "seat-active", allWinnerIds.has(me.id) && "seat-winner", isLoser(me.id) && "seat-loser", (me.handStatus === "folded" || me.sittingOut || !me.hasBoughtIn) && "seat-out", showDualBoard && "self-seat-dual-board")} data-vip={me.vip || undefined} data-fire={isOnFire(me.id) || undefined}>
            <div className="self-cards" data-shown={shownToTable(room, me.id) || undefined}>
              <HoleCards key={dealKey} instant={!dealing} highlightCards={winningCards(me.id)} cards={me.holeCards} folded={me.handStatus === "folded"} dark={room.run !== undefined} />
              {/* You showed them: on your screen they looked the same either
                  way, so they tip toward the table and get stamped. */}
              {shownToTable(room, me.id) && (
                <span className="shown-stamp" data-testid="cards-shown-stamp"><Eye aria-hidden />{t.table.shown}</span>
              )}
              {me.handStatus !== "folded" && me.holeCards.length > 0 && (
                <RunResultTags result={runResultByPlayerId.get(me.id) ?? null} isRunItTwice={isRunItTwice} />
              )}
            </div>
            {me.currentBet > 0 && <ChipStack amount={me.currentBet} variant="bet" className="self-bet" />}
            <div className="self-identity">
              <div className="self-avatar relative">
                <PlayerAvatar
                  name={me.displayName}
                  size="sm"
                  illustrated
                  character={me.character}
                  expression={allWinnerIds.has(me.id) ? "win" : isLoser(me.id) ? "lose" : "neutral"}
                  arrives
                />
                <AvatarFx room={room} playerId={me.id} />
              </div>
              <div><SeatName name={me.displayName} suffix={t.table.you} className="self-name" />{odds?.[me.id] != null ? <SeatOdds share={odds[me.id]} className="self-odds" /> : <ChipStack amount={me.chips} />}</div>
              {me.isHost && !solo && <span className="host-label">{t.common.host}</span>}
              {badgeFor(mySeat) && <span className={cn("dealer-puck", badgeFor(mySeat) !== "D" && "blind-puck")}>{badgeFor(mySeat)}</span>}
            </div>
          </div>
        ) : (
          <div className="spectator-hint">
            {t.table.pickSeat(me.displayName)}
          </div>
        ))}
      </div>
      {placing
        ? <PlacingBar player={placing} isSelf={placing.id === me?.id} onStop={stopPlacing} />
        : me && !solo && (me.leaving ? <LeavingNotice /> : <SeatAskCard room={room} me={me} />)}
    </div>
  );
}
