import type { Card, HandResult, Player, RoomState } from "@/lib/types";
import type { Deck } from "@/server/engine/deck";
import {
  BIG_POT_BLINDS, BLINDS_SEATS, CALL_REP, DARES, FIRE_AT, FIRE_OUT_REP, STREAK_BONUS, STREAK_LENGTH, THROW_RUN_MS,
  dareById, emptyClub, holeCardDareMet, isThrowItem, nextStreetName, repTitle, vipThrower,
  type ClubState, type DareDef, type RailCall, type TableThrow,
} from "@/lib/club";
import { newTally, type NightTally } from "@/lib/night";
import type { VipKind } from "@/lib/vip";
import { HAND_CATEGORY } from "@/server/engine/evaluator";
import { generateRequestId } from "@/server/utils/ids";
import { postSystemMessage } from "./chatService";
import { RoomServiceError } from "./roomService";

/**
 * The club's rules, on the server: calls, dares, throws and Rep. None of it
 * reads or changes chips, cards, turns or the hand's flow — it only looks at
 * what the hand engine has already decided (see settleClub).
 */

const MAX_AWARDS = 24;
/** Throw as much as you like: the menu sends about six a second while it's
 * held (THROW_REPEAT_MS). This is only a ceiling on what one connection can
 * pour in; anything over it is dropped without a word. */
const THROWS_PER_SECOND = 10;
const THROW_BURST = 5;

export function clubOf(room: RoomState): ClubState {
  if (!room.club) room.club = emptyClub();
  return room.club;
}

/** Dealt into the hand that's running and still holding cards. */
function playingHand(p: Player): boolean {
  return p.handStatus === "active" || p.handStatus === "all-in";
}

function bettingPhase(room: RoomState): boolean {
  return room.status === "in-hand" && ["preflop", "flop", "turn", "river"].includes(room.hand.phase);
}

function award(room: RoomState, playerId: string, amount: number, reason: string): void {
  const club = clubOf(room);
  const before = club.rep[playerId] ?? 0;
  club.rep[playerId] = before + amount;
  // A new title is news for the whole table.
  if (repTitle(club.rep[playerId]) !== repTitle(before)) {
    const name = room.players.find((p) => p.id === playerId)?.displayName ?? "Someone";
    postSystemMessage(room, `${name} made ${repTitle(club.rep[playerId])} (★${club.rep[playerId]})`);
  }
  club.awards.push({ id: generateRequestId(), playerId, amount, reason, at: Date.now() });
  if (club.awards.length > MAX_AWARDS) club.awards.splice(0, club.awards.length - MAX_AWARDS);
}

/** A settled call: right adds to the streak (with a bonus every
 * STREAK_LENGTH in a row), wrong ends it. */
function settleCall(room: RoomState, call: RailCall, right: boolean): void {
  const club = clubOf(room);
  if (!right) {
    club.streak[call.playerId] = 0;
    return;
  }
  award(room, call.playerId, CALL_REP[call.kind], "Called it");
  const streak = (club.streak[call.playerId] ?? 0) + 1;
  club.streak[call.playerId] = streak;
  if (streak % STREAK_LENGTH === 0) award(room, call.playerId, STREAK_BONUS, "On a roll");
}

// ---------- Calls ----------

/**
 * A call from someone not playing this hand. A colour call is on the next
 * street (the flop by its majority colour); a pot call is on a player still
 * in, and closes once the cards are face up for a runout. One of each per
 * street / hand, and no changing your mind.
 */
export function makeCall(room: RoomState, playerId: string, kind: unknown, pick: unknown): void {
  const player = room.players.find((p) => p.id === playerId);
  if (!player) throw new RoomServiceError("You're not in this room.");
  if (!bettingPhase(room)) throw new RoomServiceError("Calls open once a hand is dealt.");
  if (playingHand(player)) throw new RoomServiceError("You're playing this hand. Calls are for the rail.");
  const club = clubOf(room);
  const handNumber = room.hand.handNumber;

  if (kind === "color") {
    if (pick !== "red" && pick !== "black") throw new RoomServiceError("Call red or black.");
    const boardCount = room.hand.communityCards.length;
    if (!nextStreetName(boardCount)) throw new RoomServiceError("No more cards to come.");
    if (club.calls.some((c) => c.playerId === playerId && c.kind === "color" && c.handNumber === handNumber && c.boardCount === boardCount)) {
      throw new RoomServiceError("You've already called this one.");
    }
    club.calls.push({ playerId, kind, pick, handNumber, boardCount });
    return;
  }

  if (kind === "winner") {
    if (room.hand.runout || room.hand.runItDecision) throw new RoomServiceError("The cards are face up. Calls on the pot are closed.");
    const target = room.players.find((p) => p.id === pick);
    if (!target || !playingHand(target)) throw new RoomServiceError("Pick a player who's still in the hand.");
    if (club.calls.some((c) => c.playerId === playerId && c.kind === "winner" && c.handNumber === handNumber)) {
      throw new RoomServiceError("You've already called this pot.");
    }
    club.calls.push({ playerId, kind, pick: target.id, handNumber, boardCount: room.hand.communityCards.length });
    return;
  }

  throw new RoomServiceError("That isn't a call.");
}

