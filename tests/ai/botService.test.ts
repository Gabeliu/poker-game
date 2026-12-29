import { beforeEach, describe, expect, it, vi } from "vitest";
import { RoomServiceError, buildClientView, createRoom, joinRoom, removePlayer, takeSeat, takenCharacters, transferOwnership, updateSettings } from "@/server/services/roomService";
import { requestBuyIn, resolveBuyInRequest } from "@/server/services/buyInService";
import { requestSeatClaim } from "@/server/services/seatClaimService";
import { logFinishedHand, readPlayLog, resetPlayLogForTests } from "@/server/services/playLog";
import { BOT_DEPARTURE_MS, BOT_REBUY_MS, addBot, nextBotDeparture, pickRegular, removeBot, tidyBots } from "@/server/ai/botService";
import { REGULARS, characterById } from "@/lib/characters";
import { getStartHandError } from "@/server/engine/seats";
import { startHand, submitAction } from "@/server/engine/handEngine";
import { Deck } from "@/server/engine/deck";
import { translateMessage } from "@/lib/i18n/messages";
import { clubOf, settleClub } from "@/server/services/clubService";
import type { RoomState } from "@/lib/types";

function tableWithHost(settings: Parameters<typeof createRoom>[1] = {}) {
  const { room, playerId } = createRoom("Host", { smallBlind: 25, bigBlind: 50, ...settings });
  requestBuyIn(room, playerId, 5000, "initial");
  resolveBuyInRequest(room, room.buyInRequests[0].id, true);
  return { room, hostId: playerId };
}

/** Plays a hand out with everyone folding to the big blind (or checking it down). */
function foldAround(room: RoomState, deck: Deck) {
  for (let i = 0; i < 40 && room.hand.phase !== "hand-complete"; i++) {
    const id = room.hand.activePlayerId!;
    const p = room.players.find((x) => x.id === id)!;
    const owed = room.hand.currentBetAmount - p.currentBet;
    expect(submitAction(room, deck, id, owed > 0 ? { action: "fold" } : { action: "check" }).ok).toBe(true);
  }
}

describe("adding AI players", () => {
  it("seats one like a player who has bought in: a free Regular, 100 big blinds, in the ledger and the chat", () => {
    const { room } = tableWithHost();
    const bot = addBot(room, { difficulty: "hard", seat: 4, character: "riot" });
    expect(bot).toMatchObject({
      seat: 4, character: "riot", displayName: "Riot", chips: 5000, hasBoughtIn: true,
      connectionStatus: "connected", isHost: false, bot: { difficulty: "hard" },
    });
    expect(room.ledger.at(-1)).toMatchObject({ playerId: bot.id, type: "initial-buy-in", amount: 5000 });
    expect(room.chatMessages.at(-1)?.text).toBe("Riot sat down as an AI player");
    expect(translateMessage("Riot sat down as an AI player", "zh")).toBe("Riot 作为 AI 玩家入座了");
  });

  it("takes the first open seat and any free Regular when none is chosen", () => {
    const { room } = tableWithHost();
    const taken = new Set([room.players[0].character]);
    for (let i = 0; i < 7; i++) {
      const bot = addBot(room, { difficulty: "medium" });
      expect(bot.seat).toBe(i + 1);
      expect(taken.has(bot.character)).toBe(false);
      taken.add(bot.character);
    }
    expect(() => addBot(room, { difficulty: "easy" })).toThrow("This table is full.");
  });

  it("keeps to the table's buy-in limits", () => {
    const { room } = tableWithHost();
    room.settings.maxBuyIn = 3000;
    expect(addBot(room, { difficulty: "easy" }).chips).toBe(3000);
    room.settings.maxBuyIn = null;
    room.settings.minBuyIn = 8000;
    expect(addBot(room, { difficulty: "easy" }).chips).toBe(8000);
  });

  it("refuses what isn't allowed", () => {
    const { room } = tableWithHost();
    room.players[0].character = "ghost";
    expect(() => addBot(room, { difficulty: "impossible" })).toThrow("Pick Easy, Medium or Hard.");
    expect(() => addBot(room, { difficulty: "easy", seat: 0 })).toThrow("That seat is already taken.");
    expect(() => addBot(room, { difficulty: "easy", seat: 9 })).toThrow("That seat doesn't exist.");
    expect(() => addBot(room, { difficulty: "easy", character: "ghost" })).toThrow(/Ghost is already playing/);
    expect(() => addBot(room, { difficulty: "easy", character: "nobody" })).toThrow("That character isn't available.");
  });

  it("gives an AI player a number when a person already has its Regular's name", () => {
    const { room } = tableWithHost();
    room.players[0].displayName = "Riot";
    expect(addBot(room, { difficulty: "easy", character: "riot" }).displayName).toBe("Riot 2");
  });

  it("can seat one while a hand is on: it's dealt in from the next hand", () => {
    const { room } = tableWithHost();
    addBot(room, { difficulty: "easy", seat: 1 });
    startHand(room, new Deck());
    const late = addBot(room, { difficulty: "easy", seat: 2 });
    expect(late.handStatus).toBe("waiting");
    expect(late.holeCards).toEqual([]);
  });
});

