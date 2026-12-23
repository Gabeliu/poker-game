import type { Server } from "socket.io";
import type { ClientToServerEvents, InterServerEvents, ServerToClientEvents, SocketData } from "@/lib/events";
import { isRegular, regularOf, whoPlays } from "@/lib/characters";
import type { ActionRequest, Card, ClientRoomView, RoomState, RunItChoice } from "@/lib/types";
import { buildClientView } from "@/server/services/roomService";
import { roomStore } from "@/server/services/roomStore";
import { postSystemMessage } from "@/server/services/chatService";
import { chooseRunIt, submitAction } from "@/server/engine/handEngine";
import { getLegalActions } from "@/server/engine/betting";
import { PERSONALITIES, SKILL } from "@/server/ai/personalities";
import { decideAction, decideRunIt } from "@/server/ai/decide";
import { forgetTable, observeTable, tableNotes } from "@/server/ai/observer";
import { forgetBotDepartures, nextBotDeparture } from "@/server/ai/botService";
import { moodedPersonality } from "@/server/ai/moods";
import { forgetAssist } from "@/server/services/assistant";
import { backRoomSelf, slips } from "@/server/ai/tells";
import { spotFrom, type Spot } from "@/server/ai/solver/spot";
import { forgetThoughts, think, wakeSolver } from "@/server/ai/solver/thinker";
import { BOSS_LIMITS, bossPause, offhand, playAdvice } from "@/server/ai/tycoon";
import { Deck } from "@/server/engine/deck";
import { generateRequestId } from "@/server/utils/ids";
import { broadcastRoomState, scheduleHandFlowTimer, scheduleTurnTimer, watchBroadcasts } from "./broadcast";
import { forgetTalk, syncTalk } from "./regularsTalk";

type AppServer = Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;

/**
 * Plays the AI players' turns. It sees every broadcast of a table that has
 * AI players (via watchBroadcasts), and when it's one of theirs to act it
 * decides — from that player's own view of the table, the same one a person
 * in the seat would be sent — and after a person-like pause submits the
 * action through the hand engine's own submitAction, then does exactly what
 * the action:submit handler does after a click: broadcast, turn timer, and
 * the all-in reveal timer. So everything a person's action sets off (their
 * Regular's move and sound, the all-in face-off, run it twice, the
 * showdown) an AI player's does too.
 *
 * One pending move per table, keyed to the exact turn it was decided for
 * (hand, street, player and that turn's deadline): if anything moved the
 * game on first, the move is dropped rather than played into a different
 * spot, so an AI player can never act twice or out of turn. Should it fail
 * to act at all, the table's ordinary turn timer still checks or folds it,
 * as it would anyone. Tables without AI players are never touched.
 *
 * The Back Room's boss works its moves out on another thread (solver/), so
 * its answer comes a little later. What it would do off the cuff is ready
 * before that: a slow or missing answer costs it quality, never the table
 * time.
 */

/** Shortest and longest pause before an AI player acts (ms). */
const MIN_THINK_MS = 450;
const MAX_THINK_MS = 6_000;
/** Always this much of the turn clock left when it acts. */
const CLOCK_MARGIN_MS = 1_500;
/** Extra at the start of a street, while its cards are dealt on screen. */
const NEW_HAND_PAUSE_MS = 1_000;
const NEW_STREET_PAUSE_MS = 700;
/** After someone's bet, raise or all-in, a beat to take it in before
 * answering (their Regular's move is playing). A fold of junk comes sooner. */
const AFTER_SHOW_MS = 1_200;
const AFTER_SHOW_QUICK_MS = 650;
/** A Regular whose tell slips out (the Back Room) does it this long before
 * it acts, and never acts sooner than it takes to be noticed. */
const TELL_LEAD_MS = 1_000;
const TELL_THINK_MS = 1_500;
/** How long the boss waits for its own answer before it goes with its gut. */
const BOSS_PATIENCE_MS = 5_000;
/** With no person left in the hand to play against, only AI players, the
 * rest of it goes this much quicker: whoever's at the table is waiting on
 * the next deal, not reading anyone. */
const WATCHING_PACE = 0.6;

export interface PaceInput {
  /** The bot's own think time for this decision (BotDecision.thinkMs). */
  thinkMs: number;
  /** BotDecision.effort: 0 obvious, 1 a hard call. */
  effort: number;
  /** First to act on this street (its cards are still being dealt). */
  firstOnStreet: boolean;
  preflop: boolean;
  /** The last action was a bet, raise or all-in. */
  afterShow: boolean;
  /** Time left on the turn clock (ms). */
  timeLeftMs: number;
  /** No person is still in the hand (they've all folded, or weren't dealt in). */
  watching: boolean;
}

