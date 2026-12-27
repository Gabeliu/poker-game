import type { Player, RoomState, SeatNumber } from "@/lib/types";
import { MAX_SEATS } from "@/lib/types";
import { REGULARS, characterById, isPlayableCharacter, isRegular, type CharacterId, type RegularId } from "@/lib/characters";
import { SECOND_CASE } from "@/lib/backRoom";
import { botBuyInFor, isBotDifficulty, type BotInfo } from "@/lib/bots";
import { RoomServiceError, characterHolder, dealtIn as inThisHand, dropPlayer, seatKeptFor, setPlayerCharacter } from "@/server/services/roomService";
import { postSystemMessage } from "@/server/services/chatService";
import { logAiEvent } from "@/server/services/playLog";
import { generatePlayerId, generateRequestId } from "@/server/utils/ids";

/**
 * Seating and unseating AI players. An AI player is an ordinary seat with a
 * `bot` marker: chips bought in through the ledger like anyone's, one of the
 * Regulars as its look (and its way of playing), and dealt in by the hand
 * engine exactly like a person. Only how it decides is different, and that
 * lives in decide.ts and the driver (socket/botDriver.ts).
 */

/** An AI player that has to go (out of chips, or asked to) stays this long
 * after the hand ends, so everyone sees how it ended before its seat empties. */
export const BOT_DEPARTURE_MS = 5_000;
/** With the host's automatic rebuy on, an AI player out of chips sits on
 * its empty stack this long after the hand, then buys back in. Shorter than
 * the wait before the next hand is dealt by itself, so it's dealt in. */
export const BOT_REBUY_MS = 2_500;
/** ...and, in the Back Room, before the owner opens the second case: once the
 * winner's own show is over, so the two are never on screen together. */
export const CASE_OPENS_MS = 4_600;
const rebuyAfter = (room: RoomState) => (room.run ? CASE_OPENS_MS : BOT_REBUY_MS);

const randomPick = <T>(items: T[]): T => items[Math.floor(Math.random() * items.length)];

function freeSeat(room: RoomState): SeatNumber | null {
  for (let s = 0; s < MAX_SEATS; s++) {
    if (!room.players.some((p) => p.seat === s) && !seatKeptFor(room, s)) return s as SeatNumber;
  }
  return null;
}

export function botBuyIn(room: RoomState): number {
  return botBuyInFor(room.settings);
}

/** The Regular's own name, or with a number after it if a person has it. */
function botName(room: RoomState, character: CharacterId, botId?: string): string {
  const base = characterById(character)?.name ?? "Bot";
  const taken = (name: string) => room.players.some((p) => p.id !== botId && p.displayName.toLowerCase() === name.toLowerCase());
  if (!taken(base)) return base;
  for (let n = 2; n < 20; n++) if (!taken(base + " " + n)) return base + " " + n;
  return base + " " + generateRequestId().slice(0, 4);
}

export interface AddBotOptions {
  seat?: unknown;
  difficulty: unknown;
  /** One of the free Regulars, or nothing for any free one. */
  character?: unknown;
}

/** Seats an AI player, between hands or during one (it's dealt in from the
 * next deal, like anyone sitting down mid-hand). */