describe("taking AI players off", () => {
  it("goes straight away between hands", () => {
    const { room } = tableWithHost();
    const bot = addBot(room, { difficulty: "easy" });
    expect(removeBot(room, bot.id)).toBe("removed");
    expect(room.players.some((p) => p.id === bot.id)).toBe(false);
    expect(room.chatMessages.at(-1)?.text).toBe(`${bot.displayName} left the table`);
  });

  it("plays out a hand it's in, then isn't dealt the next and leaves", () => {
    const { room } = tableWithHost();
    const bot = addBot(room, { difficulty: "easy" });
    addBot(room, { difficulty: "easy" });
    const deck = new Deck();
    startHand(room, deck);
    expect(removeBot(room, bot.id)).toBe("leaving");
    expect(room.players.find((p) => p.id === bot.id)?.bot?.leaving).toBe(true);
    expect(room.chatMessages.at(-1)?.text).toBe(`${bot.displayName} will leave after this hand`);
    tidyBots(room);
    expect(room.players.some((p) => p.id === bot.id)).toBe(true);

    foldAround(room, deck);
    const now = Date.now();
    tidyBots(room, now);
    // Still there while the result is on screen, but out of the next deal.
    expect(room.players.find((p) => p.id === bot.id)?.sittingOut).toBe(true);
    expect(nextBotDeparture(room)).toBe(now + BOT_DEPARTURE_MS);
    tidyBots(room, now + BOT_DEPARTURE_MS);
    expect(room.players.some((p) => p.id === bot.id)).toBe(false);
  });

  it("leaves when the next hand is dealt without it, if that comes first", () => {
    const { room } = tableWithHost();
    const bot = addBot(room, { difficulty: "easy" });
    addBot(room, { difficulty: "easy" });
    const deck = new Deck();
    startHand(room, deck);
    removeBot(room, bot.id);
    foldAround(room, deck);
    tidyBots(room);
    startHand(room, new Deck());
    expect(room.players.find((p) => p.id === bot.id)?.holeCards).toEqual([]);
    tidyBots(room);
    expect(room.players.some((p) => p.id === bot.id)).toBe(false);
  });

  it("an AI player out of chips leaves after the hand", () => {
    const { room } = tableWithHost();
    const bot = addBot(room, { difficulty: "easy" });
    room.hand.phase = "hand-complete";
    bot.chips = 0;
    tidyBots(room, 1000);
    expect(room.players.some((p) => p.id === bot.id)).toBe(true);
    tidyBots(room, 1000 + BOT_DEPARTURE_MS);
    expect(room.players.some((p) => p.id === bot.id)).toBe(false);
    expect(room.chatMessages.at(-1)?.text).toBe(`${bot.displayName} is out of chips and left the table`);
    expect(translateMessage(`${bot.displayName} is out of chips and left the table`, "zh")).toBe(`${bot.displayName} 输光了筹码，离开了牌桌`);
  });

  it("only takes AI players", () => {
    const { room, hostId } = tableWithHost();
    expect(() => removeBot(room, hostId)).toThrow("That player isn't an AI player.");
    expect(() => removeBot(room, "nobody")).toThrow("Player not found in this room.");
  });
});

