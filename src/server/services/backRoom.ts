import type { Player, RoomState, SeatNumber } from "@/lib/types";
import { BLIND_LEVELS, STAGES, WILD_BLINDS, isStage, opponentsAt, type Stage } from "@/lib/backRoom";
import type { CharacterId } from "@/lib/characters";
import type { Entitlement } from "@/lib/entitlements";
import { RoomServiceError, createRoom, setPlayerCharacter } from "./roomService";
import { postSystemMessage } from "./chatService";
import { addBot, seatBoss } from "@/server/ai/botService";
import { chooseRunIt } from "@/server/engine/handEngine";
import { generateRequestId } from "@/server/utils/ids";

/**
 * Runs the Back Room (lib/backRoom.ts): seats the person and the Regular
 * they're up against, moves the blinds on, and says when it's over. The
 * hands themselves are ordinary ones; nothing in the engine knows about
 * this. Everything is decided between hands, once per finished hand.
 */

/** Where the others sit, from the person's seat 0: straight across first. */
const ACROSS: readonly SeatNumber[] = [4, 2, 6, 1, 7, 3, 5];

export function createBackRoom(displayName: string, stageIndex: unknown, character: unknown, unlocks: Entitlement[] = []): ReturnType<typeof createRoom> {
  if (!isStage(stageIndex)) throw new RoomServiceError("There's no such game in the Back Room.");
  const stage = STAGES[stageIndex];
  const [smallBlind, bigBlind] = BLIND_LEVELS[0];
  const made = createRoom(displayName, {
    roomName: "The Back Room",
    smallBlind,
    bigBlind,
    turnTimeLimitSeconds: stage.seconds,
    autoDeal: true,
    runItTwiceEnabled: stage.rule === "encore",
    allowAdditionalBuyIns: false,
    allowJoinDuringHand: false,
    botRebuy: false,
    botTalk: true,
  });
  const { room } = made;
  const me = room.players[0];
  if (unlocks.length) me.unlocks = unlocks;
  seatWith(room, me, stage.yours);
  try {
    // Never the look of whoever's across the table: one Regular each.
    if (stage.id === "house" || character !== stage.id) setPlayerCharacter(room, me.id, character ?? null);
  } catch {
    // An unknown Regular, or one they haven't unlocked: the table asks for another.
  }
  opponentsAt(stage, me.character).forEach((id, i) => {
    const bot = id === "tycoon" ? seatBoss(room, ACROSS[i]) : addBot(room, { seat: ACROSS[i], difficulty: stage.difficulty, character: id });
    room.ledger = room.ledger.filter((e) => e.playerId !== bot.id);
    seatWith(room, bot, stage.theirs);
  });
  // Who sat down is on screen already.
  room.chatMessages = [];
  room.run = { stage: stageIndex, status: "ready", level: 0, handsLeft: stage.every, hands: 0 };
  if (stage.rule === "vault") room.run.cases = 1;
  if (stage.rule === "wild") drawWildBlinds(room, Math.random);
  return made;
}

function seatWith(room: RoomState, player: Player, chips: number): void {
  player.chips = chips;
  player.hasBoughtIn = true;
  room.ledger.push({
    id: `ledger-run-${Date.now()}-${generateRequestId().slice(0, 6)}`,
    playerId: player.id,
    type: "initial-buy-in",
    amount: chips,
    balanceAfter: chips,
    createdAt: Date.now(),
  });
}

export function stageOf(room: RoomState): Stage | null {
  return room.run ? STAGES[room.run.stage] : null;
}

/** For what a host can do at an ordinary table and nobody can here. */
export function assertOpenTable(room: RoomState): void {
  if (room.run) throw new RoomServiceError("You can't do that in the Back Room.");
  if (room.academy) throw new RoomServiceError("You can't do that at the Academy.");
}

/** Which of the Regulars this person can't play as here: the ones across
 * the table (at an ordinary table an AI player would make way). */
export function assertRegularFree(room: RoomState, playerId: string, character: unknown): void {
  if (!room.run && !room.academy) return;
  // (Tycoon can sit across from Tycoon.)
  if (room.academy && character === "tycoon") return;
  if (room.players.some((p) => p.id !== playerId && p.character === (character as CharacterId))) {
    throw new RoomServiceError("That's who you're playing against. Pick another Regular.", "character-taken");
  }
}

/** Runs before every broadcast (see broadcast.ts): notices a hand has
 * finished, and works out what comes next. */
export function syncBackRoom(room: RoomState, random: () => number = Math.random): void {
  const { run } = room;
  const stage = stageOf(room);
  if (!run || !stage) return;
  if (run.status === "ready" && room.hand.handNumber > 0) run.status = "playing";
  if (run.status !== "playing") return;
  // Ace's encore: nobody's asked, every all-in is run twice.
  if (stage.rule === "encore" && room.hand.runItDecision) {
    for (const id of [...room.hand.runItDecision.eligiblePlayerIds]) chooseRunIt(room, id, "twice");
  }
  if (room.hand.phase !== "hand-complete" || room.hand.handNumber <= run.hands) return;

  run.hands = room.hand.handNumber;
  const me = room.players.find((p) => !p.bot);
  if (me && stage.rule === "vault") run.peak = Math.max(run.peak ?? stage.yours, me.chips);
  if (!me || me.chips <= 0) {
    run.status = "lost";
    return;
  }
  // (The owner has another case: tidyBots has it opened.)
  if (room.players.every((p) => !p.bot || p.chips <= 0) && !run.cases) {
    run.status = "won";
    return;
  }

  run.handsLeft -= 1;
  const up = run.handsLeft <= 0 && run.level < BLIND_LEVELS.length - 1;
  if (run.handsLeft <= 0) run.handsLeft = stage.every;
  if (up) run.level += 1;
  if (stage.rule === "wild") drawWildBlinds(room, random);
  else if (up) {
    setBlinds(room, 1);
    postSystemMessage(room, `Blinds are up: ${room.settings.smallBlind.toLocaleString()} / ${room.settings.bigBlind.toLocaleString()}`);
  }
}

function setBlinds(room: RoomState, times: number): void {
  const [small, big] = BLIND_LEVELS[room.run!.level];
  room.settings.smallBlind = small * times;
  room.settings.bigBlind = big * times;
}

function drawWildBlinds(room: RoomState, random: () => number): void {
  setBlinds(room, WILD_BLINDS[Math.floor(random() * WILD_BLINDS.length)]);
}
