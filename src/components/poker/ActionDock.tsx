"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { exactIfShort, formatChips, shortChips, shortSignedChips } from "@/lib/format";
import { summarizeHandResult } from "@/lib/handResultSummary";
import type { ActionRequest, ClientRoomView, RunItChoice } from "@/lib/types";
import { ACTION_SOUND, PokerActions } from "./PokerActions";
import { getLegalActions } from "@/server/engine/betting";
import { makePreAction, preActionStillValid, resolvePreAction, type PreAction, type PreActionKind } from "@/lib/preAction";
import { audioManager } from "@/audio/AudioManager";
import { useMadeHand } from "@/hooks/useMadeHand";
import { HandGuide } from "./HandGuide";
import { useTurnTitle } from "@/hooks/useTurnTitle";
import { useRoomStore } from "@/hooks/useRoomStore";
import { usePresentationPrefs } from "@/lib/presentationPrefs";
import { PlayingCard } from "./PlayingCard";
import { BuyInDialog } from "./BuyInDialog";
import { LobbyDock } from "./LobbyDock";
import { RunItPrompt } from "./RunItPrompt";
import { getStartHandError } from "@/server/engine/seats";
import { isSolo } from "@/lib/solo";
import { cn } from "@/lib/utils";
import { RabbitHuntButton, RailCalls, ShowCardsButton, isPlayingHand } from "./club/ClubPanels";
import { useLang, useT } from "@/lib/i18n/LanguageProvider";
import { translateHand, translateMessage } from "@/lib/i18n/messages";

interface ActionDockProps {
  room: ClientRoomView;
  isHost: boolean;
  onAction: (action: ActionRequest) => Promise<{ ok: true } | { ok: false; error: string }>;
  onStartHand: () => void;
  onSitOut: (sittingOut: boolean) => void;
  onRequestBuyIn: (amount: number, type: "initial" | "topup") => Promise<{ ok: true } | { ok: false; error: string }>;
  onChooseRunIt: (choice: RunItChoice) => Promise<{ ok: true } | { ok: false; error: string }>;
  /** At the Academy, whatever the coach has to say goes where the keys are. */
  coach?: ReactNode;
}

