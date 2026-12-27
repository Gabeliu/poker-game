import {
  ACADEMY_BLINDS, ACADEMY_STACKS, FEEDBACK, LEAKS, PRACTICES, addTo, emptyTally, weaknesses,
  type AcademyProfile, type AcademySetup, type DecisionNote, type KeptSpot, type Leak, type Practice, type SessionSummary,
} from "@/lib/academy";
import { isBotDifficulty } from "@/lib/bots";
import { isRegular } from "@/lib/characters";
import { hasFeature, type Entitlement } from "@/lib/entitlements";
import type { ActionRequest, Player, RoomState, SeatNumber } from "@/lib/types";
import { MAX_SEATS } from "@/lib/types";
import { addBot, seatBoss } from "@/server/ai/botService";
import { cardCode } from "@/server/ai/fastEval";
import { observeTable, rewindTable, tableNotes, type HandNotes, type PlayerStats } from "@/server/ai/observer";
import { preflopPercentile } from "@/server/ai/preflop";
import { spotFrom, type Spot } from "@/server/ai/solver/spot";
import { Deck } from "@/server/engine/deck";
import { startHand, submitAction } from "@/server/engine/handEngine";
import { RoomServiceError, buildClientView, createRoom, setPlayerCharacter } from "@/server/services/roomService";
import { roomStore } from "@/server/services/roomStore";
import { generateRequestId } from "@/server/utils/ids";
import { pickDrill, readDrill, stackedDeck, writeDrill, type Drill } from "./drills";
import { countDecision, countSession, emptyProfile, keepSpot, saveProfile, shownSpot } from "./record";

/**
 * A table at the GTO Academy: one person, AI players, and a coach who can
 * stop the game to talk about a decision. The hands are ordinary ones, dealt
 * and settled by the same engine as every other table's; what's different is
 * when they're dealt (when asked for), that nobody moves while the coach has
 * the floor, and that a decision can be gone back to.
 *
 * The coach itself runs in the player's own browser. This end hands it what
 * the player could see at each decision (a Spot, and nothing about anyone's
 * cards until the hand's over), and keeps the record of what came of it.
 */

/** What's needed to go back to a decision. */
interface Moment {
  hand: RoomState["hand"];
  players: Pick<Player, "id" | "chips" | "handStatus" | "currentBet" | "totalCommittedThisHand" | "hasActedThisStreet" | "holeCards" | "sittingOut">[];
  deck: Deck;
  notes: HandNotes;
  stats: Map<string, PlayerStats>;
  decided: number;
}

/** A decision that was put to them, until the coach reports back on it. */
interface Asked {
  /** The table as it was, others' cards and all, to deal again. */
  line: string;
  hole: number[];
  board: number[];
  helped: boolean;
  again: boolean;
  noted: boolean;
  /** The mistake it's another go at. */
  from: string | null;
}

interface Memory {
  /** Whose record it goes in; null when there's none to be had. */
  who: string | null;
  profile: AcademyProfile;
  moments: Map<string, Moment>;
  asked: Map<string, Asked>;
  /** Situations dealt lately, and old mistakes. */
  seen: Set<number>;
  tried: Set<string>;
  /** Counts the hands dealt; another go at one is still the same hand. */
  deal: number;
  from: string | null;
  finished: number;
  session: SessionSummary;
}

const memories = new Map<string, Memory>();
const heroOf = (room: RoomState): Player => room.players.find((p) => !p.bot)!;

/** Evenly around the table from the person's seat, by how many there are. */
const AROUND: readonly (readonly SeatNumber[])[] = [[], [4], [3, 5], [2, 4, 6], [2, 3, 5, 6], [1, 3, 4, 5, 7], [1, 2, 3, 5, 6, 7], [1, 2, 3, 4, 5, 6, 7]];

// ------------------------------------------------------------- opening one