/** When an AI player acts, from its think time and what's on screen. */
export function paceMove(input: PaceInput, random: () => number): number {
  let delay = input.thinkMs * (input.watching ? WATCHING_PACE : 1);
  if (input.firstOnStreet) delay += input.preflop ? NEW_HAND_PAUSE_MS : NEW_STREET_PAUSE_MS;
  if (input.afterShow) {
    const beat = input.effort === 0 ? AFTER_SHOW_QUICK_MS : AFTER_SHOW_MS;
    delay = Math.max(delay, (beat + random() * 400) * (input.watching ? 0.8 : 1));
  }
  return clampDelay(delay, input.timeLeftMs);
}

interface Pending {
  key: string;
  timer: ReturnType<typeof setTimeout>;
}

const pending = new Map<string, Pending>();
const departures = new Map<string, { at: number; timer: ReturnType<typeof setTimeout> }>();
const tablesWithBots = new Set<string>();
/** Tables with someone at them the solver thinks for. */
const solverTables = new Set<string>();

let started = false;
/** Hooks the driver into every table broadcast. Safe to call more than once. */
export function startBotDriver(): void {
  if (started) return;
  started = true;
  watchBroadcasts(syncBots);
}

function disarm(roomId: string): void {
  const p = pending.get(roomId);
  if (p) clearTimeout(p.timer);
  pending.delete(roomId);
}

/** Tables with AI players right now, and how many AI players are seated
 * at them (for the owner's page). */
export function botTablesNow(): { tables: number; players: number } {
  let tables = 0;
  let players = 0;
  for (const roomId of tablesWithBots) {
    const seated = roomStore.get(roomId)?.players.filter((p) => p.bot).length ?? 0;
    if (!seated) continue;
    tables++;
    players += seated;
  }
  return { tables, players };
}

/** Everything the driver keeps for a table, dropped. */
export function forgetBots(roomId: string): void {
  disarm(roomId);
  const d = departures.get(roomId);
  if (d) clearTimeout(d.timer);
  departures.delete(roomId);
  tablesWithBots.delete(roomId);
  if (solverTables.delete(roomId)) forgetThoughts(roomId);
  forgetAssist(roomId);
  forgetTable(roomId);
  forgetTalk(roomId);
  forgetBotDepartures(roomId);
}

/** Which AI player's turn it is right now, and a key unique to that turn. */
function turnOf(room: RoomState): { botId: string; key: string; kind: "action" | "runit" } | null {
  const { hand } = room;
  const decision = hand.runItDecision;
  if (decision) {
    const bot = room.players.find(
      (p) => p.bot && decision.eligiblePlayerIds.includes(p.id) && !decision.choices[p.id]
    );
    return bot ? { botId: bot.id, key: `runit:${hand.handNumber}:${bot.id}:${decision.deadline}`, kind: "runit" } : null;
  }
  if (room.status !== "in-hand" || !hand.activePlayerId || hand.turnDeadline == null) return null;
  const bot = room.players.find((p) => p.id === hand.activePlayerId && p.bot);
  if (!bot) return null;
  return { botId: bot.id, key: `turn:${hand.handNumber}:${hand.phase}:${bot.id}:${hand.turnDeadline}`, kind: "action" };
}

/** Runs on every broadcast of every table (see startBotDriver). */
export function syncBots(io: AppServer, roomId: string): void {
  const room = roomStore.get(roomId);
  if (!room) {
    if (tablesWithBots.has(roomId)) forgetBots(roomId);
    return;
  }
  const bots = room.players.some((p) => p.bot);
  // (G-Money's strategist watches a table without AI players too, while it's on.)
  if (!bots && !room.assist) {
    if (tablesWithBots.has(roomId)) forgetBots(roomId);
    return;
  }
  tablesWithBots.add(roomId);
  if (!solverTables.has(roomId) && (room.assist || room.players.some((p) => p.bot?.boss))) {
    // Ready by the time the first hand is dealt.
    solverTables.add(roomId);
    wakeSolver();
  }
  // What anyone watching just saw: no hole cards but those turned over.
  observeTable(buildClientView(room, null));
  if (!bots) return;
  syncTalk(io, room);
  scheduleDeparture(io, room);

  const turn = turnOf(room);
  if (!turn) return disarm(roomId);
  if (pending.get(roomId)?.key === turn.key) return;
  disarm(roomId);

  try {
    if (turn.kind === "runit") {
      const bot = room.players.find((p) => p.id === turn.botId)!;
      const { choice, thinkMs } = decideRunIt(PERSONALITIES[whoPlays(bot)], Math.random);
      const deadline = room.hand.runItDecision!.deadline;
      const delay = clampDelay(thinkMs, deadline - Date.now());
      arm(roomId, turn.key, delay, () => playRunIt(io, roomId, turn.key, turn.botId, choice));
      return;
    }
    if (room.players.some((p) => p.id === turn.botId && p.bot?.boss) && planBoss(io, room, turn.key, turn.botId)) return;
    const decision = planMove(room, turn.botId);
    if (!decision) return;
    if (decision.slips) letSlip(io, roomId, turn.key, turn.botId, decision.delay - TELL_LEAD_MS);
    arm(roomId, turn.key, decision.delay, () => playMove(io, roomId, turn.key, turn.botId, decision.action));
  } catch (err) {
    // A bot that can't make up its mind is left to the turn timer.
    console.error("[bots] could not plan a move:", err);
  }
}

