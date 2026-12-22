import type { Card, ClientRoomView, PublicPlayer, SeatNumber } from "@/lib/types";
import { evaluateBestHand } from "@/server/engine/evaluator";

export const scenes = ["Deal", "Flop", "River", "Check", "Raise", "All in", "Fold", "Face-off", "Run once", "Run twice", "Showdown"] as const;
export type Scene = typeof scenes[number];

function cards(sequence: string): Card[] {
  const suits = { h: "hearts", d: "diamonds", c: "clubs", s: "spades" } as const;
  return sequence.split(" ").map(code => ({
    rank: code.slice(0, -1) as Card["rank"],
    suit: suits[code.slice(-1) as keyof typeof suits],
  }));
}

const boards = [
  "2h 5s 7d 9c Qc", "Ah 5s 7d 9c Qc", "Ah Ks 7d 9c 2h",
  "Ah As 7d 9c 2h", "Qh Js 10d 9c 2h", "Qd 5d 7d 9c 2h",
  "Ah As Kh 9c 2h", "Ah As Ac 9c 2h", "Qd Jd 10d 9c 2h",
];

function player(name: string, seat: SeatNumber): PublicPlayer {
  return {
    id: name, displayName: name, seat, isHost: seat === 0, connectionStatus: "connected",
    chips: 2350, currentBet: 0, totalCommittedThisHand: 150, hasActedThisStreet: false,
    hasBoughtIn: true, sittingOut: false, handStatus: "active",
    holeCardsRevealed: false, hasHoleCards: true, holeCards: seat ? [] : cards("Ad Kd"),
  };
}

/** A pair of immutable inputs for the live table. No socket or mock clock. */
export function preview(scene: Scene, rank: number, actor: number): [ClientRoomView, ClientRoomView] {
  const players = [player("Pip", 0), player("Clover", 2), player("Scout", 6)];
  const board = cards(boards[rank]);
  const before: ClientRoomView = {
    id: "PREVIEW", createdAt: 0, serverNow: 0, stateVersion: 1, status: "in-hand",
    players, hostPlayerId: "Pip", you: { playerId: "Pip", holeCards: players[0].holeCards, handHistory: [], unlocks: [] },
    buyInRequests: [], ledger: [], chatMessages: [],
    settings: {
      roomName: "Motion Studio", smallBlind: 25, bigBlind: 50, minBuyIn: null, maxBuyIn: null,
      allowAdditionalBuyIns: true, allowJoinDuringHand: true, turnTimeLimitSeconds: 30, runItTwiceEnabled: true,
    },
    hand: {
      phase: "flop", handNumber: 8, dealerSeat: 6, smallBlindSeat: 0, bigBlindSeat: 2,
      communityCards: board.slice(0, 3), pots: [], currentBetAmount: 0, minRaiseAmount: 50,
      activePlayerId: players[actor].id, turnDeadline: null, lastAggressorId: null, result: null,
    },
  };
  const after = structuredClone(before);
  after.stateVersion++;
  const hand = after.hand;
  const p = after.players[actor];
  hand.activePlayerId = "Scout";

  if (scene === "Deal") {
    before.hand.phase = "waiting";
    before.hand.communityCards = [];
    before.you.holeCards = [];
    for (const player of players) {
      player.hasHoleCards = false;
      player.holeCards = [];
    }
    hand.handNumber++;
    hand.phase = "preflop";
    hand.communityCards = [];
    after.players.forEach((player, i) => {
      player.currentBet = player.totalCommittedThisHand = [25, 50, 0][i];
      player.chips = 2500 - player.currentBet;
    });
  } else if (scene === "Flop") {
    before.hand.phase = "preflop";
    before.hand.communityCards = [];
    before.hand.activePlayerId = null;
  } else if (scene === "River") {
    before.hand.phase = "turn";
    before.hand.communityCards = board.slice(0, 4);
    before.hand.activePlayerId = null;
    hand.phase = "river";
    hand.communityCards = board;
  } else if (scene === "Fold") {
    p.handStatus = "folded";
  } else if (scene === "Check") {
    p.hasActedThisStreet = true;
  } else if (scene === "Raise" || scene === "All in") {
    before.hand.currentBetAmount = 75;
    p.currentBet = scene === "Raise" ? 300 : p.chips;
    hand.currentBetAmount = p.currentBet;
    p.totalCommittedThisHand += p.currentBet;
    p.chips -= p.currentBet;
    p.hasActedThisStreet = true;
    if (!p.chips) p.handStatus = "all-in";
    hand.lastAggressorId = p.id;
  } else if (scene === "Face-off" || scene === "Run once" || scene === "Run twice") {
    // Heads-up on the turn: the third player has folded and the other one
    // has shoved; the actor calls, and betting is over.
    const other = actor === 0 ? 1 : 0;
    for (const view of [before, after]) {
      const them = view.players[other];
      view.players[3 - actor - other].handStatus = "folded";
      them.currentBet = them.chips;
      them.totalCommittedThisHand += them.chips;
      them.chips = 0;
      them.handStatus = "all-in";
      them.hasActedThisStreet = true;
      view.players[actor].chips = 4000;
      Object.assign(view.hand, {
        phase: "turn", communityCards: board.slice(0, 4), currentBetAmount: them.currentBet,
        lastAggressorId: them.id, activePlayerId: view.players[actor].id,
      });
    }
    p.currentBet = hand.currentBetAmount;
    p.totalCommittedThisHand += p.currentBet;
    p.chips -= p.currentBet;
    p.hasActedThisStreet = true;
    hand.activePlayerId = null;
    hand.phase = "showdown";
    hand.runItDecision = {
      eligiblePlayerIds: after.players.filter((_, i) => i === actor || i === other).map(q => q.id),
      choices: {}, deadline: 0,
    };
    if (scene !== "Face-off") {
      // That call already happened; this time the decision resolves.
      before.players = structuredClone(after.players);
      before.hand = structuredClone(hand);
      const runs = scene === "Run twice" ? 2 : 1;
      hand.runItDecision = null;
      hand.phase = "turn";
      hand.runout = { runs, streetsRemaining: 1, nextRevealAt: null, activeRun: 1 };
      if (runs === 2) hand.secondBoard = { communityCards: board.slice(0, 4), result: null };
      for (const i of [actor, other]) {
        const q = after.players[i];
        q.holeCardsRevealed = true;
        q.holeCards = cards(i === 0 ? "Ad Kd" : i === 2 ? "3s 8h" : "4c 6s");
      }
    }
  } else {
    before.hand.phase = "river";
    before.hand.communityCards = hand.communityCards = board;
    hand.activePlayerId = null;
    hand.phase = "hand-complete";
    hand.result = { winners: [], revealedHands: {} };
    for (const [i, player] of after.players.entries()) {
      player.holeCardsRevealed = true;
      player.holeCards = cards(i === actor ? "Ad Kd" : i === 2 ? "3s 8h" : "4c 6s");
      if (!i) before.you.holeCards = players[0].holeCards = after.you.holeCards = player.holeCards;
      const score = evaluateBestHand([...player.holeCards, ...board]);
      hand.result.revealedHands[player.id] = {
        cards: player.holeCards, description: score.description, bestFive: score.cards, rank: score.category,
      };
    }
    p.chips += 450;
    hand.result.winners.push({ playerId: p.id, potId: "main", amount: 450, handDescription: hand.result.revealedHands[p.id].description });
  }
  return [before, after];
}