/** What was asked for, if it makes sense. */
export function cleanSetup(value: unknown): AcademySetup {
  const v = (typeof value === "object" && value !== null ? value : {}) as Partial<Record<keyof AcademySetup, unknown>>;
  const wanted = Array.isArray(v.opponents) ? v.opponents.slice(0, MAX_SEATS - 1) : [], taken = new Set<string>();
  const opponents = wanted.flatMap((o: unknown): AcademySetup["opponents"] => {
    const { character, difficulty } = (o ?? {}) as { character?: unknown; difficulty?: unknown };
    if ((character !== "tycoon" && !isRegular(character)) || taken.has(character)) return [];
    taken.add(character);
    return [{ character, difficulty: isBotDifficulty(difficulty) ? difficulty : "hard" }];
  });
  if (!opponents.length) throw new RoomServiceError("Pick at least one opponent.");
  const stack = v.stack === null ? null : ACADEMY_STACKS.find((s) => s === v.stack) ?? 100;
  return {
    opponents, stack, bigBlind: ACADEMY_BLINDS.find((b) => b === v.bigBlind) ?? ACADEMY_BLINDS[0],
    practice: PRACTICES.find((p) => p === v.practice) ?? "hands", trap: LEAKS.find((l) => l === v.trap) ?? null,
    feedback: FEEDBACK.find((f) => f === v.feedback) ?? "every", lively: v.lively === true,
  };
}

export function assertStudent(unlocks: readonly Entitlement[] | undefined): void {
  if (!hasFeature("academy", unlocks)) throw new RoomServiceError("GTO Academy is locked. It's G-Money's for now.", "academy-locked");
}

export function createAcademy(displayName: string, wanted: unknown, character: unknown, unlocks: Entitlement[], record: { who: string; profile: AcademyProfile } | null): ReturnType<typeof createRoom> {
  assertStudent(unlocks);
  const setup = cleanSetup(wanted);
  const made = createRoom(displayName, {
    roomName: "GTO Academy", smallBlind: setup.bigBlind / 2, bigBlind: setup.bigBlind,
    autoDeal: false, runItTwiceEnabled: false, allowAdditionalBuyIns: false, allowJoinDuringHand: false, botRebuy: false, botTalk: true,
  });
  const { room } = made, [me] = room.players;
  // From the start, so none of what follows is taken for an ordinary table's.
  room.academy = { setup, waiting: false, paused: false, turn: null, decided: [], drill: null, again: false, over: null, hands: 0 };
  me.unlocks = unlocks;
  me.hasBoughtIn = true;
  try {
    // (Tycoon can sit across from Tycoon, as in the Back Room.)
    if (character === "tycoon" || !setup.opponents.some((o) => o.character === character)) setPlayerCharacter(room, me.id, character ?? null);
  } catch {
    // Unknown, or not theirs: the table asks for another.
  }
  const seats = AROUND[setup.opponents.length];
  setup.opponents.forEach((o, i) => {
    if (o.character === "tycoon") seatBoss(room, seats[i]);
    else addBot(room, { seat: seats[i], difficulty: o.difficulty, character: o.character });
  });
  for (const p of room.players) p.chips = (setup.stack ?? 100) * setup.bigBlind;
  room.ledger = [];
  room.chatMessages = [];
  const at = Date.now();
  memories.set(room.id, {
    who: record?.who ?? null, profile: record?.profile ?? emptyProfile(), moments: new Map(), asked: new Map(), seen: new Set(), tried: new Set(), deal: 0, from: null, finished: 0,
    session: {
      id: generateRequestId(), at, minutes: 0, hands: 0, net: 0, tally: emptyTally(), grades: { excellent: 0, good: 0, acceptable: 0, mistake: 0, major: 0 },
      leaks: {}, street: [0, 1, 2, 3].map(emptyTally), situation: {}, best: [], worst: [],
    },
  });
  return made;
}

export function forgetAcademy(roomId: string): void {
  memories.delete(roomId);
}

/** The Academy's table, for whoever's practising at it. */
export function academyOf(room: RoomState, playerId: string) {
  const player = room.players.find((p) => p.id === playerId), memory = memories.get(room.id);
  if (!room.academy || !memory) throw new RoomServiceError("That's not a table at the Academy.");
  if (!player || player.bot) throw new RoomServiceError("You're not in this room.");
  assertStudent(player.unlocks);
  return { academy: room.academy, memory, player };
}

/** What can be changed without a new table. */
export function changeAcademy(room: RoomState, playerId: string, patch: unknown): void {
  const { academy } = academyOf(room, playerId), v = (patch ?? {}) as Record<string, unknown>;
  const next = cleanSetup({ ...academy.setup, ...Object.fromEntries((["practice", "trap", "feedback", "lively", "stack"] as const).flatMap((k) => (k in v ? [[k, v[k]]] : []))) });
  academy.setup = { ...next, opponents: academy.setup.opponents };
  if (next.feedback === "after") academy.waiting = false;
}

// ------------------------------------------------------------- the clock

