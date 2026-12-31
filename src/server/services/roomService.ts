import type { BuyInSummary, ClientRoomView, Player, PublicPlayer, RoomSettings, RoomState, SeatNumber } from "@/lib/types";
import { MAX_SEATS } from "@/lib/types";
import { characterById, isPlayableCharacter, type CharacterId } from "@/lib/characters";
import { isLocked } from "@/lib/entitlements";
import { MAX_BIG_BLIND, MAX_SMALL_BLIND, validateBlinds } from "@/lib/blinds";
import { MAX_TURN_SECONDS, MIN_TURN_SECONDS } from "@/lib/roomLimits";
import { STAGES } from "@/lib/backRoom";
import { roomStore } from "./roomStore";
import { generatePlayerId, generatePlayerToken, generateRoomId } from "@/server/utils/ids";

export class RoomServiceError extends Error {
  /** Machine-readable kind, for the few errors a client reacts to specifically. */
  constructor(message: string, readonly code?: "name-taken" | "character-taken" | "character-locked" | "vip-pass" | "academy-locked") {
    super(message);
  }
}

const DEFAULT_SETTINGS: RoomSettings = {
  roomName: "Poker Night",
  smallBlind: 25,
  bigBlind: 50,
  minBuyIn: null,
  maxBuyIn: null,
  allowAdditionalBuyIns: true,
  allowJoinDuringHand: true,
  turnTimeLimitSeconds: 30,
  runItTwiceEnabled: true,
  autoDeal: false,
  botRebuy: false,
  botTalk: true,
};

function sanitizeSettings(partial: Partial<RoomSettings>): RoomSettings {
  const merged = { ...DEFAULT_SETTINGS, ...partial };
  // Blinds are rejected, not quietly "fixed": a negative, blank, fractional or
  // inverted value is a mistake the host should hear about, and silently
  // turning it into something else would change the game without telling them.
  const blindErrors = validateBlinds(Number(merged.smallBlind), Number(merged.bigBlind));
  const blindProblem = blindErrors.smallBlind
    ? `Small blind: ${blindErrors.smallBlind}`
    : blindErrors.bigBlind
      ? `Big blind: ${blindErrors.bigBlind}`
      : null;
  if (blindProblem) throw new RoomServiceError(blindProblem);

  // Same for the turn timer: a blank field used to arrive as 0 and be turned
  // into the 5-second minimum, which the host only found out about when
  // players started timing out.
  const turnSeconds = Number(merged.turnTimeLimitSeconds);
  if (!Number.isFinite(turnSeconds) || turnSeconds < MIN_TURN_SECONDS || turnSeconds > MAX_TURN_SECONDS) {
    throw new RoomServiceError(`Turn time limit must be between ${MIN_TURN_SECONDS} and ${MAX_TURN_SECONDS} seconds.`);
  }

  const minBuyIn = merged.minBuyIn == null ? null : clampPositiveInt(merged.minBuyIn, 1, 100_000_000);
  const maxBuyIn = merged.maxBuyIn == null ? null : clampPositiveInt(merged.maxBuyIn, 1, 100_000_000);
  // A minimum above the maximum leaves no amount anyone is allowed to buy in for.
  if (minBuyIn != null && maxBuyIn != null && minBuyIn > maxBuyIn) {
    throw new RoomServiceError("Minimum buy-in can't be more than the maximum buy-in.");
  }

  return {
    roomName: (String(merged.roomName ?? "").trim() || "Poker Night").slice(0, 60),
    smallBlind: clampPositiveInt(merged.smallBlind, 1, MAX_SMALL_BLIND),
    bigBlind: clampPositiveInt(merged.bigBlind, 1, MAX_BIG_BLIND),
    minBuyIn,
    maxBuyIn,
    allowAdditionalBuyIns: Boolean(merged.allowAdditionalBuyIns),
    allowJoinDuringHand: Boolean(merged.allowJoinDuringHand),
    turnTimeLimitSeconds: Math.floor(turnSeconds),
    runItTwiceEnabled: Boolean(merged.runItTwiceEnabled),
    autoDeal: Boolean(merged.autoDeal),
    botRebuy: Boolean(merged.botRebuy),
    botTalk: merged.botTalk !== false,
  };
}