export function ActionDock({ room, isHost, onAction, onStartHand, onSitOut, onRequestBuyIn, onChooseRunIt, coach }: ActionDockProps) {
  const t = useT();
  const { lang } = useLang();
  const me = room.players.find((p) => p.id === room.you.playerId);
  const isMyTurn = Boolean(me) && room.hand.activePlayerId === me!.id;
  const handOver = room.hand.phase === "waiting" || room.hand.phase === "hand-complete";
  const startError = getStartHandError(room.players);
  const iAmSittingOut = Boolean(me?.sittingOut && me.hasBoughtIn);
  const pendingBuyIn = room.buyInRequests.find((r) => r.playerId === me?.id && r.status === "pending");
  const buyInInProgress = room.status === "in-hand";
  // Chips the host approved while a hand was running: they can't touch a
  // live stack, so they wait here until the next hand starts.
  const queuedChips = me?.pendingChipTopUp ?? 0;
  // Bought in, nothing left, and not simply all-in in the hand being played
  // (where a stack of 0 is normal and may well come back).
  const isBusted =
    Boolean(me?.hasBoughtIn) && me!.chips <= 0 && me!.handStatus !== "active" && me!.handStatus !== "all-in";
  // Out of chips with nothing on the way: this player can't be dealt in
  // again until they buy more, so that has to be the loudest thing on screen.
  // (Not in the Back Room, where it's the end of the game, or at the
  // Academy, where every hand starts with a full stack.)
  const needsChips = isBusted && queuedChips <= 0 && !isSolo(room);
  // Over, or paused by the one person in it: there's no next hand to offer.
  const runOver = room.run?.status === "won" || room.run?.status === "lost";
  const runStopped = runOver || (Boolean(room.run) && iAmSittingOut);
  const madeHand = useMadeHand(room);
  const { showMadeHand } = usePresentationPrefs();

  // Acting in advance (Check/Fold, Call Any...). Only while this player is
  // still to bet in a live street, with someone left to bet against.
  const toCall = me ? Math.max(0, room.hand.currentBetAmount - me.currentBet) : 0;
  const bettingStreet = ["preflop", "flop", "turn", "river"].includes(room.hand.phase);
  const canPreAct =
    Boolean(me) && me!.handStatus === "active" && bettingStreet && !room.hand.runout && !room.hand.runItDecision &&
    room.players.filter((p) => p.handStatus === "active").length >= 2;
  const [chosen, setChosen] = useState<PreAction | null>(null);
  const preAction = chosen && canPreAct && preActionStillValid(chosen, room, toCall) ? chosen : null;
  // When the turn comes round with one queued, it's sent straight away, and
  // the buttons stay hidden for that turn — through the round trip, too, so a
  // quick tap can't send a second action. If it's refused, the buttons come back.
  const turnKey = `${room.hand.handNumber}|${room.hand.phase}|${room.hand.turnDeadline}`;
  const autoAction =
    isMyTurn && me && preAction ? resolvePreAction(preAction, getLegalActions(me, room.hand, room.settings.bigBlind)) : null;
  const [sentTurn, setSentTurn] = useState<string | null>(null);
  // A queued action answers the turn by itself: nothing to call them back for.
  useTurnTitle(isMyTurn && !autoAction && !coach);
  const fired = useRef<string | null>(null);
  useEffect(() => {
    if (!autoAction || fired.current === turnKey) return;
    fired.current = turnKey;
    const consumed = chosen;
    void onAction(autoAction).then((res) => {
      if (res.ok) {
        setSentTurn(turnKey);
        audioManager.play(ACTION_SOUND[autoAction.action]);
      } else toast.error(res.error);
      setChosen((c) => (c === consumed ? null : c));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoAction?.action, turnKey]);

  return (
    <div className="action-dock flex w-full items-end justify-between gap-2 px-1 sm:gap-3">
      <div className="dock-spacer hidden w-24 shrink-0 sm:block sm:w-32" aria-hidden />

      <div className="dock-main flex min-w-0 flex-1 flex-col items-center gap-2">
        {me && needsChips && (
          <div className="bust-callout" data-testid="out-of-chips" role="status">
            <div className="min-w-0">
              <p className="bust-callout-title">{t.dock.outOfChips}</p>
              <p className="bust-callout-body">
                {pendingBuyIn
                  ? t.dock.requestedWaiting(formatChips(pendingBuyIn.amount))
                  : t.dock.buyMoreToPlay}
              </p>
            </div>
            <BuyInDialog
              player={me}
              settings={room.settings}
              pendingRequest={pendingBuyIn}
              handInProgress={buyInInProgress}
              onRequest={onRequestBuyIn}
            >
              <Button
                size="lg"
                disabled={Boolean(pendingBuyIn)}
                data-testid="buyin-trigger"
                className="bust-callout-button bg-[var(--accent-lime)] font-semibold text-[var(--accent-lime-foreground)] hover:bg-[var(--accent-lime)]/90"
              >
                {pendingBuyIn ? t.dock.requested : t.dock.buyMoreChips}
              </Button>
            </BuyInDialog>
          </div>
        )}
        {me?.hasBoughtIn && queuedChips > 0 && (
          <p className="chips-notice" data-testid="chips-next-hand" role="status">
            {t.dock.approvedNextHand(formatChips(queuedChips))}
          </p>
        )}
        {me?.hasBoughtIn && queuedChips <= 0 && pendingBuyIn && buyInInProgress && (
          <p className="chips-notice chips-notice-pending" data-testid="chips-request-next-hand" role="status">
            {t.dock.requestedNextHand(formatChips(pendingBuyIn.amount))}
          </p>
        )}
        {me && !me.hasBoughtIn && Boolean(me.pendingChipTopUp) ? (
          <p className="text-sm font-medium text-[var(--accent-lime)]" data-testid="buyin-approved-next-hand">
            {t.dock.buyInApprovedNextHand(formatChips(me.pendingChipTopUp!))}
          </p>
        ) : me && !me.hasBoughtIn ? (
          <div className="flex flex-col items-center gap-2">
            <p className="text-sm text-[var(--text-secondary)]">
              {pendingBuyIn ? t.dock.stillNeedsApproval : t.dock.buyInToJoin}
            </p>
            <BuyInDialog
              player={me}
              settings={room.settings}
              pendingRequest={pendingBuyIn}
              handInProgress={buyInInProgress}
              onRequest={onRequestBuyIn}
            >
              <Button
                size="lg"
                disabled={Boolean(pendingBuyIn)}
                data-testid="buyin-trigger"
                className="bg-[var(--accent-lime)] text-[var(--accent-lime-foreground)] hover:bg-[var(--accent-lime)]/90 font-semibold px-8 shadow-[0_8px_24px_rgba(0,0,0,0.4)]"
              >
                {pendingBuyIn ? t.dock.buyInRequested : t.dock.buyIn}
              </Button>
            </BuyInDialog>
          </div>
        ) : coach ? coach : room.hand.runItDecision ? (
          <RunItPrompt
            decision={room.hand.runItDecision}
            players={room.players}
            myPlayerId={room.you.playerId}
            onChoose={onChooseRunIt}
          />
        ) : room.hand.runout ? (
          <>
            {room.hand.result && room.hand.secondBoard && !room.hand.secondBoard.result ? (
              <RunOneResultBanner room={room} />
            ) : (
              <p className="text-sm text-[var(--text-secondary)]" data-testid="runout-indicator">
                {room.hand.runout.runs === 2
                  ? t.dock.runningTwice(room.hand.runout.activeRun ?? 1)
                  : t.dock.runningOut}
              </p>
            )}
            {me?.hasBoughtIn && !isPlayingHand(room) && <RailCalls room={room} />}
          </>
        ) : isMyTurn && (autoAction || sentTurn === turnKey) ? (
          <p className="text-sm text-[var(--text-secondary)]" data-testid="preaction-sent">{t.dock.acting}</p>
        ) : isMyTurn ? (
          <PokerActions key={`${room.hand.activePlayerId}-${room.hand.phase}`} room={room} onAction={onAction} />
        ) : (
          <>
            {handOver && (
              <>
                {/* (With nobody to play yet, the invite is on the table itself.) */}
                {room.hand.phase === "waiting" && !isSolo(room) && !needsChips && !iAmSittingOut && <LobbyDock room={room} canInvite={isHost && !startError} />}
                {room.hand.result && <ResultSummary room={room} />}
                <div className="club-after-hand">
                  <ShowCardsButton room={room} />
                  <RabbitHuntButton room={room} />
                </div>
                {runStopped || (isHost && room.hand.phase !== "waiting" && needsChips && startError) ? null : isHost && room.hand.phase !== "waiting" ? (
                  <Button
                    size="lg"
                    disabled={Boolean(startError)}
                    aria-describedby={startError ? "next-hand-status" : undefined}
                    onClick={onStartHand}
                    data-testid="start-hand-button"
                    className="bg-[var(--accent-lime)] text-[var(--accent-lime-foreground)] hover:bg-[var(--accent-lime)]/90 font-semibold px-8 shadow-[0_8px_24px_rgba(0,0,0,0.4)]"
                  >
                    {room.hand.handNumber === 0 ? t.dock.startHand : t.dock.startNextHand}
                  </Button>
                ) : (
                  // (Still to pick a seat: it's them the table is waiting for.)
                  !isHost && !iAmSittingOut && !needsChips && me?.seat !== null && (
                    room.hand.nextHandAt != null ? (
                      <NextHandCountdown at={room.hand.nextHandAt} />
                    ) : (
                      <p className="text-center text-sm text-[var(--text-secondary)]">{t.dock.waitingForHost}</p>
                    )
                  )
                )}
                {isHost && room.hand.nextHandAt != null && <NextHandCountdown at={room.hand.nextHandAt} />}
                {startError && isHost && room.hand.phase !== "waiting" && !needsChips && !runStopped && (
                  <p id="next-hand-status" role="status" className="text-center text-xs text-[var(--text-secondary)]">{translateMessage(startError, lang)}</p>
                )}
              </>
            )}
            {/* Shown whenever the viewer is sitting out — not just between
                hands — so a player who sat out (maybe by mistake) always has
                a way back in. Without this, two players where one sits out
                permanently stalls the table: the host's "Start Hand" stays
                disabled (fewer than 2 eligible) with no way to undo it. */}
            {runOver ? null : iAmSittingOut ? (
              <>
                <div className="flex items-center gap-2">
                  <p className="text-sm text-[var(--text-secondary)]">{!room.run ? t.dock.sittingOut : handOver ? t.backRoom.paused : t.backRoom.pausing}</p>
                  <Button size="sm" variant="outline" onClick={() => onSitOut(false)}>
                    {room.run ? t.backRoom.resume : t.dock.sitBackIn}
                  </Button>
                </div>
                {/* Sitting out is the rail: call the hand being played. */}
                {!handOver && <RailCalls room={room} />}
              </>
            ) : (
              !handOver && (
                <>
                  {canPreAct && (
                    <PreActions
                      toCall={toCall}
                      callAmount={Math.min(toCall, me!.chips)}
                      value={preAction?.kind ?? null}
                      onChange={(kind) => setChosen(kind ? makePreAction(kind, room, toCall) : null)}
                    />
                  )}
                  <WaitingIndicator room={room} onSitOut={onSitOut} isSittable={me?.handStatus === "active"} />
                  {me && !isPlayingHand(room) && <RailCalls room={room} />}
                </>
              )
            )}
          </>
        )}
      </div>

      <div className="dock-stack flex w-20 shrink-0 flex-col items-end gap-1.5 sm:w-32">
        {me?.hasBoughtIn && (
          <>
            <div
              data-testid="your-stack"
              data-your-chips={me.chips}
              data-pending-topup={me.pendingChipTopUp ?? 0}
              className="flex flex-col items-end rounded-xl border border-white/10 bg-black/40 px-2 py-1 backdrop-blur sm:px-3 sm:py-1.5"
            >
              <span className="text-[8px] font-medium uppercase tracking-wider text-[var(--text-secondary)] sm:text-[9px]">
                {t.dock.stack}
              </span>
              <span className="text-sm font-bold tabular-nums text-[var(--text-primary)] sm:text-lg" title={exactIfShort(me.chips)}>
                {shortChips(me.chips)}
              </span>
              {/* Its line is kept even while empty, so the dock (and the
                  table's size) doesn't change as it comes and goes. */}
              {showMadeHand && (
                <HandGuide now={madeHand?.rank}>
                  <button type="button" className="made-hand" disabled={!madeHand} data-testid={madeHand ? "made-hand" : undefined} title={t.ranks.title}>
                    <span aria-live="polite">{madeHand?.text ?? "\u00a0"}</span>
                  </button>
                </HandGuide>
              )}
              {Boolean(me.pendingChipTopUp) && (
                <span className="text-[10px] font-semibold text-[var(--accent-lime)] sm:text-[11px]">
                  {t.dock.nextHandChips(shortChips(me.pendingChipTopUp!))}
                </span>
              )}
            </div>
            {/* The everyday "top up" button. When the player is out of chips
                the big call-out in the middle of the dock takes over instead,
                so there's only ever one buy button on screen. */}
            {!needsChips && !isSolo(room) && (
              <BuyInDialog
                player={me}
                settings={room.settings}
                pendingRequest={pendingBuyIn}
                handInProgress={buyInInProgress}
                onRequest={onRequestBuyIn}
              >
                <Button
                  variant="outline"
                  disabled={Boolean(pendingBuyIn)}
                  data-testid="buyin-trigger"
                  aria-label={pendingBuyIn ? t.dock.chipRequestSent : t.dock.buyMoreChipsLabel}
                  className="buy-chips-button"
                >
                  {!pendingBuyIn && <Plus className="h-3.5 w-3.5 shrink-0" />}
                  {pendingBuyIn ? (pendingBuyIn.deferredToNextHand ? t.dock.sentNextHand : t.dock.requestSent) : t.dock.buyChips}
                </Button>
              </BuyInDialog>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function subscribeToTick(onTick: () => void): () => void {
  const interval = setInterval(onTick, 250);
  return () => clearInterval(interval);
}

/** Auto-deal's countdown to the next hand. Display only: the server deals. */
function NextHandCountdown({ at }: { at: number }) {
  const t = useT();
  const clockOffset = useRoomStore((s) => s.clockOffset);
  const seconds = useSyncExternalStore(
    subscribeToTick,
    () => Math.max(0, Math.ceil((at - clockOffset - Date.now()) / 1000)),
    () => 0
  );
  return (
    <p className="text-center text-sm text-[var(--text-secondary)]" data-testid="next-hand-countdown" role="status">
      {seconds > 0 ? t.dock.nextHandIn(seconds) : t.dock.dealing}
    </p>
  );
}

/** Tick-boxes for acting in advance, the way online rooms lay them out. */
function PreActions({
  toCall,
  callAmount,
  value,
  onChange,
}: {
  toCall: number;
  callAmount: number;
  value: PreActionKind | null;
  onChange: (kind: PreActionKind | null) => void;
}) {
  const t = useT();
  const options: { kind: PreActionKind; label: string }[] =
    toCall === 0
      ? [{ kind: "check-fold", label: t.actions.checkFold }, { kind: "check", label: t.actions.check }, { kind: "call-any", label: t.actions.callAny }]
      : [{ kind: "check-fold", label: t.actions.fold }, { kind: "call", label: t.actions.callAmount(shortChips(callAmount)) }, { kind: "call-any", label: t.actions.callAny }];
  return (
    <div className="pre-actions" role="group" aria-label={t.actions.actInAdvance}>
      {options.map((o) => (
        <button
          key={o.kind}
          type="button"
          data-testid={`preaction-${o.kind}`}
          aria-pressed={value === o.kind}
          onClick={() => onChange(value === o.kind ? null : o.kind)}
        >
          <span className="pre-box" aria-hidden />
          {/* "Check/Fold" may break after its slash in a narrow box. */}
          <span>{o.label.split("/").flatMap((part, i) => (i ? ["/", <wbr key={i} />, part] : [part]))}</span>
        </button>
      ))}
    </div>
  );
}

function WaitingIndicator({
  room,
  onSitOut,
  isSittable,
}: {
  room: ClientRoomView;
  onSitOut: (sittingOut: boolean) => void;
  isSittable: boolean;
}) {
  const t = useT();
  const activePlayer = room.players.find((p) => p.id === room.hand.activePlayerId);
  return (
    <div className="waiting-line flex flex-col items-center gap-1 sm:flex-row sm:gap-2">
      <p className="text-center text-xs text-[var(--text-secondary)] sm:text-sm">
        {activePlayer ? t.dock.waitingFor(activePlayer.displayName) : t.dock.handInProgress}
      </p>
      {isSittable && (
        <Button size="sm" variant="ghost" className="text-xs text-[var(--text-secondary)]" onClick={() => onSitOut(true)}>
          {/* (Nothing's dealt in a Back Room game without its one person.) */}
          {room.run ? t.backRoom.pause : t.dock.sitOutNextHand}
        </Button>
      )}
    </div>
  );
}

/** Shown during the pause after Run 1 resolves but before Run 2 has dealt
 * or evaluated anything — a brief "Run 1 — X wins $Y" beat, distinct from
 * the final combined summary, so the drama of each run lands on its own. */
function RunOneResultBanner({ room }: { room: ClientRoomView }) {
  const t = useT();
  const result = room.hand.result!;
  const wonBy = new Map<string, number>();
  for (const w of result.winners) wonBy.set(w.playerId, (wonBy.get(w.playerId) ?? 0) + w.amount);
  const lines = [...wonBy.entries()].map(([playerId, amount]) => {
    const name = room.players.find((p) => p.id === playerId)?.displayName ?? t.common.someone;
    return t.dock.wins(name, shortChips(amount));
  });

  return (
    <div className="flex flex-col items-center gap-1 text-center" data-testid="run1-result-banner">
      <span className="text-[10px] font-semibold uppercase tracking-[0.15em] text-[var(--text-secondary)]">{t.dock.run(1)}</span>
      <span className="text-sm font-semibold text-[var(--accent-lime)]">{lines.join(" · ")}</span>
    </div>
  );
}

function ResultSummary({ room }: { room: ClientRoomView }) {
  const t = useT();
  const { lang } = useLang();
  const result = room.hand.result!;
  const secondResult = room.hand.secondBoard?.result ?? null;

  // Show everyone who put chips in this hand, winner or not, so a player
  // who lost can see their real loss instead of just disappearing.
  const contributors = room.players.filter((p) => p.totalCommittedThisHand > 0);
  // Winners first, then whoever else showed their cards, then those who
  // folded: with a full table the list can be longer than the space for it
  // (it scrolls), and who won with what is the part nobody should have to
  // scroll for.
  const rank = (s: { playerId: string; netChange: number }) =>
    s.netChange > 0 ? 0 : result.revealedHands[s.playerId] ? 1 : 2;
  const summaries = [...summarizeHandResult(contributors, result, secondResult)].sort((a, b) => rank(a) - rank(b));
  const isRunItTwice = Boolean(secondResult);

  return (
    <div
      data-testid="hand-result-summary"
      className={cn(
        "winner-summary flex flex-wrap items-center justify-center gap-3 rounded-2xl border border-[var(--accent-lime)]/30 bg-black/55 px-5 py-3 text-center shadow-[0_12px_32px_rgba(0,0,0,0.5)] backdrop-blur-xl",
        // Five or more results: smaller rows, so more of them fit at once.
        summaries.length > 4 && "winner-summary-compact",
        isRunItTwice && "winner-summary-runs"
      )}
    >
      {summaries.map((summary) => {
        const player = room.players.find((p) => p.id === summary.playerId)!;
        const netColorClass =
          summary.netChange > 0
            ? "text-[var(--accent-lime)]"
            : summary.netChange < 0
              ? "text-[var(--danger)]"
              : "text-[var(--text-secondary)]";
        return (
          <div key={player.id} data-testid="result-row" data-player-name={player.displayName} data-won={summary.netChange > 0 || undefined} className="flex items-center gap-3 text-left text-sm">
            <div className="flex gap-1" aria-label={t.dock.revealedCards}>
              {result.revealedHands[player.id]?.cards.map((card, i) => <PlayingCard key={i} card={card} size="sm" instant />)}
            </div>
            <div className="flex flex-col gap-0.5">
              {/* Name + net change + scoop badge: the headline for this player. */}
              <p className="flex flex-wrap items-baseline gap-1.5">
                <span className="font-semibold text-[var(--text-primary)]">{player.displayName}</span>
                <span className={cn("font-semibold tabular-nums", netColorClass)} data-net-change={summary.netChange} title={exactIfShort(summary.netChange)}>
                  {shortSignedChips(summary.netChange)}
                </span>
                {summary.scooped && <span className="rounded bg-[var(--room-gold)]/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--room-gold)]">{t.dock.scoop}</span>}
              </p>
              {/* The hand(s) that got them there — one line for a normal hand,
                  one line per run (each independently highlighted only if
                  they actually won that specific run) for run-it-twice. */}
              {!isRunItTwice && summary.run1Description ? (
                <p className="text-xs text-[var(--text-secondary)]">{translateHand(summary.run1Description, lang)}</p>
              ) : null}
              {isRunItTwice && (
                <div className="flex flex-col text-xs text-[var(--text-secondary)]" data-testid="per-run-result">
                  {summary.run1Description && (
                    <p className={summary.wonRun1 ? "text-[var(--accent-lime)]" : undefined}>
                      {t.dock.runLine(1, translateHand(summary.run1Description, lang), summary.wonRun1 && !summary.scooped)}
                    </p>
                  )}
                  {/* Invisible, but keeps the two runs' text unambiguously
                      separated for anything reading this node's raw text. */}
                  <span className="sr-only">·</span>
                  {summary.run2Description && (
                    <p className={summary.wonRun2 ? "text-[var(--accent-lime)]" : undefined}>
                      {t.dock.runLine(2, translateHand(summary.run2Description, lang), summary.wonRun2 && !summary.scooped)}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