/** Nobody moves, nothing's dealt. */
export const isHeld = (room: RoomState): boolean => Boolean(room.academy && (room.academy.waiting || room.academy.paused) && room.status === "in-hand");

/** Before every broadcast: there's no clock on the person, and none on
 * anyone while the game's stopped. Started again, whoever's turn it is gets
 * all of it. */
export function syncAcademy(room: RoomState, now = Date.now()): void {
  const { academy, hand } = room;
  if (!academy) return;
  if (hand.phase === "hand-complete") academy.waiting = academy.paused = false;
  const active = room.players.find((p) => p.id === hand.activePlayerId);
  if (!active) return;
  if (!active.bot || isHeld(room)) hand.turnDeadline = null;
  else hand.turnDeadline ??= now + room.settings.turnTimeLimitSeconds * 1000;
}

/** They've made a move: the coach has the floor, unless it's to wait until
 * the hand's over. */
export function acted(room: RoomState): void {
  const { academy } = room;
  if (!academy) return;
  academy.waiting = academy.setup.feedback !== "after";
  academy.paused = false;
}

export function carryOn(room: RoomState, playerId: string, paused?: boolean): void {
  const { academy } = academyOf(room, playerId);
  if (paused === undefined) academy.waiting = false;
  academy.paused = paused === true;
  // An all-in being dealt out goes on from here, not from when it stopped.
  const { runout } = room.hand;
  if (!isHeld(room) && runout?.nextRevealAt) runout.nextRevealAt = Math.max(runout.nextRevealAt, Date.now() + 900);
}

// ------------------------------------------------------------- what they see

/** After the table's been looked at, before anyone's sent it: whose decision
 * it is, what they've just done, and, once it's over, all of it. */
export function followAcademy(room: RoomState, now = Date.now()): void {
  const { academy, hand } = room, memory = memories.get(room.id), notes = tableNotes(room.id);
  if (!academy || !memory || !notes) return;
  const me = heroOf(room), { turn } = academy;
  if (turn) {
    const move = turn.id.startsWith(`${hand.handNumber}:`) ? notes.hand.log[turn.spot.log.length] : undefined;
    if (move?.player === me.id) academy.decided.push({ ...turn, move: { kind: move.kind, to: move.to, allIn: move.allIn } });
    if (move || !turn.id.startsWith(`${hand.handNumber}:`)) academy.turn = null;
  }
  if (!academy.turn && room.status === "in-hand" && hand.activePlayerId === me.id) {
    const seen = spotFrom(buildClientView(room, me.id), notes, me.id);
    if (seen) {
      const spot: Spot = { ...seen, table: memory.session.id, hand: memory.deal, reads: {} };
      const id = `${hand.handNumber}:${spot.log.length}`;
      academy.turn = { id, spot, helped: false, again: academy.again };
      remember(room, memory, id, spot, notes.hand, notes.stats);
    }
  }
  if (hand.phase === "hand-complete" && !academy.over && notes.hand.handNumber === hand.handNumber && notes.hand.dealt.length) {
    const dealt = new Set(notes.hand.dealt.map((d) => d.id));
    academy.over = {
      spot: wholeHand(room, memory, notes.hand, me),
      cards: Object.fromEntries(room.players.filter((p) => dealt.has(p.id)).map((p) => [p.id, p.holeCards])),
    };
    if (!academy.again && memory.finished !== memory.deal) {
      memory.finished = memory.deal;
      const { session, profile } = memory, before = notes.hand.dealt.find((d) => d.id === me.id)!.chips;
      session.hands++;
      profile.hands++;
      // What a hand someone else set up comes to says nothing.
      if (!academy.drill) session.net += (me.chips - before) / room.settings.bigBlind;
      save(memory, now);
    }
  }
}

function wholeHand(room: RoomState, memory: Memory, notes: HandNotes, me: Player): Spot {
  const after = (seat: number) => (seat - room.hand.dealerSeat + 7) % 8;
  return {
    table: memory.session.id, hand: memory.deal, me: me.id, hole: me.holeCards.map(cardCode), board: room.hand.communityCards.map(cardCode), bigBlind: room.settings.bigBlind,
    players: [...notes.dealt].sort((a, b) => after(a.seat) - after(b.seat)).map(({ id, chips, blind }) => ({ id, chips, blind })),
    log: notes.log.map((m) => ({ ...m })), reads: {}, pot: room.players.reduce((sum, p) => sum + p.totalCommittedThisHand, 0), toCall: 0, minRaise: null, maxRaise: null,
  };
}

