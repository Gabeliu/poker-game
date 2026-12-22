import { expect } from "vitest";
import type { ActionRequest, ClientRoomView, RoomState } from "@/lib/types";
import type { BotDifficulty } from "@/lib/bots";
import type { CharacterId } from "@/lib/characters";
import { buildClientView, createRoom } from "@/server/services/roomService";
import { requestBuyIn, resolveBuyInRequest } from "@/server/services/buyInService";
import { roomStore } from "@/server/services/roomStore";
import { addBot, tidyBots } from "@/server/ai/botService";
import { decideAction, decideRunIt, type BotDecision } from "@/server/ai/decide";
import { PERSONALITIES, SKILL } from "@/server/ai/personalities";
import { observeTable, tableNotes } from "@/server/ai/observer";
import { chooseRunIt, continueRunout, startHand, submitAction } from "@/server/engine/handEngine";
import { Deck, createOrderedDeck, shuffleDeck } from "@/server/engine/deck";

/** A test table played straight through the hand engine — the same calls
 * the socket handlers and the bot driver make, minus the clock. */

export function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface TableSpec {
  bots: { character: CharacterId; difficulty: BotDifficulty }[];
  /** People besides the host, who play `humanPolicy`. */
  people?: number;
  /** The host plays too (bought in), or only watches from their seat. */
  hostPlays?: boolean;
  smallBlind?: number;
  bigBlind?: number;
  runItTwice?: boolean;
  buyIn?: number;
}

export function makeTable(spec: TableSpec): { room: RoomState; hostId: string; peopleIds: string[]; botIds: string[] } {
  const { room, playerId: hostId } = createRoom("Host", {
    smallBlind: spec.smallBlind ?? 25,
    bigBlind: spec.bigBlind ?? 50,
    runItTwiceEnabled: spec.runItTwice ?? true,
  });
  const peopleIds: string[] = [];
  const buyIn = spec.buyIn ?? 5000;
  // Everyone, AI players included, buys in for the same.
  room.settings.minBuyIn = buyIn;
  room.settings.maxBuyIn = buyIn;
  if (spec.hostPlays !== false) {
    requestBuyIn(room, hostId, buyIn, "initial");
    resolveBuyInRequest(room, room.buyInRequests.at(-1)!.id, true);
    peopleIds.push(hostId);
  }
  for (let i = 0; i < (spec.people ?? 0); i++) {
    const id = `person-${i}-${room.id}`;
    room.players.push({
      ...room.players[0], id, displayName: `Person ${i}`, isHost: false, seat: null, chips: 0, hasBoughtIn: false, character: null, handHistory: [],
    });
    const seat = [0, 1, 2, 3, 4, 5, 6, 7].find((s) => !room.players.some((p) => p.seat === s))!;
    room.players.find((p) => p.id === id)!.seat = seat as RoomState["players"][number]["seat"];
    requestBuyIn(room, id, buyIn, "initial");
    resolveBuyInRequest(room, room.buyInRequests.at(-1)!.id, true);
    peopleIds.push(id);
  }
  const botIds = spec.bots.map((b) => addBot(room, { difficulty: b.difficulty, character: b.character }).id);
  return { room, hostId, peopleIds, botIds };
}

/** Every chip at the table: stacks, plus what's in the pot while a hand is on
 * (once it's over the pot has been paid out, though the amounts stay noted). */
export const totalChips = (room: RoomState) =>
  room.players.reduce((sum, p) => sum + p.chips + (room.status === "in-hand" ? p.totalCommittedThisHand : 0), 0);

/** A plain person: check when free, call when it's cheap, otherwise fold. */
export function carefulPerson(view: ClientRoomView): ActionRequest {
  const me = view.players.find((p) => p.id === view.you.playerId)!;
  const owed = view.hand.currentBetAmount - me.currentBet;
  if (owed <= 0) return { action: "check" };
  return owed <= view.settings.bigBlind * 4 ? { action: "call" } : { action: "fold" };
}

export interface HandStats {
  actions: number;
  botActions: number;
  folds: number;
  allIns: number;
  runItDecisions: number;
  ranTwice: boolean;
  sidePots: number;
  showdown: boolean;
}

/** Shares the table's version counter with the real broadcasts, so the
 * observer sees each step as its own view. */
function announce(room: RoomState): void {
  roomStore.bumpVersion(room.id);
  observeTable(buildClientView(room, null));
}

export function playHand(
  room: RoomState,
  random: () => number,
  person: (view: ClientRoomView) => ActionRequest = carefulPerson,
  onBotDecision?: (botId: string, view: ClientRoomView, action: ActionRequest, decision: BotDecision) => void,
  /** Let AI players who have to go (out of chips) leave afterwards. */
  tidy = true
): HandStats {
  const deck = Deck.fromOrderedDraws(shuffleDeck(createOrderedDeck(), random));
  startHand(room, deck);
  const stats: HandStats = { actions: 0, botActions: 0, folds: 0, allIns: 0, runItDecisions: 0, ranTwice: false, sidePots: 0, showdown: false };
  announce(room);
  for (let step = 0; step < 500; step++) {
    if (room.hand.phase === "hand-complete") break;
    const decision = room.hand.runItDecision;
    if (decision) {
      stats.runItDecisions++;
      for (const id of decision.eligiblePlayerIds) {
        if (!room.hand.runItDecision || room.hand.runItDecision.choices[id]) continue;
        const p = room.players.find((x) => x.id === id)!;
        const choice = p.bot ? decideRunIt(PERSONALITIES[p.character!], random).choice : "once";
        expect(chooseRunIt(room, id, choice).ok).toBe(true);
      }
      stats.ranTwice ||= room.hand.runout?.runs === 2;
      announce(room);
      continue;
    }
    if (room.hand.runout) {
      continueRunout(room, deck);
      announce(room);
      continue;
    }
    const activeId = room.hand.activePlayerId;
    expect(activeId, "a hand in play always has someone to act").toBeTruthy();
    const actor = room.players.find((p) => p.id === activeId)!;
    const view = buildClientView(room, actor.id);
    let action: ActionRequest;
    if (actor.bot) {
      const d = decideAction(view, actor.id, PERSONALITIES[actor.character!], SKILL[actor.bot.difficulty], tableNotes(room.id), random);
      expect(d, "an AI player always has a move on its turn").not.toBeNull();
      action = d!.action;
      onBotDecision?.(actor.id, view, action, d!);
      stats.botActions++;
    } else {
      action = person(view);
    }
    if (action.action === "fold") stats.folds++;
    const res = submitAction(room, deck, actor.id, action, { paced: true });
    expect(res.ok, `${actor.displayName} tried ${JSON.stringify(action)}: ${res.error}`).toBe(true);
    if (actor.handStatus === "all-in") stats.allIns++;
    stats.actions++;
    announce(room);
  }
  expect(room.hand.phase, "every hand finishes").toBe("hand-complete");
  stats.sidePots = Math.max(0, room.hand.pots.length - 1);
  stats.showdown = Object.keys(room.hand.result?.revealedHands ?? {}).length >= 2;
  // Whoever has to go goes: seen at the end of the hand, then again once
  // the departure wait has passed.
  if (tidy) {
    tidyBots(room, Date.now());
    tidyBots(room, Date.now() + 60_000);
  }
  announce(room);
  return stats;
}
