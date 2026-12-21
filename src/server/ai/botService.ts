import type { Player, RoomState, SeatNumber } from "@/lib/types";
import { MAX_SEATS } from "@/lib/types";
import { CHARACTERS, characterById, isPlayableCharacter, type CharacterId } from "@/lib/characters";
import { isBotDifficulty } from "@/lib/bots";
import { RoomServiceError, characterHolder } from "@/server/services/roomService";
import { postSystemMessage } from "@/server/services/chatService";
import { generatePlayerId, generateRequestId } from "@/server/utils/ids";

/**
 * Seating and unseating AI players. An AI player is an ordinary seat with a
 * `bot` marker: chips bought in through the ledger like anyone's, one of the
 * Regulars as its look (and its way of playing), and dealt in by the hand
 * engine exactly like a person. Only how it decides is different, and that
 * lives in decide.ts and the driver (socket/botDriver.ts).
 */

/** A new AI player's stack, before the table's buy-in limits: 100 big blinds. */
const BOT_BUY_IN_BLINDS = 100;
/** An AI player that has to go (out of chips, or asked to) stays this long
 * after the hand ends, so everyone sees how it ended before its seat empties. */
export const BOT_DEPARTURE_MS = 5_000;

const randomPick = <T>(items: T[]): T => items[Math.floor(Math.random() * items.length)];

function freeSeat(room: RoomState): SeatNumber | null {
  for (let s = 0; s < MAX_SEATS; s++) {
    if (!room.players.some((p) => p.seat === s)) return s as SeatNumber;
  }
  return null;
}

function botBuyIn(room: RoomState): number {
  const { bigBlind, minBuyIn, maxBuyIn } = room.settings;
  let amount = bigBlind * BOT_BUY_IN_BLINDS;
  if (minBuyIn != null) amount = Math.max(amount, minBuyIn);
  if (maxBuyIn != null) amount = Math.min(amount, maxBuyIn);
  return Math.max(1, Math.min(100_000_000, Math.floor(amount)));
}

/** The Regular's own name, or with a number after it if a person has it. */
function botName(room: RoomState, character: CharacterId): string {
  const base = characterById(character)?.name ?? "Bot";
  const taken = (name: string) => room.players.some((p) => p.displayName.toLowerCase() === name.toLowerCase());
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
    seat = n as SeatNumber;
  }
  if (seat === null) throw new RoomServiceError("This table is full.");

  let character: CharacterId;
  if (options.character === undefined || options.character === null) {
    const free = CHARACTERS.filter((c) => c.ready && !characterHolder(room, c.id));
    if (!free.length) throw new RoomServiceError("Every Regular is already playing at this table.");
    character = randomPick(free).id;
  } else {
    if (!isPlayableCharacter(options.character)) throw new RoomServiceError("That character isn't available.");
    if (characterHolder(room, options.character)) {
      throw new RoomServiceError(`${characterById(options.character)?.name ?? "That Regular"} is already playing at this table. Pick another Regular.`, "character-taken");
    }
    character = options.character;
  }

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
    bot: { difficulty: options.difficulty },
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
  postSystemMessage(room, `${bot.displayName} sat down as an AI player`);
  return bot;
}

/** Dealt into the hand being played: its cards and chips are part of it. */
function inThisHand(room: RoomState, player: Player): boolean {
  return (
    room.status === "in-hand" &&
    (player.handStatus === "active" || player.handStatus === "all-in" || player.handStatus === "folded")
  );
}

function unseat(room: RoomState, botId: string): void {
  room.players = room.players.filter((p) => p.id !== botId);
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

function departing(bot: Player): boolean {
  return Boolean(bot.bot?.leaving) || (bot.chips <= 0 && !(bot.pendingChipTopUp && bot.pendingChipTopUp > 0));
}

/**
 * AI players that have to go — asked to by the host, or out of chips (they
 * don't buy back in) — go once nothing of theirs is still in play: after
 * the hand has had its moment on screen, or as soon as the next hand is
 * dealt without them. Until then they're kept out of the next deal. Run
 * before every broadcast; does nothing at a table without AI players.
 */
export function tidyBots(room: RoomState, now: number = Date.now()): void {
  const bots = room.players.filter((p) => p.bot);
  if (!bots.length) return;
  if (room.hand.phase === "hand-complete") {
    const ended = handEnds.get(room.id);
    if (!ended || ended.hand !== room.hand.handNumber) handEnds.set(room.id, { hand: room.hand.handNumber, at: now });
  }
  for (const bot of bots) {
    if (!departing(bot) || inThisHand(room, bot)) continue;
    if (room.hand.phase === "hand-complete") {
      // Still on screen with the result: not dealt in again, gone shortly.
      bot.sittingOut = true;
      if (now < (handEnds.get(room.id)?.at ?? now) + BOT_DEPARTURE_MS) continue;
    }
    const busted = !bot.bot?.leaving;
    unseat(room, bot.id);
    postSystemMessage(room, busted ? `${bot.displayName} is out of chips and left the table` : `${bot.displayName} left the table`);
  }
}

/** When the next departure is due, if any AI player is waiting to go. */
export function nextBotDeparture(room: RoomState): number | null {
  if (room.hand.phase !== "hand-complete") return null;
  const ended = handEnds.get(room.id);
  if (!ended || ended.hand !== room.hand.handNumber) return null;
  const waiting = room.players.some((p) => p.bot && departing(p) && !inThisHand(room, p));
  return waiting ? ended.at + BOT_DEPARTURE_MS : null;
}

export function forgetBotDepartures(roomId: string): void {
  handEnds.delete(roomId);
}