export function addBot(room: RoomState, options: AddBotOptions): Player {
  if (!isBotDifficulty(options.difficulty)) throw new RoomServiceError("Pick Easy, Medium or Hard.");
  if (room.players.filter((p) => p.seat !== null).length >= MAX_SEATS) {
    throw new RoomServiceError("This table is full.");
  }

  let seat: SeatNumber | null;
  if (options.seat === undefined || options.seat === null) {
    seat = freeSeat(room);
  } else {
    const n = Number(options.seat);
    if (!Number.isInteger(n) || n < 0 || n >= MAX_SEATS) throw new RoomServiceError("That seat doesn't exist.");
    if (room.players.some((p) => p.seat === n)) throw new RoomServiceError("That seat is already taken.");
    if (seatKeptFor(room, n)) throw new RoomServiceError("That seat is being kept for someone else.");
    seat = n as SeatNumber;
  }
  if (seat === null) throw new RoomServiceError("This table is full.");

  let character: RegularId;
  if (options.character === undefined || options.character === null) {
    const free = REGULARS.filter((c) => c.ready && !characterHolder(room, c.id));
    if (!free.length) throw new RoomServiceError("Every Regular is already playing at this table.");
    character = randomPick(free).id;
  } else {
    // The Regulars only: a premium character is for the player who has it.
    if (!isRegular(options.character) || !isPlayableCharacter(options.character)) throw new RoomServiceError("That character isn't available.");
    if (characterHolder(room, options.character)) {
      throw new RoomServiceError(`${characterById(options.character)?.name ?? "That Regular"} is already playing at this table. Pick another Regular.`, "character-taken");
    }
    character = options.character;
  }

  const bot = placeBot(room, seat, character, { difficulty: options.difficulty });
  postSystemMessage(room, `${bot.displayName} sat down as an AI player`);
  logAiEvent(room, options.difficulty, "seated");
  return bot;
}

/** The Back Room's last opponent, in the seat across the table. Only the
 * Back Room itself calls this: nobody can ask for it. */
export function seatBoss(room: RoomState, seat: SeatNumber): Player {
  const bot = placeBot(room, seat, "tycoon", { difficulty: "hard", boss: true });
  logAiEvent(room, "hard", "seated");
  return bot;
}

function placeBot(room: RoomState, seat: SeatNumber, character: CharacterId, info: BotInfo): Player {
  const chips = botBuyIn(room);
  const bot: Player = {
    id: generatePlayerId(),
    displayName: botName(room, character),
    isHost: false,
    // Always here: an AI player never drops, so it never holds up a deal.
    connectionStatus: "connected",
    chips,
    seat,
    hasBoughtIn: true,
    sittingOut: false,
    handStatus: "waiting",
    currentBet: 0,
    totalCommittedThisHand: 0,
    hasActedThisStreet: false,
    holeCards: [],
    holeCardsRevealed: false,
    handHistory: [],
    character,
    bot: info,
  };
  room.players.push(bot);
  room.ledger.push({
    id: `ledger-bot-${Date.now()}-${generateRequestId().slice(0, 6)}`,
    playerId: bot.id,
    type: "initial-buy-in",
    amount: chips,
    balanceAfter: chips,
    createdAt: Date.now(),
    note: "AI player",
  });
  return bot;
}

/** Whether an AI player's name is its Regular's (with or without a number). */
function nameFits(bot: Player): boolean {
  const base = characterById(bot.character ?? "ace")?.name ?? "Bot";
  return bot.displayName === base || bot.displayName.startsWith(base + " ");
}

const holdsRegular = (p: Player, character: CharacterId) => p.character === character || p.pendingCharacter === character;

/**
 * A player picks a Regular (from the table's picker, or when joining). People
 * come first: if AI players are the only ones with it, they move to another
 * free Regular so the person can have it. Between hands that happens
 * straight away; an AI player dealt into the hand being played keeps its
 * look until it's over and changes at the next deal, which is when the
 * person's pick takes over too. With no other Regular free for it, the
 * pick is refused as before. Everything else is setPlayerCharacter's.
 */
export function pickRegular(room: RoomState, playerId: string, character: unknown): void {
  const player = room.players.find((p) => p.id === playerId);
  if (player && !player.bot && isPlayableCharacter(character)) {
    const others = room.players.filter((p) => p.id !== playerId && holdsRegular(p, character));
    if (others.length && others.every((p) => p.bot)) {
      for (const bot of others) makeWay(room, bot, player, character);
      if (others.some((bot) => bot.character === character)) {
        // Still on its seat this hand: the person's from the next deal.
        player.pendingCharacter = character;
        return;
      }
    }
  }
  setPlayerCharacter(room, playerId, character);
}