function remember(room: RoomState, memory: Memory, id: string, spot: Spot, notes: HandNotes, stats: Map<string, PlayerStats>): void {
  memory.moments.set(id, {
    hand: structuredClone(room.hand),
    players: room.players.map((p) => structuredClone({ id: p.id, chips: p.chips, handStatus: p.handStatus, currentBet: p.currentBet, totalCommittedThisHand: p.totalCommittedThisHand, hasActedThisStreet: p.hasActedThisStreet, holeCards: p.holeCards, sittingOut: p.sittingOut })),
    deck: roomStore.getOrCreateDeck(room.id).copy(), notes: structuredClone(notes), stats: structuredClone(stats), decided: room.academy!.decided.length,
  });
  if (memory.moments.size > 24) memory.moments.delete(memory.moments.keys().next().value!);
  const bb = room.settings.bigBlind, at = new Map(spot.players.map((p, i) => [p.id, i]));
  const gone = new Set(spot.log.filter((m) => m.kind === "fold").map((m) => m.player));
  memory.asked.set(id, {
    line: writeDrill({
      seats: spot.players.length, deep: spot.players.find((p) => p.id === spot.me)!.chips / bb, hero: at.get(spot.me)!,
      hands: spot.players.map((p) => room.players.find((x) => x.id === p.id)!.holeCards.map(cardCode) as [number, number]), board: spot.board,
      log: spot.log.map((m) => ({ at: at.get(m.player)!, kind: m.kind, to: m.to / bb, allIn: m.allIn })),
      street: spot.board.length ? spot.board.length - 2 : 0, left: spot.players.length - gone.size, allIn: false, traps: {},
    }),
    hole: spot.hole, board: spot.board, helped: false, again: room.academy!.again, noted: false, from: memory.from,
  });
  memory.from = null;
  if (memory.asked.size > 60) memory.asked.delete(memory.asked.keys().next().value!);
}

// ------------------------------------------------------------- dealing

/** The next hand, whatever was going on. `ask`: something else to practise,
 * or an old mistake (its id) to have another go at. */
export function nextHand(room: RoomState, playerId: string, ask: { practice?: unknown; trap?: unknown; kept?: unknown } = {}, random: () => number = Math.random): void {
  const { academy, memory } = academyOf(room, playerId), { setup } = academy;
  if (ask.practice !== undefined) changeAcademy(room, playerId, { practice: ask.practice, trap: ask.trap ?? null });
  memory.moments.clear();
  const kept = typeof ask.kept === "string" ? memory.profile.kept.find((k) => k.id === ask.kept && k.line) : undefined;
  const { practice, trap } = academy.setup;
  for (let tries = 0; tries < 6; tries++) {
    const chosen = kept && !tries ? { drill: readDrill(kept.line!, -1), from: kept.id } : practice === "hands" ? null : choose(memory, practice, trap, setup, random);
    if (!chosen) break;
    if (chosen.drill.id >= 0) remind(memory.seen, chosen.drill.id, 400);
    if (setUp(room, memory, chosen.drill, chosen.from, random)) return;
  }
  dealWhole(room, memory, random);
}

function remind<T>(seen: Set<T>, id: T, most: number): void {
  seen.add(id);
  if (seen.size > most) seen.delete(seen.values().next().value!);
}

function choose(memory: Memory, practice: Exclude<Practice, "hands">, trap: Leak | null, setup: AcademySetup, random: () => number): { drill: Drill; from: string | null } | null {
  const wish = { seats: setup.opponents.length + 1, deep: setup.stack, not: memory.seen };
  const found = (kind: Parameters<typeof pickDrill>[0]["kind"], leak: Leak | null) => { const drill = pickDrill({ ...wish, kind, trap: leak }, random); return drill && { drill, from: null }; };
  if (practice !== "mine") return found(practice, trap);
  // Their own mistakes: the very ones now and then, mostly new ones where
  // the same thing goes wrong, the dearest most often.
  const again = memory.profile.kept.filter((k) => !k.fixed && k.line && !memory.tried.has(k.id) && Number(k.line.split(" ")[0]) <= wish.seats), dice = random();
  if (again.length && dice < 0.3) {
    const old = again[Math.floor(random() * again.length)];
    memory.tried.add(old.id);
    return { drill: readDrill(old.line!, -1), from: old.id };
  }
  const weak = weaknesses(memory.profile.leaks, 1);
  if (!weak.length || dice > 0.9) return found("mixed", null);
  let left = random() * weak.reduce((sum, w) => sum + w.lost, 0);
  return found("mixed", (weak.find((w) => (left -= w.lost) <= 0) ?? weak[0]).leak);
}