describe("AI players and the rest of the table", () => {
  it("are never the host", () => {
    const { room, hostId } = tableWithHost();
    const bot = addBot(room, { difficulty: "easy" });
    expect(() => transferOwnership(room, bot.id)).toThrow("AI players can't be the host.");
    // Handing on the host role when the host goes skips AI players.
    const { playerId: bea } = joinRoom(room.id, "Bea");
    room.players.find((p) => p.id === hostId)!.isHost = true;
    removePlayer(room, hostId);
    expect(room.hostPlayerId).toBe(bea);
  });

  it("keep their name: a person can't join as them or ask for their seat", () => {
    const { room } = tableWithHost();
    addBot(room, { difficulty: "easy", character: "zip" });
    let error: unknown;
    try {
      joinRoom(room.id, "zip");
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(RoomServiceError);
    expect((error as RoomServiceError).message).toBe("That name belongs to an AI player at this table. Pick another name.");
    // Not "name-taken": that would offer to ask for the seat back.
    expect((error as RoomServiceError).code).toBeUndefined();
    expect(() => requestSeatClaim(room, "Zip")).toThrow("That name belongs to an AI player at this table. Pick another name.");
  });

  it("count towards a full table", () => {
    const { room } = tableWithHost();
    for (let i = 0; i < 7; i++) addBot(room, { difficulty: "easy" });
    expect(() => joinRoom(room.id, "Late")).toThrow("This table is full.");
  });

  it("don't take a seat someone else wants", () => {
    const { room } = tableWithHost();
    const { playerId: bea } = joinRoom(room.id, "Bea");
    addBot(room, { difficulty: "easy", seat: 3 });
    expect(() => takeSeat(room, bea, 3)).toThrow("That seat is already taken.");
  });

  it("never play on their own: a hand needs a person dealt in", () => {
    const { room, hostId } = tableWithHost();
    const host = room.players.find((p) => p.id === hostId)!;
    addBot(room, { difficulty: "easy" });
    addBot(room, { difficulty: "easy" });
    expect(getStartHandError(room.players)).toBeNull();
    const playing = "A table with AI players needs at least one person playing to deal.";
    // The host stands up: only AI players are left seated.
    host.seat = null;
    expect(getStartHandError(room.players)).toBe(playing);
    // Seated but sitting out, or out of chips: still nobody playing.
    host.seat = 0;
    host.sittingOut = true;
    expect(getStartHandError(room.players)).toBe(playing);
    host.sittingOut = false;
    const chips = host.chips;
    host.chips = 0;
    expect(getStartHandError(room.players)).toBe(playing);
    host.chips = chips;
    expect(getStartHandError(room.players)).toBeNull();
    // And a person who's seated but offline holds things up as before.
    host.connectionStatus = "disconnected";
    expect(getStartHandError(room.players)).toBe("Waiting for all seated players to reconnect.");
  });

  it("show up as AI players in everyone's view, with nothing about how they think", () => {
    const { room, hostId } = tableWithHost();
    const bot = addBot(room, { difficulty: "medium" });
    const seen = buildClientView(room, hostId).players.find((p) => p.id === bot.id)!;
    expect(seen.bot).toEqual({ difficulty: "medium" });
    const people = buildClientView(room, hostId).players.filter((p) => p.id !== bot.id);
    expect(people.every((p) => p.bot === undefined)).toBe(true);
  });
});

describe("people come first for the Regulars", () => {
  const holders = (room: RoomState, c: string) => room.players.filter((p) => p.character === c || p.pendingCharacter === c);

  it("between hands, the AI player moves to a free Regular, and its name goes with it", () => {
    const { room, hostId } = tableWithHost();
    const bot = addBot(room, { difficulty: "medium", character: "riot" });
    pickRegular(room, hostId, "riot");
    const host = room.players.find((p) => p.id === hostId)!;
    expect(host.character).toBe("riot");
    expect(bot.character).not.toBe("riot");
    expect(characterById(bot.character!)?.ready).toBe(true);
    expect(holders(room, bot.character!)).toEqual([bot]);
    expect(bot.displayName).toBe(characterById(bot.character!)!.name);
    const line = `Riot is now ${bot.displayName}, so Host can be Riot`;
    expect(room.chatMessages.at(-1)?.text).toBe(line);
    expect(translateMessage(line, "zh")).toBe(`Riot 换成了 ${bot.displayName}，把 Riot 让给了 Host`);
  });

  it("an AI player in the hand being played keeps its look until the next deal, when both change", () => {
    const { room, hostId } = tableWithHost();
    const bot = addBot(room, { difficulty: "medium", character: "riot" });
    addBot(room, { difficulty: "easy", character: "ghost" });
    const deck = new Deck();
    startHand(room, deck);
    pickRegular(room, hostId, "riot");
    const host = room.players.find((p) => p.id === hostId)!;
    // Nothing changes on screen mid-hand.
    expect(bot.character).toBe("riot");
    expect(bot.displayName).toBe("Riot");
    expect(host.character).not.toBe("riot");
    expect(host.pendingCharacter).toBe("riot");
    const next = bot.pendingCharacter!;
    expect(next && next !== "riot" && next !== "ghost").toBeTruthy();
    const line = "Riot will change Regulars after this hand, so Host can be Riot";
    expect(room.chatMessages.at(-1)?.text).toBe(line);
    expect(translateMessage(line, "zh")).toBe("Riot 打完这手就换个常客，把 Riot 让给 Host");
    // Others see neither pick early.
    const seen = buildClientView(room, bot.id).players;
    expect(seen.find((p) => p.id === hostId)?.pendingCharacter).toBeUndefined();
    // Another person can't have what the AI player is moving to.
    const { playerId: bea } = joinRoom(room.id, "Bea");
    pickRegular(room, bea, next);
    expect(room.players.find((p) => p.id === bea)!.character).toBe(next);
    expect(bot.pendingCharacter).not.toBe(next);
    foldAround(room, deck);
    startHand(room, new Deck());
    tidyBots(room);
    expect(host.character).toBe("riot");
    expect(bot.character).not.toBe("riot");
    expect(bot.displayName).toBe(characterById(bot.character!)!.name);
    expect(room.chatMessages.at(-1)?.text).toBe(`Riot is now ${bot.displayName}`);
    expect(translateMessage(`Riot is now ${bot.displayName}`, "zh")).toBe(`Riot 换成了 ${bot.displayName}`);
    // Every Regular at the table is one player's.
    const looks = room.players.map((p) => p.character).filter(Boolean);
    expect(new Set(looks).size).toBe(looks.length);
  });

  it("a person's Regular stays theirs", () => {
    const { room, hostId } = tableWithHost();
    const { playerId: bea } = joinRoom(room.id, "Bea");
    pickRegular(room, bea, "riot");
    expect(() => pickRegular(room, hostId, "riot")).toThrow(RoomServiceError);
  });

  it("with no other Regular free, the person and the AI player swap", () => {
    const { room, hostId } = tableWithHost();
    pickRegular(room, hostId, "ace");
    for (const c of REGULARS.filter((c) => c.ready && c.id !== "ace")) addBot(room, { difficulty: "easy", character: c.id });
    const riot = room.players.find((p) => p.character === "riot")!;
    pickRegular(room, hostId, "riot");
    expect(room.players.find((p) => p.id === hostId)!.character).toBe("riot");
    expect(riot.character).toBe("ace");
    expect(riot.displayName).toBe("Ace");
  });

  it("a joining person can pick one an AI player has: the picker doesn't count AI players'", () => {
    const { room, hostId } = tableWithHost();
    pickRegular(room, hostId, "ace");
    addBot(room, { difficulty: "easy", character: "shark" });
    expect(takenCharacters(room)).toEqual(["ace"]);
    const { playerId: bea } = joinRoom(room.id, "Bea");
    pickRegular(room, bea, "shark");
    expect(room.players.find((p) => p.id === bea)!.character).toBe("shark");
    expect(holders(room, "shark")).toHaveLength(1);
  });
});

describe("the host's automatic rebuy", () => {
  it("is off unless the host turns it on, and only takes a yes or no", () => {
    const { room } = tableWithHost();
    expect(room.settings.botRebuy).toBe(false);
    updateSettings(room, { botRebuy: "yes" as unknown as boolean });
    expect(room.settings.botRebuy).toBe(true);
    updateSettings(room, { botRebuy: false });
    expect(room.settings.botRebuy).toBe(false);
  });

  it("buys a busted AI player back in a moment after the hand, through the ledger, instead of it leaving", () => {
    const { room } = tableWithHost({ botRebuy: true });
    const bot = addBot(room, { difficulty: "hard" });
    room.hand.phase = "hand-complete";
    bot.chips = 0;
    tidyBots(room, 1000);
    // Its empty stack is on screen for a moment first.
    expect(bot.chips).toBe(0);
    expect(nextBotDeparture(room)).toBe(1000 + BOT_REBUY_MS);
    tidyBots(room, 1000 + BOT_REBUY_MS);
    expect(room.players.some((p) => p.id === bot.id)).toBe(true);
    expect(bot.chips).toBe(5000);
    expect(bot.sittingOut).toBe(false);
    expect(room.ledger.at(-1)).toMatchObject({ playerId: bot.id, type: "additional-buy-in", amount: 5000, balanceAfter: 5000, note: "AI player rebuy" });
    const line = `${bot.displayName} is out of chips and bought back in for 5,000 chips`;
    expect(room.chatMessages.at(-1)?.text).toBe(line);
    expect(translateMessage(line, "zh")).toBe(`${bot.displayName} 输光了筹码，重新买入了 5,000 筹码`);
    expect(translateMessage("AI player rebuy", "zh")).toBe("AI 玩家重新买入");
    // Once, not every broadcast.
    tidyBots(room, 1000 + BOT_REBUY_MS + 10);
    expect(bot.chips).toBe(5000);
    expect(nextBotDeparture(room)).toBeNull();
    // And it's dealt in.
    expect(getStartHandError(room.players)).toBeNull();
    startHand(room, new Deck());
    expect(bot.handStatus).toBe("active");
  });

  it("keeps to the buy-in limits", () => {
    const { room } = tableWithHost({ botRebuy: true });
    updateSettings(room, { minBuyIn: 1000, maxBuyIn: 3000 });
    const bot = addBot(room, { difficulty: "easy" });
    expect(bot.chips).toBe(3000);
    room.hand.phase = "hand-complete";
    bot.chips = 0;
    tidyBots(room, 0);
    tidyBots(room, BOT_REBUY_MS);
    expect(bot.chips).toBe(3000);
  });

  it("doesn't keep one the host asked to go", () => {
    const { room } = tableWithHost({ botRebuy: true });
    const bot = addBot(room, { difficulty: "easy" });
    room.hand.phase = "hand-complete";
    bot.chips = 0;
    bot.bot!.leaving = true;
    tidyBots(room, 0);
    tidyBots(room, BOT_DEPARTURE_MS);
    expect(room.players.some((p) => p.id === bot.id)).toBe(false);
  });

  it("with a hand dealt before it bought back in, adds the chips from the next deal, never mid-hand", () => {
    const { room } = tableWithHost({ botRebuy: true });
    const broke = addBot(room, { difficulty: "easy" });
    addBot(room, { difficulty: "easy" });
    room.hand.phase = "hand-complete";
    broke.chips = 0;
    tidyBots(room, Date.now());
    const deck = new Deck();
    startHand(room, deck);
    expect(broke.handStatus).not.toBe("active");
    tidyBots(room, Date.now());
    expect(broke.chips).toBe(0);
    expect(broke.pendingChipTopUp).toBe(5000);
    expect(room.ledger.at(-1)).toMatchObject({ playerId: broke.id, amount: 5000, balanceAfter: 5000 });
    foldAround(room, deck);
    startHand(room, new Deck());
    expect(broke.chips + broke.totalCommittedThisHand).toBe(5000);
    expect(broke.handStatus).toBe("active");
  });

  it("turned off again, a busted AI player leaves as before", () => {
    const { room } = tableWithHost({ botRebuy: true });
    const bot = addBot(room, { difficulty: "easy" });
    updateSettings(room, { botRebuy: false });
    room.hand.phase = "hand-complete";
    bot.chips = 0;
    tidyBots(room, 0);
    tidyBots(room, BOT_DEPARTURE_MS);
    expect(room.players.some((p) => p.id === bot.id)).toBe(false);
  });
});

describe("the owner's player log", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    resetPlayLogForTests();
  });

  it("counts people's hands, not AI players'", async () => {
    const { room } = tableWithHost();
    const bot = addBot(room, { difficulty: "easy" });
    const deck = new Deck();
    startHand(room, deck);
    foldAround(room, deck);
    logFinishedHand(room);
    await new Promise((r) => setTimeout(r, 0));
    const log = await readPlayLog();
    expect(log.players.map((p) => p.name)).toContain("Host");
    expect(log.players.map((p) => p.name)).not.toContain(bot.displayName);
  });

  it("keeps AI players' activity on its own, adding nothing to the people's", async () => {
    const { room } = tableWithHost({ botRebuy: true });
    const easy = addBot(room, { difficulty: "easy" });
    addBot(room, { difficulty: "hard" });
    const deck = new Deck();
    startHand(room, deck);
    foldAround(room, deck);
    logFinishedHand(room);
    // A rebuy, and one that runs out and goes.
    easy.chips = 0;
    tidyBots(room, 0);
    tidyBots(room, BOT_REBUY_MS);
    updateSettings(room, { botRebuy: false });
    easy.chips = 0;
    tidyBots(room, BOT_REBUY_MS + BOT_DEPARTURE_MS);
    await new Promise((r) => setTimeout(r, 0));
    const log = await readPlayLog({ tables: 1, players: 1 });
    // The people's side: one player, one hand.
    expect(log.players).toHaveLength(1);
    expect(log.players[0]).toMatchObject({ name: "Host", hands: 1 });
    // The AI side, apart.
    expect(log.ai.tables).toBe(1);
    expect(log.ai.hands).toBe(1);
    expect(log.ai.levels.easy).toMatchObject({ seated: 1, hands: 1, rebuys: 1, busted: 1 });
    expect(log.ai.levels.hard).toMatchObject({ seated: 1, hands: 1, rebuys: 0, busted: 0 });
    expect(log.ai.levels.medium.seated).toBe(0);
    // Every chip the AI players won, the person lost, and the other way round.
    expect(log.ai.levels.easy.net + log.ai.levels.hard.net + log.ai.peopleNet).toBe(0);
    expect(log.ai.peopleNet).toBe(log.players[0].net);
    expect(log.ai.now).toEqual({ tables: 1, players: 1 });
  });
});