/** Moves an AI player off the Regular `wanted`, for `person`. */
function makeWay(room: RoomState, bot: Player, person: Player, wanted: CharacterId): void {
  // Already moving off it at the next deal.
  if (bot.character === wanted && bot.pendingCharacter && bot.pendingCharacter !== wanted) return;
  const heldByAnyone = (c: CharacterId) => room.players.some((p) => p.id !== bot.id && holdsRegular(p, c));
  const free = REGULARS.filter((c) => c.ready && c.id !== wanted && !heldByAnyone(c.id)).map((c) => c.id);
  // Nothing free: it takes the person's old Regular (they swap), unless
  // that's a premium character, which no AI player plays.
  const swap = !free.length && isRegular(person.character) && person.character !== wanted && !person.pendingCharacter ? person.character : null;
  const next = free.length ? randomPick(free) : swap;
  if (!next) {
    throw new RoomServiceError(`${characterById(wanted)?.name ?? "That Regular"} is already playing at this table. Pick another Regular.`, "character-taken");
  }
  const oldName = bot.displayName;
  const wantedName = characterById(wanted)?.name ?? wanted;
  // Changes now unless its look (or, in a swap, the person's) is in the
  // hand being played: then both change at the next deal.
  if (inThisHand(room, bot) || (next === swap && inThisHand(room, person))) {
    bot.pendingCharacter = next;
    if (next === swap) person.pendingCharacter = wanted;
    postSystemMessage(room, `${oldName} will change Regulars after this hand, so ${person.displayName} can be ${wantedName}`);
    return;
  }
  bot.character = next;
  bot.pendingCharacter = undefined;
  bot.displayName = botName(room, next, bot.id);
  postSystemMessage(room, `${oldName} is now ${bot.displayName}, so ${person.displayName} can be ${wantedName}`);
}

function unseat(room: RoomState, botId: string): void {
  const bot = room.players.find((p) => p.id === botId);
  if (bot) dropPlayer(room, bot);
  if (room.seatClaims) room.seatClaims = room.seatClaims.filter((c) => c.playerId !== botId);
}

/** The host takes an AI player off the table: straight away, or — when
 * it's in the hand being played, whose pot its chips are part of — once
 * that hand is over. */
export function removeBot(room: RoomState, botId: string): "removed" | "leaving" {
  const bot = room.players.find((p) => p.id === botId);
  if (!bot) throw new RoomServiceError("Player not found in this room.");
  if (!bot.bot) throw new RoomServiceError("That player isn't an AI player.");
  if (inThisHand(room, bot)) {
    if (!bot.bot.leaving) {
      bot.bot.leaving = true;
      bot.movingTo = undefined;
      postSystemMessage(room, `${bot.displayName} will leave after this hand`);
    }
    return "leaving";
  }
  unseat(room, botId);
  postSystemMessage(room, `${bot.displayName} left the table`);
  return "removed";
}

/** When each table's last hand ended, as first seen here (for the
 * departure wait). */
const handEnds = new Map<string, { hand: number; at: number }>();

const outOfChips = (bot: Player) => bot.chips <= 0 && !(bot.pendingChipTopUp && bot.pendingChipTopUp > 0);

/** AI players who run out don't leave: the host has them buy back in, or
 * it's the Back Room's boss with a case still to open. */
const comesBack = (room: RoomState) => Boolean(room.settings.botRebuy) || (room.run?.cases ?? 0) > 0;

function rebuying(room: RoomState, bot: Player): boolean {
  return comesBack(room) && !bot.bot?.leaving && outOfChips(bot);
}

function departing(room: RoomState, bot: Player): boolean {
  return Boolean(bot.bot?.leaving) || (outOfChips(bot) && !comesBack(room));
}

/** Buys a busted AI player back in, as a person's approved buy-in would: on
 * its stack between hands, or (should a hand be on already, dealt without
 * it) from the next deal. */