function colorOf(card: Card): "red" | "black" {
  return card.suit === "hearts" || card.suit === "diamonds" ? "red" : "black";
}

/** The colour a street came out: a turn or river card's own, the flop's by majority. */
function streetColor(board: Card[], boardCount: number): "red" | "black" | null {
  if (boardCount === 0) {
    if (board.length < 3) return null;
    const reds = board.slice(0, 3).filter((c) => colorOf(c) === "red").length;
    return reds >= 2 ? "red" : "black";
  }
  return board.length > boardCount ? colorOf(board[boardCount]) : null;
}

// ---------- Dares ----------

function pickDare(room: RoomState, previous: DareDef["id"] | undefined): DareDef {
  const dealt = room.players.filter(playingHand).length;
  const choices = DARES.filter((d) => d.id !== previous && (d.id !== "blinds" || dealt >= BLINDS_SEATS));
  return choices[Math.floor(Math.random() * choices.length)];
}

/** Who won any part of the pot, on either board. */
function winnerIds(room: RoomState): Set<string> {
  const ids = new Set<string>();
  for (const board of [room.hand.result, room.hand.secondBoard?.result]) {
    for (const w of board?.winners ?? []) ids.add(w.playerId);
  }
  return ids;
}

/** Their best showdown hand category on any board they won a share of; -1 without one. */
function winningCategories(room: RoomState, playerId: string): number[] {
  const boards = [room.hand.result, room.hand.secondBoard?.result].filter((b): b is HandResult => Boolean(b));
  return boards
    .filter((b) => b.winners.some((w) => w.playerId === playerId))
    .map((b) => b.revealedHands[playerId]?.rank ?? -1);
}

/** What was played for. The part of a bet nobody called isn't in it:
 * shoving at a table that folds doesn't make a big pot. */
function potSize(room: RoomState): number {
  const put = room.players.map((p) => p.totalCommittedThisHand).sort((a, b) => b - a);
  return put.reduce((sum, n) => sum + n, 0) - (put[0] - (put[1] ?? 0));
}

/** Whether a winner did this hand's dare, from what the table can see. */
function dareDone(room: RoomState, dare: DareDef, player: Player): boolean {
  if (dare.needsCards) return player.holeCardsRevealed && holeCardDareMet(dare.id, player.holeCards);
  const categories = winningCategories(room, player.id).filter((c) => c >= 0);
  switch (dare.id) {
    case "steal":
      return room.hand.communityCards.length === 0 && Object.keys(room.hand.result?.revealedHands ?? {}).length === 0;
    case "river-fold":
      return room.hand.communityCards.length === 5 && !room.hand.secondBoard && Object.keys(room.hand.result?.revealedHands ?? {}).length === 0;
    case "blinds":
      return player.seat !== null && (player.seat === room.hand.smallBlindSeat || player.seat === room.hand.bigBlindSeat);
    case "big-pot":
      return potSize(room) >= BIG_POT_BLINDS * room.settings.bigBlind;
    case "flush-plus":
      return categories.some((c) => c >= HAND_CATEGORY.FLUSH);
    case "small-showdown":
      return categories.some((c) => c <= HAND_CATEGORY.PAIR);
    default:
      return false;
  }
}

function checkDare(room: RoomState, player: Player): void {
  if (player.bot) return; // Dares and Rep are for people.
  const club = clubOf(room);
  const dare = club.dare && club.dare.handNumber === room.hand.handNumber ? dareById(club.dare.id) : undefined;
  if (!dare || club.dare!.doneBy.includes(player.id)) return;
  if (!winnerIds(room).has(player.id) || !dareDone(room, dare, player)) return;
  club.dare!.doneBy.push(player.id);
  award(room, player.id, dare.rep, "Dare done");
  postSystemMessage(room, `${player.displayName} cleared the mission: ${dare.title.toLowerCase()} (+${dare.rep}★)`);
}

// ---------- Fire ----------