describe("the club", () => {
  /** One hand where `loser` folds at once and the other takes the blinds:
   * the steal dare (take a pot before the flop) is done by the winner. */
  function stealHand(room: RoomState, loser: string) {
    const deck = new Deck();
    startHand(room, deck);
    clubOf(room).dare = { id: "steal", handNumber: room.hand.handNumber, doneBy: [] };
    for (let i = 0; i < 10 && room.hand.phase !== "hand-complete"; i++) {
      const id = room.hand.activePlayerId!;
      const p = room.players.find((x) => x.id === id)!;
      const owed = room.hand.currentBetAmount - p.currentBet;
      const action = id === loser ? { action: "fold" as const } : owed > 0 ? { action: "call" as const } : { action: "check" as const };
      expect(submitAction(room, deck, id, action).ok).toBe(true);
    }
    expect(room.hand.phase).toBe("hand-complete");
    settleClub(room);
  }

  it("is for people: AI players don't do dares or earn Rep", () => {
    const { room, hostId } = tableWithHost();
    const bot = addBot(room, { difficulty: "easy" });
    stealHand(room, hostId);
    expect(room.hand.result?.winners.map((w) => w.playerId)).toEqual([bot.id]);
    expect(clubOf(room).rep[bot.id] ?? 0).toBe(0);
    expect(clubOf(room).dare?.doneBy).toEqual([]);
    expect(room.chatMessages.some((m) => m.text.includes("cleared the mission"))).toBe(false);
    // A person who does the same gets it, as before.
    stealHand(room, bot.id);
    expect(clubOf(room).rep[hostId]).toBeGreaterThan(0);
    expect(clubOf(room).dare?.doneBy).toEqual([hostId]);
  });
});