/** Everything back as it is before a deal. */
function clear(room: RoomState, memory: Memory, deep: number): void {
  const academy = room.academy!;
  roomStore.clearRevealTimer(room.id);
  room.status = "lobby";
  room.ledger = [];
  for (const p of room.players) {
    p.chips = Math.round(deep * room.settings.bigBlind);
    p.hasBoughtIn = true;
    p.sittingOut = false;
  }
  memory.deal++;
  memory.from = null;
  Object.assign(academy, { waiting: false, paused: false, turn: null, decided: [], drill: null, again: false, over: null, hands: academy.hands + 1 });
}

function watch(room: RoomState): void {
  roomStore.bumpVersion(room.id);
  observeTable(buildClientView(room, null));
}

/** A whole hand, from the deal. */
function dealWhole(room: RoomState, memory: Memory, random: () => number): void {
  const { setup } = room.academy!, me = heroOf(room);
  clear(room, memory, setup.stack ?? ACADEMY_STACKS[Math.floor(random() * ACADEMY_STACKS.length)]);
  watch(room);
  let deck = new Deck();
  // One against one, nearly everything's worth playing.
  const seats = setup.opponents.length + 1, least = !setup.lively || seats < 3 ? 0 : 1 - Math.min(0.8, 1.9 / seats);
  const at = room.players.filter((p) => p.seat !== null).indexOf(me);
  for (let i = 0; i < 40 && least; i++) {
    const [a, b] = deck.peek(at * 2 + 2).slice(-2).map(cardCode);
    if (preflopPercentile(a, b) >= least) break;
    deck = new Deck();
  }
  roomStore.replaceDeck(room.id, deck);
  startHand(room, deck, { paced: true });
}

/** A situation: everyone's dealt what they had, and it's played as it was
 * played up to the decision. False if it can't be. */
function setUp(room: RoomState, memory: Memory, drill: Drill, from: string | null, random: () => number): boolean {
  const me = heroOf(room), bots = room.players.filter((p) => p.bot), bb = room.settings.bigBlind;
  if (bots.length + 1 < drill.seats || drill.hands.length !== drill.seats) return false;
  clear(room, memory, drill.deep);
  // Who's at their places: anyone will do, but the best player here should
  // be one of those still in it.
  const folded = new Set(drill.log.filter((m) => m.kind === "fold").map((m) => m.at));
  const clockwise = (from: number) => (p: Player, q: Player) => ((p.seat! - from + 8) % 8) - ((q.seat! - from + 8) % 8);
  let best: { players: Player[]; score: number } | null = null;
  for (let bits = 0; bits < 1 << bots.length; bits++) {
    const some = bots.filter((_, i) => bits & (1 << i));
    if (some.length !== drill.seats - 1) continue;
    const around = [me, ...some].sort(clockwise(me.seat!));
    // The order they act in after the flop, the button last.
    const players = drill.hands.map((_, i) => around[(i - drill.hero + drill.seats) % drill.seats]);
    const score = random() + players.reduce((sum, p, i) => sum + (p.bot?.boss && !folded.has(i) ? 3 : 0), 0);
    if (!best || score > best.score) best = { players, score };
  }
  const { players } = best!;
  for (const p of room.players) p.sittingOut = !players.includes(p);
  watch(room);
  const hands = room.players.filter((p) => players.includes(p)).sort((p, q) => p.seat! - q.seat!).map((p) => drill.hands[players.indexOf(p)]);
  const deck = stackedDeck(hands, drill.board);
  roomStore.replaceDeck(room.id, deck);
  startHand(room, deck, { paced: true, dealerSeat: players.at(-1)!.seat! });
  watch(room);
  for (const move of drill.log) {
    const player = players[move.at];
    const action: ActionRequest = move.kind === "raise" ? (move.allIn ? { action: "all-in" } : { action: room.hand.currentBetAmount > 0 ? "raise" : "bet", amount: Math.round(move.to * bb) }) : { action: move.kind };
    if (!submitAction(room, deck, player.id, action, { paced: true }).ok) return false;
    watch(room);
  }
  if (room.hand.activePlayerId !== me.id) return false;
  room.academy!.drill = { street: drill.street, moves: drill.log.length, mine: from !== null };
  memory.from = from;
  return true;
}

