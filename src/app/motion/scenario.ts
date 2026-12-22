import type { Card, ClientRoomView, PublicPlayer, SeatNumber } from "@/lib/types";
import { CHARACTERS, type CharacterId } from "@/lib/characters";

/** Motion Studio scenarios: a chain of room views, each what the server
 * would broadcast after one action, stamped with server time so the
 * production TableMotion sees exactly the gaps a real table would. */

export type StudioAction = "raise" | "bet" | "call" | "allin" | "check" | "fold" | "turn" | "showdown" | "takedown";
/** Who acts: "a" the chosen first actor, "n" the next player still in. */
type Step = [who: "a" | "n" | "you", action: StudioAction, gapMs?: number];

export const SEQUENCES = {
  raise: { label: "Raise", street: "preflop", steps: [["a", "raise"]] },
  allin: { label: "All in", street: "preflop", steps: [["a", "allin"]] },
  reraise: { label: "Raise → re-raise", street: "preflop", steps: [["a", "raise"], ["n", "raise", 900]] },
  "raise-call": { label: "Raise → call", street: "preflop", steps: [["a", "raise"], ["n", "call", 900]] },
  "raise-allin": { label: "Raise → all in", street: "preflop", steps: [["a", "raise"], ["n", "allin", 900]] },
  "allin-allin": { label: "All in → all in → all in", street: "preflop", steps: [["a", "allin"], ["n", "allin", 650], ["n", "allin", 650]] },
  rapid: {
    label: "Rapid raises (6 × 350ms)", street: "preflop",
    steps: [["a", "raise"], ["n", "raise", 350], ["n", "raise", 350], ["n", "raise", 350], ["n", "raise", 350], ["n", "raise", 350]],
  },
  "your-turn": {
    label: "Your turn during an ultimate", street: "preflop",
    steps: [["a", "allin"], ["you", "turn", 120]],
  },
  restrained: { label: "Bet · call · check · fold", street: "flop", steps: [["a", "bet"], ["n", "call", 700], ["n", "fold", 700]] },
  "win-showdown": { label: "Wins at showdown", street: "flop", steps: [["a", "showdown", 300]] },
  "win-folds": { label: "Bet → everyone folds", street: "flop", steps: [["a", "bet"], ["a", "takedown", 900]] },
  long: { label: "Long session (40 actions)", street: "preflop", steps: [] as Step[] },
} satisfies Record<string, { label: string; street: "preflop" | "flop"; steps: Step[] }>;
export type SequenceId = keyof typeof SEQUENCES;

const NAMES = ["Pip", "Clover", "Scout", "Mako", "Juno", "Rook", "Vega", "Bix"];
/** Seats filled the way a spread-out table fills: heads-up sits opposite. */
const SEAT_ORDER: SeatNumber[] = [0, 4, 2, 6, 1, 5, 3, 7];
const STACK = 5000;

function cards(sequence: string): Card[] {
  const suits = { h: "hearts", d: "diamonds", c: "clubs", s: "spades" } as const;
  return sequence.split(" ").map((code) => ({
    rank: code.slice(0, -1) as Card["rank"],
    suit: suits[code.slice(-1) as keyof typeof suits],
  }));
}

export interface ScenarioInput {
  players: number;
  /** Index of the first actor (0 is you). */
  actor: number;
  sequence: SequenceId;
  /** Everyone plays this Regular, or Ace and Shark alternate. */
  character: CharacterId | "mixed" | "none";
  /** Distinguishes runs, so each replay is a fresh table session. */
  run: number;
}

export interface ScenarioFrame {
  view: ClientRoomView;
  /** Wait before showing this view (ms after the previous one). */
  gap: number;
}

/** "mixed": every finished Regular, seat by seat. */
const READY = CHARACTERS.filter((c) => c.ready).map((c) => c.id);