/** Who's winning pot after pot. AI players catch fire too, and putting one
 * out pays the same; the Rep is for people, as ever. A split pot leaves a
 * run where it was, or starts nobody's. */
function settleFire(room: RoomState, winners: ReadonlySet<string>): void {
  if (!winners.size) return;
  const club = clubOf(room);
  const nameOf = (id: string) => room.players.find((p) => p.id === id)?.displayName;
  const before = club.hot ?? null;
  const [only] = winners.size === 1 ? winners : [];
  if (before && winners.has(before.playerId)) {
    if (!only) return;
    club.hot = { playerId: only, wins: before.wins + 1 };
    if (club.hot.wins === FIRE_AT) postSystemMessage(room, `${nameOf(only) ?? "Someone"} is on fire: ${FIRE_AT} pots in a row. Win the next one to put it out (+${FIRE_OUT_REP}★)`);
    return;
  }
  club.hot = only ? { playerId: only, wins: 1 } : null;
  const winner = room.players.find((p) => p.id === only);
  const burning = before && before.wins >= FIRE_AT ? nameOf(before.playerId) : undefined;
  if (!winner || !burning) return;
  if (!winner.bot) award(room, winner.id, FIRE_OUT_REP, "Fire out");
  postSystemMessage(room, `${winner.displayName} put out ${burning}'s fire`);
}

// ---------- Tonight's paper ----------

function tallyOf(room: RoomState, playerId: string): NightTally {
  const night = (clubOf(room).night ??= {});
  return (night[playerId] ??= newTally());
}

/** The hand that's just ended, added to what everyone in it has done. */
function countHand(room: RoomState): void {
  for (const player of room.players) {
    // Folding before putting anything in leaves nothing in their history.
    const folded = Boolean(room.hand.foldedOn?.[player.id]);
    const last = player.handHistory.at(-1);
    const played = last?.handNumber === room.hand.handNumber ? last : null;
    if (!folded && !played) continue;
    const tally = tallyOf(room, player.id);
    tally.hands++;
    if (folded) tally.folds++;
    if (!played) continue;
    if (played.netChange > 0) tally.won++;
    tally.best = Math.max(tally.best, played.netChange);
    if (played.allIn) tally.allIns++;
  }
}

// ---------- Settling ----------

/**
 * Brings the club up to date with the hand: sets a new hand's dare, settles
 * colour calls once their street is out, and at the end of a hand settles
 * the pot calls and checks the dare. Idempotent, and run before every
 * broadcast (see broadcastRoomState), so whatever the hand engine just did
 * is reflected in the same update.
 */
export function settleClub(room: RoomState): void {
  const club = clubOf(room);
  const { hand } = room;

  // (No dares in the Back Room: there's nobody there to earn Rep from.)
  if (!room.run && !room.academy && room.status === "in-hand" && hand.handNumber > 0 && club.dare?.handNumber !== hand.handNumber) {
    club.dare = { id: pickDare(room, club.dare?.id).id, handNumber: hand.handNumber, doneBy: [] };
  }

  // Colour calls: settled by the street they were on, as soon as it's out.
  const kept: RailCall[] = [];
  for (const call of club.calls) {
    if (call.handNumber !== hand.handNumber) continue; // a hand that's gone: void
    if (call.kind === "color") {
      const color = streetColor(hand.communityCards, call.boardCount);
      if (color) settleCall(room, call, call.pick === color);
      else if (hand.phase !== "hand-complete") kept.push(call);
      // Hand over before the street came: void.
      continue;
    }
    kept.push(call);
  }
  club.calls = kept;

  if (hand.phase === "hand-complete" && hand.result && club.settledHand !== hand.handNumber) {
    club.settledHand = hand.handNumber;
    const winners = winnerIds(room);
    for (const call of club.calls.filter((c) => c.kind === "winner")) {
      // A pot nobody won (everyone left): void, not wrong.
      if (winners.size) settleCall(room, call, winners.has(call.pick));
    }
    club.calls = club.calls.filter((c) => c.kind !== "winner");
    for (const player of room.players) {
      if (winners.has(player.id)) checkDare(room, player);
    }
    if (!room.run && !room.academy) {
      settleFire(room, winners);
      countHand(room);
    }
  }
}

// ---------- Show ----------

/** After winning a pot nobody contested, the winner can turn their cards
 * over for the table, as online rooms allow. A dare about hole cards only
 * counts once they're shown. */