function rebuy(room: RoomState, bot: Player): void {
  const { run } = room;
  const amount = run ? SECOND_CASE : botBuyIn(room);
  const later = room.status === "in-hand";
  if (later) bot.pendingChipTopUp = (bot.pendingChipTopUp ?? 0) + amount;
  else bot.chips += amount;
  bot.sittingOut = false;
  room.ledger.push({
    id: `ledger-bot-${Date.now()}-${generateRequestId().slice(0, 6)}`,
    playerId: bot.id,
    type: "additional-buy-in",
    amount,
    balanceAfter: bot.chips + (later ? amount : 0),
    createdAt: Date.now(),
    note: "AI player rebuy",
  });
  if (bot.bot) logAiEvent(room, bot.bot.difficulty, "rebuys");
  if (run) {
    run.cases = Math.max(0, (run.cases ?? 1) - 1);
    postSystemMessage(room, `${bot.displayName} opens the second case: ${amount.toLocaleString()} more`);
    return;
  }
  postSystemMessage(room, `${bot.displayName} is out of chips and bought back in for ${amount.toLocaleString()} chips`);
}

/**
 * AI players that have to go — asked to by the host, or out of chips (unless
 * the host has them buy back in) — go once nothing of theirs is still in
 * play: after the hand has had its moment on screen, or as soon as the next
 * hand is dealt without them. Until then they're kept out of the next deal.
 * Those buying back in do so the same way, a little sooner. Run before
 * every broadcast; does nothing at a table without AI players.
 */
export function tidyBots(room: RoomState, now: number = Date.now()): void {
  const bots = room.players.filter((p) => p.bot);
  if (!bots.length) return;
  // At the Academy nobody runs out: everyone starts each hand afresh.
  if (room.academy) return;
  // A Back Room game that's over: whoever lost is still there to be told so.
  if (room.run && room.run.status !== "playing") return;
  // One that made way for a person took its new Regular at the deal: its
  // name goes with it.
  for (const bot of bots) {
    if (nameFits(bot)) continue;
    const oldName = bot.displayName;
    bot.displayName = botName(room, bot.character ?? "ace", bot.id);
    postSystemMessage(room, `${oldName} is now ${bot.displayName}`);
  }
  if (room.hand.phase === "hand-complete") {
    const ended = handEnds.get(room.id);
    if (!ended || ended.hand !== room.hand.handNumber) handEnds.set(room.id, { hand: room.hand.handNumber, at: now });
  }
  for (const bot of bots) {
    if (inThisHand(room, bot)) continue;
    if (rebuying(room, bot)) {
      if (room.hand.phase === "hand-complete" && now < (handEnds.get(room.id)?.at ?? now) + rebuyAfter(room)) continue;
      rebuy(room, bot);
      continue;
    }
    if (!departing(room, bot)) continue;
    if (room.hand.phase === "hand-complete") {
      // Still on screen with the result: not dealt in again, gone shortly.
      bot.sittingOut = true;
      if (now < (handEnds.get(room.id)?.at ?? now) + BOT_DEPARTURE_MS) continue;
    }
    const busted = !bot.bot?.leaving;
    if (busted && bot.bot) logAiEvent(room, bot.bot.difficulty, "busted");
    unseat(room, bot.id);
    postSystemMessage(room, busted ? `${bot.displayName} is out of chips and left the table` : `${bot.displayName} left the table`);
  }
}

/** When the next departure (or rebuy) is due, if any AI player is waiting
 * to go or to buy back in. */
export function nextBotDeparture(room: RoomState): number | null {
  if (room.hand.phase !== "hand-complete" || room.academy) return null;
  const ended = handEnds.get(room.id);
  if (!ended || ended.hand !== room.hand.handNumber) return null;
  const waiting = room.players.filter((p) => p.bot && !inThisHand(room, p));
  if (waiting.some((p) => rebuying(room, p))) return ended.at + rebuyAfter(room);
  return waiting.some((p) => departing(room, p)) ? ended.at + BOT_DEPARTURE_MS : null;
}

export function forgetBotDepartures(roomId: string): void {
  handEnds.delete(roomId);
}