export function buildScenario(input: ScenarioInput, startAt: number): ScenarioFrame[] {
  const n = Math.max(2, Math.min(8, input.players));
  const seats = SEAT_ORDER.slice(0, n).sort((a, b) => a - b);
  const def = SEQUENCES[input.sequence];
  const preflop = def.street === "preflop";
  const players: PublicPlayer[] = seats.map((seat, i) => ({
    id: NAMES[i], displayName: NAMES[i], seat, isHost: i === 0, connectionStatus: "connected",
    chips: STACK, currentBet: 0, totalCommittedThisHand: 0, hasActedThisStreet: false,
    hasBoughtIn: true, sittingOut: false, handStatus: "active",
    holeCardsRevealed: false, hasHoleCards: true, holeCards: i === 0 ? cards("Ad Kd") : [],
    character: input.character === "none" ? null : input.character === "mixed" ? READY[i % READY.length] : input.character,
  }));
  // Blinds sit after the dealer (the last seat), so the first raise really is one.
  if (preflop) {
    const [sb, bb] = [players[0], players[1 % n]];
    sb.currentBet = sb.totalCommittedThisHand = n === 2 ? 50 : 25;
    bb.currentBet = bb.totalCommittedThisHand = n === 2 ? 25 : 50;
    sb.chips -= sb.currentBet;
    bb.chips -= bb.currentBet;
  }
  const actorIndex = Math.max(0, Math.min(n - 1, input.actor));
  const start: ClientRoomView = {
    id: `STUDIO${input.run}`, createdAt: startAt, serverNow: startAt, stateVersion: 1, status: "in-hand",
    players, hostPlayerId: NAMES[0], you: { playerId: NAMES[0], holeCards: players[0].holeCards, handHistory: [], unlocks: [] },
    buyInRequests: [], ledger: [], chatMessages: [],
    settings: {
      roomName: "Motion Studio", smallBlind: 25, bigBlind: 50, minBuyIn: null, maxBuyIn: null,
      allowAdditionalBuyIns: true, allowJoinDuringHand: true, turnTimeLimitSeconds: 30, runItTwiceEnabled: true,
    },
    hand: {
      phase: preflop ? "preflop" : "flop", handNumber: 12, dealerSeat: seats[n - 1],
      smallBlindSeat: seats[0], bigBlindSeat: seats[1 % n],
      communityCards: preflop ? [] : cards("Qh 9s 4d"),
      pots: [{ id: "main", amount: preflop ? 75 : 600, eligiblePlayerIds: players.map((p) => p.id) }],
      currentBetAmount: preflop ? 50 : 0, minRaiseAmount: 50,
      activePlayerId: players[actorIndex].id, turnDeadline: startAt + 30_000, lastAggressorId: null, result: null,
    },
  };

  const steps: Step[] = input.sequence === "long" ? longSession() : def.steps;
  const frames: ScenarioFrame[] = [{ view: start, gap: 0 }];
  let view = start;
  let last = actorIndex;
  let clock = startAt;
  steps.forEach(([who, action, gap = 450], i) => {
    const next = structuredClone(view);
    const ps = next.players;
    let index = who === "a" && i === 0 ? actorIndex : who === "you" ? 0 : nextLive(ps, last);
    if (index < 0) return;
    const p = ps[index];
    const hand = next.hand;
    clock += gap;
    next.serverNow = clock;
    next.stateVersion = view.stateVersion + 1;
    const pay = (to: number) => {
      const add = Math.min(p.chips, Math.max(0, to - p.currentBet));
      p.chips -= add;
      p.currentBet += add;
      p.totalCommittedThisHand += add;
      hand.pots[0].amount += add;
      if (!p.chips) p.handStatus = "all-in";
    };
    if (action === "showdown" || action === "takedown") {
      // The hand ends and the first actor takes the pot: at a showdown
      // (trips over a pair, both shown), or with everyone else folding.
      const winner = ps[actorIndex];
      const total = hand.pots.reduce((sum, pot) => sum + pot.amount, 0);
      const revealedHands: NonNullable<typeof hand.result>["revealedHands"] = {};
      if (action === "showdown") {
        const loser = ps[nextLive(ps, actorIndex)];
        hand.communityCards = cards("Qh 9s 4d 7c 2s");
        for (const [q, hole, description, rank] of [[winner, "Qd Qc", "Three of a kind, Queens", 3], [loser, "Ah 9d", "One pair, Nines", 1]] as const) {
          if (!q) continue;
          q.holeCardsRevealed = true;
          q.holeCards = cards(hole);
          revealedHands[q.id] = { cards: q.holeCards, description, rank };
        }
      } else {
        for (const q of ps) if (q !== winner && q.handStatus === "active") q.handStatus = "folded";
      }
      winner.chips += total;
      for (const q of ps) { q.currentBet = 0; if (q.handStatus !== "folded") q.handStatus = "waiting"; }
      Object.assign(hand, {
        phase: "hand-complete", activePlayerId: null, turnDeadline: null,
        result: { winners: [{ playerId: winner.id, potId: "main", amount: total, handDescription: action === "showdown" ? "Three of a kind, Queens" : "Won uncontested" }], revealedHands },
      });
      next.status = "lobby";
      frames.push({ view: next, gap });
      view = next;
      return;
    }
    if (action === "turn") {
      // Nothing happens: the action simply reaches this player.
      hand.activePlayerId = p.id;
      hand.turnDeadline = clock + 30_000;
      frames.push({ view: next, gap });
      view = next;
      return;
    }
    if (action === "raise" || action === "bet") {
      // Long sessions min-raise, so forty actions don't put everyone all in.
      const to = action === "bet" ? 400
        : input.sequence === "long" ? hand.currentBetAmount + 100
        : Math.max(150, hand.currentBetAmount * 2);
      pay(to);
      hand.currentBetAmount = Math.max(hand.currentBetAmount, p.currentBet);
      hand.lastAggressorId = p.id;
    } else if (action === "allin") {
      pay(p.currentBet + p.chips);
      if (p.currentBet > hand.currentBetAmount) {
        hand.currentBetAmount = p.currentBet;
        hand.lastAggressorId = p.id;
      }
    } else if (action === "call") {
      pay(hand.currentBetAmount);
    } else if (action === "fold") {
      p.handStatus = "folded";
    }
    p.hasActedThisStreet = true;
    last = index;
    index = nextLive(ps, index);
    hand.activePlayerId = index >= 0 ? ps[index].id : null;
    hand.turnDeadline = clock + 30_000;
    frames.push({ view: next, gap });
    view = next;
  });
  return frames;
}

function nextLive(players: PublicPlayer[], from: number): number {
  for (let k = 1; k <= players.length; k++) {
    const i = (from + k) % players.length;
    if (players[i].handStatus === "active") return i;
  }
  return -1;
}

/** Forty actions at table pace: mostly calls and checks, with raises (and
 * the odd re-raise war) mixed in. Seeded, so every run is the same. */
function longSession(): Step[] {
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const steps: Step[] = [];
  for (let i = 0; i < 40; i++) {
    const r = rand();
    const action: StudioAction = r < 0.28 ? "raise" : r < 0.75 ? "call" : "check";
    steps.push([i ? "n" : "a", action, 250 + Math.round(rand() * 1300)]);
  }
  return steps;
}