export function showCards(room: RoomState, playerId: string): void {
  const player = room.players.find((p) => p.id === playerId);
  if (!player) throw new RoomServiceError("You're not in this room.");
  const { hand } = room;
  const uncontested = hand.result && Object.keys(hand.result.revealedHands).length === 0 && !hand.secondBoard;
  if (hand.phase !== "hand-complete" || !uncontested || !winnerIds(room).has(playerId)) {
    throw new RoomServiceError("Only the winner of an uncontested pot can show, before the next deal.");
  }
  if (player.holeCards.length === 0) throw new RoomServiceError("No cards to show.");
  if (player.holeCardsRevealed) return;
  player.holeCardsRevealed = true;
  checkDare(room, player);
}

// ---------- Rabbit hunt ----------

/** Whether this hand's board can be hunted: over, one board, and short of
 * the river. */
export function canRabbitHunt(room: RoomState): boolean {
  const { hand } = room;
  return hand.phase === "hand-complete" && Boolean(hand.result) && !hand.secondBoard && hand.communityCards.length < 5 &&
    clubOf(room).rabbit?.handNumber !== hand.handNumber;
}

/**
 * The cards that would have come, as online rooms' rabbit hunt shows them:
 * dealt off the hand's own deck the way the hand would have (a burn before
 * each street), without taking them. Only once a hand is over — the next
 * deal shuffles a new deck — and once per hand, for the whole table.
 */
export function rabbitHunt(room: RoomState, playerId: string, deck: Deck): void {
  const player = room.players.find((p) => p.id === playerId);
  if (!player) throw new RoomServiceError("You're not in this room.");
  if (!canRabbitHunt(room)) throw new RoomServiceError("Nothing to hunt: the board's out, or the hand isn't over.");
  const shown = room.hand.communityCards.length;
  // burn + flop, burn + turn, burn + river: whichever were still to come.
  const pattern = shown === 0 ? [false, true, true, true, false, true, false, true] : shown === 3 ? [false, true, false, true] : [false, true];
  const next = deck.peek(pattern.length);
  if (next.length < pattern.length) throw new RoomServiceError("The deck's gone. No rabbit this time.");
  clubOf(room).rabbit = { handNumber: room.hand.handNumber, cards: next.filter((_, i) => pattern[i]), by: playerId };
  postSystemMessage(room, `${player.displayName} went rabbit hunting.`);
}

// ---------- Throws ----------

const NOT_YOURS: Record<VipKind, string> = {
  gmoney: "Only G-Money can make it rain.",
  cindy: "Only Cindy can scatter blossoms.",
};

const throwAllowance = new Map<string, { left: number; at: number }>();
/** The run hitting each player: everyone's throws, with no real break. */
const throwRuns = new Map<string, { n: number; since: number; at: number }>();

/** Something thrown at another seated player's avatar. Cosmetic, and not
 * kept anywhere: it's for the caller to send on. Null if it was over the
 * ceiling and quietly dropped. */
export function throwAt(room: RoomState, playerId: string, targetId: unknown, item: unknown): TableThrow | null {
  const player = room.players.find((p) => p.id === playerId);
  if (!player) throw new RoomServiceError("You're not in this room.");
  if (!isThrowItem(item)) throw new RoomServiceError("That can't be thrown.");
  const owner = vipThrower(item);
  if (owner && player.vip !== owner) throw new RoomServiceError(NOT_YOURS[owner]);
  const target = room.players.find((p) => p.id === targetId);
  if (!target || target.seat === null) throw new RoomServiceError("They're not at the table.");
  if (target.id === playerId) throw new RoomServiceError("Not at yourself.");

  const key = `${room.id}:${playerId}`;
  const now = Date.now();
  const had = throwAllowance.get(key) ?? { left: THROW_BURST, at: now };
  const left = Math.min(THROW_BURST, had.left + (Math.max(0, now - had.at) / 1000) * THROWS_PER_SECOND);
  throwAllowance.set(key, { left: left < 1 ? left : left - 1, at: now });
  if (left < 1) return null;

  const at = `${room.id}:${target.id}`;
  const before = throwRuns.get(at);
  const run = before && now - before.at < THROW_RUN_MS ? { n: before.n + 1, since: before.since } : { n: 1, since: now };
  throwRuns.set(at, { ...run, at: now });
  if (!room.run && !room.academy) tallyOf(room, playerId).throws++;
  // Rooms come and go: now and then, forget everyone who's been left alone.
  for (const log of [throwAllowance, throwRuns]) {
    if (log.size > 500) for (const [k, { at: last }] of log) if (now - last > 30_000) log.delete(k);
  }
  return { id: generateRequestId(), from: playerId, to: target.id, item, at: now, ...run };
}