function arm(roomId: string, key: string, delay: number, run: () => void): void {
  const timer = setTimeout(() => {
    if (pending.get(roomId)?.key === key) pending.delete(roomId);
    run();
  }, delay);
  pending.set(roomId, { key, timer });
}

function clampDelay(ms: number, timeLeftMs: number): number {
  const latest = Math.max(MIN_THINK_MS, Math.min(MAX_THINK_MS, timeLeftMs - CLOCK_MARGIN_MS));
  return Math.round(Math.max(MIN_THINK_MS, Math.min(latest, ms)));
}

/** Shows everyone a tell, if it's still that turn by then. */
function letSlip(io: AppServer, roomId: string, key: string, botId: string, delay: number): void {
  setTimeout(() => {
    const character = roomStore.get(roomId)?.players.find((p) => p.id === botId)?.character;
    if (!isRegular(character) || pending.get(roomId)?.key !== key) return;
    io.to(roomId).emit("club:tell", { roomId, tell: { id: generateRequestId(), from: botId, character } });
  }, Math.max(0, delay));
}

/** With the lights out (Ghost's rule in the Back Room) an AI player is
 * shown one card, like the person is, and plays as if the other could be
 * anything: a card picked at random, never the one it really has. */
export function guessInTheDark(view: ClientRoomView, random: () => number): ClientRoomView {
  const [seen] = view.you.holeCards;
  if (view.you.holeCards.length !== 1) return view;
  const others: Card[] = new Deck().drawMany(52).filter((c) => c.rank !== seen.rank || c.suit !== seen.suit);
  return { ...view, you: { ...view.you, holeCards: [seen, others[Math.floor(random() * others.length)]] } };
}

/** Decides now, from the bot's own view, and works out when to act. */
function planMove(room: RoomState, botId: string): { action: ActionRequest; delay: number; slips: boolean } | null {
  const bot = room.players.find((p) => p.id === botId);
  if (!bot?.bot) return null;
  const notes = tableNotes(room.id);
  const view = buildClientView(room, botId);
  const blind = view.you.holeCards.length === 1;
  const usual = PERSONALITIES[whoPlays(bot)];
  const decision = decideAction(
    blind ? guessInTheDark(view, Math.random) : view,
    botId,
    moodedPersonality(room, botId, room.run ? backRoomSelf(regularOf(bot), usual) : usual),
    SKILL[bot.bot.difficulty],
    notes,
    Math.random
  );
  if (!decision) return null;

  const inHand = room.players.filter((p) => p.handStatus === "active");
  const last = notes?.hand.handNumber === room.hand.handNumber ? notes.hand.lastAction : null;
  const delay = paceMove(
    {
      thinkMs: decision.thinkMs,
      effort: decision.effort,
      firstOnStreet: inHand.every((p) => !p.hasActedThisStreet),
      preflop: room.hand.phase === "preflop",
      afterShow: Boolean(
        last && (last.label === "Raise" || last.label === "Bet" || last.label === "All in") && Date.now() - last.at < AFTER_SHOW_MS + 400
      ),
      timeLeftMs: (room.hand.turnDeadline ?? Date.now()) - Date.now(),
      // Every person has folded or wasn't dealt in. One who's all in is
      // watching for how it goes, so it keeps its pace for them.
      watching: !room.players.some((p) => !p.bot && (p.handStatus === "active" || p.handStatus === "all-in")),
    },
    Math.random
  );
  // (With a card it can't see, it has nothing to give away.)
  const slip = Boolean(room.run) && !blind && !bot.bot.boss && slips(regularOf(bot), decision.action.action, decision.holding, Math.random);
  return { action: decision.action, delay: slip ? clampDelay(Math.max(delay, TELL_THINK_MS), (room.hand.turnDeadline ?? Date.now()) - Date.now()) : delay, slips: slip };
}