/** Back to a decision in the hand that's on (or just over), as a hand of its
 * own: the same cards all round. */
export function goBack(room: RoomState, playerId: string, turnId: unknown): void {
  const { academy, memory } = academyOf(room, playerId), moment = memory.moments.get(String(turnId));
  if (!moment) throw new RoomServiceError("That decision's too long ago to go back to.");
  roomStore.clearRevealTimer(room.id);
  const handNumber = room.hand.handNumber + 1;
  room.hand = { ...structuredClone(moment.hand), handNumber };
  room.status = "in-hand";
  for (const was of moment.players) {
    const p = room.players.find((x) => x.id === was.id);
    if (p) Object.assign(p, structuredClone(was), { holeCardsRevealed: false });
  }
  roomStore.replaceDeck(room.id, moment.deck.copy());
  roomStore.bumpVersion(room.id);
  rewindTable(buildClientView(room, null), { ...structuredClone(moment.notes), handNumber }, structuredClone(moment.stats));
  const asked = memory.asked.get(String(turnId)), kept = memory.profile.kept.find((k) => k.id === `${memory.session.id}:${turnId}`);
  memory.from = asked?.from ?? kept?.id ?? null;
  Object.assign(academy, { waiting: false, paused: false, turn: null, decided: academy.decided.slice(0, moment.decided), again: true, over: null });
}

// ------------------------------------------------------------- the record

/** They've looked at the answer: this one doesn't count. */
export function hinted(room: RoomState, playerId: string): void {
  const { academy, memory } = academyOf(room, playerId);
  if (!academy.turn) throw new RoomServiceError("It's not your turn.");
  academy.turn.helped = true;
  const asked = memory.asked.get(academy.turn.id);
  if (asked) asked.helped = true;
}

/** What the coach made of a decision. Once each, and only ones this table
 * put to them; with a hint, or going back to it, it isn't counted. */
export function noted(room: RoomState, playerId: string, note: DecisionNote, now = Date.now()): void {
  const { memory } = academyOf(room, playerId), { session, profile } = memory, asked = memory.asked.get(note.turn);
  if (!asked || asked.noted || asked.helped) return;
  asked.noted = true;
  const right = note.grade === "excellent" || note.grade === "good", slip = note.grade === "mistake" || note.grade === "major";
  const old = profile.kept.find((k) => k.id === asked.from);
  if (old && right) old.fixed = true;
  if (!asked.again) {
    countDecision(profile, note, now);
    addTo(session.tally, note);
    session.grades[note.grade]++;
    addTo(session.street[note.street], note);
    addTo((session.situation[note.situation] ??= emptyTally()), note);
    const spot: KeptSpot = { id: `${session.id}:${note.turn}`, at: now, line: asked.line, hole: asked.hole, board: asked.board, note };
    if (slip) {
      if (note.leak) {
        const leak = (session.leaks[note.leak] ??= { n: 0, lost: 0 });
        leak.n++;
        leak.lost += note.lost;
      }
      // One that's still not right stays the one mistake.
      if (!old) keepSpot(profile, spot);
      else old.at = now;
    }
    if (note.lost > 0.05 && !right) session.worst = [...session.worst, spot].sort((a, b) => b.note.lost - a.note.lost).slice(0, 5);
    if (right && note.stake > 0.2) session.best = [...session.best, spot].sort((a, b) => b.note.stake - a.note.stake).slice(0, 5);
  }
  save(memory, now);
}

function save(memory: Memory, now: number): void {
  const { session, profile } = memory;
  session.minutes = Math.max(1, Math.round((now - session.at) / 60_000));
  if (session.tally.n) {
    const { id, at, minutes, hands, tally, net } = session;
    countSession(profile, { id, at, minutes, hands, tally: { ...tally }, net });
  }
  profile.updated = now;
  if (memory.who) saveProfile(memory.who);
}

/** How it's gone so far. */
export function summary(room: RoomState, playerId: string, now = Date.now()): SessionSummary & { saved: boolean } {
  const { memory } = academyOf(room, playerId), { session } = memory;
  return { ...session, minutes: Math.max(1, Math.round((now - session.at) / 60_000)), best: session.best.map(shownSpot), worst: session.worst.map(shownSpot), saved: memory.who !== null };
}