function clampPositiveInt(value: number | null | undefined, min: number, max: number): number {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function sanitizeDisplayName(name: string): string {
  const trimmed = (name ?? "").trim().slice(0, 24);
  return trimmed.length > 0 ? trimmed : "Player";
}

function occupiedSeatCount(room: RoomState): number {
  return room.players.filter((p) => p.seat !== null).length;
}

function makePlayer(id: string, displayName: string, seat: SeatNumber | null, isHost: boolean): Player {
  return {
    id,
    displayName,
    isHost,
    connectionStatus: "connected",
    chips: 0,
    seat,
    hasBoughtIn: false,
    sittingOut: false,
    handStatus: "waiting",
    currentBet: 0,
    totalCommittedThisHand: 0,
    hasActedThisStreet: false,
    holeCards: [],
    holeCardsRevealed: false,
    handHistory: [],
    character: null,
  };
}

export function createRoom(displayName: string, settingsPartial: Partial<RoomSettings>): {
  room: RoomState;
  playerId: string;
  playerToken: string;
} {
  let roomId = generateRoomId();
  while (roomStore.has(roomId)) roomId = generateRoomId();

  const playerId = generatePlayerId();
  const playerToken = generatePlayerToken();
  const player = makePlayer(playerId, sanitizeDisplayName(displayName), 0, true);

  const room: RoomState = {
    id: roomId,
    createdAt: Date.now(),
    hostPlayerId: playerId,
    settings: sanitizeSettings(settingsPartial),
    status: "lobby",
    players: [player],
    buyInRequests: [],
    ledger: [],
    chatMessages: [],
    hand: {
      phase: "waiting",
      handNumber: 0,
      dealerSeat: 0,
      smallBlindSeat: null,
      bigBlindSeat: null,
      communityCards: [],
      pots: [],
      currentBetAmount: 0,
      minRaiseAmount: 0,
      activePlayerId: null,
      turnDeadline: null,
      lastAggressorId: null,
      result: null,
    },
  };

  roomStore.set(roomId, room);
  roomStore.registerToken(roomId, playerToken, playerId);
  return { room, playerId, playerToken };
}

export function joinRoom(
  roomId: string,
  displayName: string,
  playerToken?: string
): { room: RoomState; playerId: string; playerToken: string; reconnected: boolean } {
  const room = roomStore.get(roomId.toUpperCase());
  if (!room) throw new RoomServiceError("Room not found.");

  if (playerToken) {
    const existingPlayerId = roomStore.resolveToken(room.id, playerToken);
    const existingPlayer = existingPlayerId ? room.players.find((p) => p.id === existingPlayerId) : undefined;
    if (existingPlayer) {
      existingPlayer.connectionStatus = "connected";
      return { room, playerId: existingPlayer.id, playerToken, reconnected: true };
    }
  }

  if (room.run) throw new RoomServiceError("That table's in the Back Room: one person at a time.");
  if (room.academy) throw new RoomServiceError("That's a practice table at the Academy: one person at a time.");

  if (room.status === "in-hand" && !room.settings.allowJoinDuringHand) {
    throw new RoomServiceError("This room isn't accepting new players while a hand is in progress.");
  }

  // No spectator mode: without an open seat there's nothing for a new
  // arrival to do here, so the table itself is closed to them.
  if (occupiedSeatCount(room) >= MAX_SEATS) {
    throw new RoomServiceError("This table is full.");
  }

  const sanitizedName = sanitizeDisplayName(displayName);
  const holder = room.players.find((p) => p.displayName.toLowerCase() === sanitizedName.toLowerCase());
  // Not "taken" in the usual sense: there's no person to ask for that seat back.
  if (holder?.bot) {
    throw new RoomServiceError("That name belongs to an AI player at this table. Pick another name.");
  }
  if (holder) {
    throw new RoomServiceError("That name is already taken at this table.", "name-taken");
  }

  const playerId = generatePlayerId();
  const token = generatePlayerToken();
  // Joining puts you in the room, not in a seat — sitting down is a
  // separate, explicit, server-validated action (see takeSeat below).
  const player = makePlayer(playerId, sanitizedName, null, false);
  room.players.push(player);
  roomStore.registerToken(room.id, token, playerId);

  return { room, playerId, playerToken: token, reconnected: false };
}

/** Dealt into the hand being played, still in it or not: their seat, cards
 * and chips are part of it until it's over. */
export function dealtIn(room: RoomState, player: Player): boolean {
  return room.status === "in-hand" && (player.handStatus === "active" || player.handStatus === "all-in" || player.handStatus === "folded");
}

/** Whoever a free seat is being kept for: they move there when the hand's over. */
export function seatKeptFor(room: RoomState, seat: number, exceptId?: string): Player | undefined {
  return room.players.find((p) => p.movingTo === seat && p.id !== exceptId);
}

/** Seats a player at a specific, empty seat, or moves them there from the one
 * they have: between hands only, since the blinds and the order of play in a
 * running hand go by seat. Fully server-validated — the client only ever
 * suggests a seat, never decides whether it's actually available.
 * Synchronous, so there's no window for two requests to race each other onto
 * the same seat. */
export function takeSeat(room: RoomState, playerId: string, seat: SeatNumber): "seated" | "moved" {
  if (!Number.isInteger(seat) || seat < 0 || seat >= MAX_SEATS) {
    throw new RoomServiceError("That seat doesn't exist.");
  }
  const player = room.players.find((p) => p.id === playerId);
  if (!player) throw new RoomServiceError("You're not in this room.");
  if (player.seat === seat) throw new RoomServiceError("You're already in that seat.");
  const moving = player.seat !== null;
  if (moving && room.status === "in-hand") {
    throw new RoomServiceError("You can change seats once this hand is over.");
  }
  const taken = room.players.some((p) => p.seat === seat);
  if (taken) {
    throw new RoomServiceError("That seat is already taken.");
  }
  if (seatKeptFor(room, seat, playerId)) throw new RoomServiceError("That seat is being kept for someone else.");
  player.seat = seat;
  // Where they wanted to be, whatever else was on the way.
  player.movingTo = undefined;
  player.seatAsk = undefined;
  return moving ? "moved" : "seated";
}

/** Whoever else at this table has this Regular: as their look, or as a
 * pick waiting for the next deal (they still wear the old one until then,
 * so both are theirs). One Regular per player at a table. */
export function characterHolder(room: RoomState, character: CharacterId, playerId?: string): Player | undefined {
  return room.players.find((p) => p.id !== playerId && (p.character === character || p.pendingCharacter === character));
}

/** Every Regular someone at this table has, for a picker that opens before
 * its player has joined. Just which ones: who holds them is for the table.
 * AI players' don't count: a person who picks one gets it (pickRegular). */
export function takenCharacters(room: RoomState): CharacterId[] {
  const taken = new Set<CharacterId>();
  for (const p of room.players) {
    if (p.bot) continue;
    if (p.character) taken.add(p.character);
    if (p.pendingCharacter) taken.add(p.pendingCharacter);
  }
  return [...taken];
}

/** Sets the Regular a player appears as. Cosmetic only — nothing in the hand
 * engine reads it. A player who is dealt into the hand that's running keeps
 * their current look until the next deal (startHand applies the pending
 * pick); anyone else changes straight away. Passing null clears it. Each
 * Regular plays for one player at a table: one someone else has is refused.
 * So is a premium or earned character this player hasn't unlocked: every way of
 * picking one comes through here, whatever the client sent. */
export function setPlayerCharacter(room: RoomState, playerId: string, character: unknown): void {
  const player = room.players.find((p) => p.id === playerId);
  if (!player) throw new RoomServiceError("You're not in this room.");
  if (character !== null && !isPlayableCharacter(character)) {
    throw new RoomServiceError("That character isn't available.");
  }
  if (character !== null && isLocked(character, player.unlocks)) {
    const { name, earned } = characterById(character)!;
    throw new RoomServiceError(earned ? `${name} has to be won: beat everyone in the Back Room first.` : `${name} is a limited edition, and it isn't yours to play.`, "character-locked");
  }
  if (character !== null && characterHolder(room, character, playerId)) {
    throw new RoomServiceError(`${characterById(character)?.name ?? "That Regular"} is already playing at this table. Pick another Regular.`, "character-taken");
  }
  if (dealtIn(room, player)) {
    player.pendingCharacter = character === (player.character ?? null) ? undefined : character;
  } else {
    player.character = character;
    player.pendingCharacter = undefined;
  }
}

export function getRoomOrThrow(roomId: string): RoomState {
  const room = roomStore.get(roomId);
  if (!room) throw new RoomServiceError("Room not found.");
  return room;
}

export function assertHost(room: RoomState, playerId: string): void {
  if (room.hostPlayerId !== playerId) {
    throw new RoomServiceError("Only the room host can do that.");
  }
}

export function toPublicPlayer(player: Player, revealTo: "self" | "everyone" | "none"): PublicPlayer {
  const shouldRevealCards = revealTo === "everyone" || revealTo === "self" || player.holeCardsRevealed;
  const { holeCards, handHistory: _handHistory, pendingCharacter, unlocks: _unlocks, seatAsk, ...rest } = player;
  return {
    ...rest,
    // A question between them and the host (buildClientView adds the host).
    ...(revealTo === "self" && seatAsk !== undefined ? { seatAsk } : {}),
    // A pick waiting for the next deal is the picker's own business.
    ...(revealTo === "self" && pendingCharacter ? { pendingCharacter } : {}),
    holeCards: shouldRevealCards ? holeCards : [],
    hasHoleCards: holeCards.length > 0,
  };
}

/** Ghost's rule in the Back Room: until the flop (or an all-in, when the
 * cards go over), a player's second card is face down to them too. */
function inTheDark(room: RoomState, player: Player): boolean {
  return (
    !!room.run && STAGES[room.run.stage].rule === "dark" &&
    room.status === "in-hand" && room.hand.phase === "preflop" && !player.holeCardsRevealed
  );
}

/** Everyone's buy-ins, from the ledger: those at the table by seat, then
 * those who've left. */
export function buyInSummary(room: RoomState): BuyInSummary[] {
  const row = (playerId: string, name: string, stack: number): BuyInSummary => {
    const buys = room.ledger
      .filter((e) => e.playerId === playerId && (e.type === "initial-buy-in" || e.type === "additional-buy-in"))
      .map((e) => ({ amount: e.amount, at: e.createdAt }));
    return { playerId, name, buys, total: buys.reduce((s, b) => s + b.amount, 0), stack };
  };
  return [
    ...[...room.players].sort((a, b) => (a.seat ?? MAX_SEATS) - (b.seat ?? MAX_SEATS)).map((p) => ({
      ...row(p.id, p.displayName, p.chips + (p.pendingChipTopUp ?? 0) + (room.status === "in-hand" ? p.totalCommittedThisHand : 0)),
      ...(p.bot && { bot: true }),
    })),
    ...(room.departed ?? []).map((d) => ({ ...row(d.playerId, d.name, d.chips), left: true, ...(d.bot && { bot: true }) })),
  ];
}

/** Takes a player out of the room, keeping what the buy-in sheet needs. */
export function dropPlayer(room: RoomState, player: Player): void {
  room.players = room.players.filter((p) => p.id !== player.id);
  if (player.hasBoughtIn) {
    const { id, displayName, chips, pendingChipTopUp = 0, bot } = player;
    (room.departed ??= []).push({ playerId: id, name: displayName, chips: chips + pendingChipTopUp, ...(bot && { bot: true }) });
  }
}

export function buildClientView(room: RoomState, viewerPlayerId: string | null): ClientRoomView {
  const { players, departed: _departed, assist, ...rest } = room;
  const viewer = viewerPlayerId ? players.find((p) => p.id === viewerPlayerId) : undefined;
  const seen = !viewer ? [] : inTheDark(room, viewer) ? viewer.holeCards.slice(0, 1) : viewer.holeCards;
  return {
    ...rest,
    // Only their own: the ledger gains a line per player every hand, and
    // the whole table's would make every update bigger as the night goes on.
    ledger: viewer ? rest.ledger.filter((e) => e.playerId === viewer.id) : [],
    // G-Money's own business, unless it's on with other people here.
    ...(assist && (assist.open || assist.by === viewer?.id) && { assist }),
    ...(viewer && !room.run && !room.academy && { buyIns: buyInSummary(room) }),
    players: players.map((p) =>
      p.id === viewerPlayerId
        ? { ...toPublicPlayer(p, "self"), holeCards: seen }
        : viewerPlayerId === room.hostPlayerId && p.seatAsk !== undefined
          ? { ...toPublicPlayer(p, "none"), seatAsk: p.seatAsk }
          : toPublicPlayer(p, "none")
    ),
    you: {
      playerId: viewerPlayerId,
      holeCards: seen,
      handHistory: viewer?.handHistory ?? [],
      unlocks: viewer?.unlocks ?? [],
    },
    stateVersion: roomStore.getVersion(room.id),
    serverNow: Date.now(),
  };
}

export function updateSettings(room: RoomState, partial: Partial<RoomSettings>): void {
  const next = sanitizeSettings({ ...room.settings, ...partial });
  // Changing the blinds under a hand that's already posted them would change
  // its minimum raise and street resets mid-hand; wait for the next one.
  if (
    room.status === "in-hand" &&
    (next.smallBlind !== room.settings.smallBlind || next.bigBlind !== room.settings.bigBlind)
  ) {
    throw new RoomServiceError("Blinds can only be changed between hands.");
  }
  room.settings = next;
}

export function transferOwnership(room: RoomState, toPlayerId: string): void {
  const target = room.players.find((p) => p.id === toPlayerId);
  if (!target) throw new RoomServiceError("Player not found in this room.");
  if (target.bot) throw new RoomServiceError("AI players can't be the host.");
  const currentHost = room.players.find((p) => p.id === room.hostPlayerId);
  if (currentHost) currentHost.isHost = false;
  target.isHost = true;
  room.hostPlayerId = target.id;
}

/**
 * Removes a player from the room. Never one who's in the hand being played:
 * that would either corrupt a pot an all-in player is still eligible to win,
 * or force-fold an active player out from under them without any warning.
 * seeOff (seatService.ts) has them go once it's over instead.
 */
export function removePlayer(room: RoomState, playerId: string): void {
  const player = room.players.find((p) => p.id === playerId);
  if (!player) throw new RoomServiceError("Player not found in this room.");

  if (dealtIn(room, player)) {
    throw new RoomServiceError("Can't remove a player while a hand is in progress — wait until the hand finishes.");
  }

  dropPlayer(room, player);
  room.buyInRequests = room.buyInRequests.filter((r) => r.playerId !== playerId || r.status !== "pending");
  if (room.seatClaims) room.seatClaims = room.seatClaims.filter((c) => c.playerId !== playerId);

  // Never to an AI player: only a person can run the table.
  const people = room.players.filter((p) => !p.bot);
  if (room.hostPlayerId === playerId && people.length > 0) {
    // Prefer handing off to a seated player (an unseated one sorts last via the fallback).
    const next = [...people].sort((a, b) => (a.seat ?? MAX_SEATS) - (b.seat ?? MAX_SEATS))[0];
    transferOwnership(room, next.id);
  }
}