/** The boss's turn: asks the solver, and plays its answer when the pause is
 * over. False if the hand can't be put to it (then it plays like anyone). */
function planBoss(io: AppServer, room: RoomState, key: string, botId: string): boolean {
  const spot: Spot | null = spotFrom(buildClientView(room, botId), tableNotes(room.id), botId);
  if (!spot) return false;
  const roomId = room.id, asked = Date.now();
  const timeLeft = (room.hand.turnDeadline ?? asked) - asked;
  const inHand = room.players.filter((p) => p.handStatus === "active");
  const pause = clampDelay(bossPause(spot, inHand.every((p) => !p.hasActedThisStreet), Math.random), timeLeft);
  arm(roomId, key, clampDelay(BOSS_PATIENCE_MS, timeLeft), () => {
    const move = offhand(spot, Math.random) ?? (roomStore.get(roomId) && planMove(room, botId)?.action);
    if (move) playMove(io, roomId, key, botId, move);
  });
  think(spot, BOSS_LIMITS).then(
    (advice) => {
      // The game has moved on, or the gut answered first.
      if (pending.get(roomId)?.key !== key) return;
      disarm(roomId);
      const action = playAdvice(advice, spot, Math.random);
      arm(roomId, key, Math.max(0, pause - (Date.now() - asked)), () => playMove(io, roomId, key, botId, action));
    },
    (err) => console.error("[boss] no answer from the solver:", err)
  );
  return true;
}

/** After a move: what the action:submit handler does after a person's. */
function afterMove(io: AppServer, roomId: string): void {
  void broadcastRoomState(io, roomId);
  scheduleTurnTimer(io, roomId);
  scheduleHandFlowTimer(io, roomId);
}

function playMove(io: AppServer, roomId: string, key: string, botId: string, action: ActionRequest): void {
  try {
    const room = roomStore.get(roomId);
    // The game moved on without it (or the table's gone): nothing to do.
    if (!room || turnOf(room)?.key !== key) return;
    const deck = roomStore.getOrCreateDeck(roomId);
    let result = submitAction(room, deck, botId, action, { paced: true });
    if (!result.ok) {
      // Shouldn't happen (it decided from the legal actions), but a refused
      // move must never stall the table: check, or fold.
      const bot = room.players.find((p) => p.id === botId);
      if (bot && room.hand.activePlayerId === botId) {
        const legal = getLegalActions(bot, room.hand, room.settings.bigBlind).legalActions;
        result = submitAction(room, deck, botId, { action: legal.includes("check") ? "check" : "fold" }, { paced: true });
      }
    }
    if (result.ok) afterMove(io, roomId);
  } catch (err) {
    console.error("[bots] move failed:", err);
  }
}

function playRunIt(io: AppServer, roomId: string, key: string, botId: string, choice: RunItChoice): void {
  try {
    const room = roomStore.get(roomId);
    if (!room || turnOf(room)?.key !== key) return;
    const result = chooseRunIt(room, botId, choice);
    if (!result.ok) return;
    // As the runIt:choose handler does for a person's choice.
    if (result.resolved) {
      postSystemMessage(room, room.hand.runout?.runs === 2 ? "Running it twice." : "Running it once.");
    }
    void broadcastRoomState(io, roomId);
    scheduleHandFlowTimer(io, roomId);
  } catch (err) {
    console.error("[bots] run-it choice failed:", err);
  }
}

/** AI players leaving (out of chips, or asked to) go a moment after the
 * hand ends: a broadcast then takes them off (tidyBots, before it builds
 * anyone's view). */
function scheduleDeparture(io: AppServer, room: RoomState): void {
  const at = nextBotDeparture(room);
  const existing = departures.get(room.id);
  if (existing && existing.at === at) return;
  if (existing) clearTimeout(existing.timer);
  departures.delete(room.id);
  if (at == null) return;
  const roomId = room.id;
  const timer = setTimeout(() => {
    departures.delete(roomId);
    if (roomStore.get(roomId)) void broadcastRoomState(io, roomId);
  }, Math.max(0, at - Date.now()) + 20);
  departures.set(roomId, { at, timer });
}
