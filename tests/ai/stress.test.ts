import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Server } from "socket.io";
import type { ActionRequest, RoomState, SeatNumber } from "@/lib/types";
import { MAX_SEATS } from "@/lib/types";
import { CHARACTERS } from "@/lib/characters";
import { characterHolder, createRoom, joinRoom, removePlayer, takeSeat, updateSettings } from "@/server/services/roomService";
import { requestBuyIn, resolveBuyInRequest } from "@/server/services/buyInService";
import { roomStore } from "@/server/services/roomStore";
import { addBot, pickRegular, removeBot } from "@/server/ai/botService";
import { chooseRunIt, startHand, submitAction } from "@/server/engine/handEngine";
import { getStartHandError } from "@/server/engine/seats";
import { broadcastRoomState, scheduleHandFlowTimer, scheduleTurnTimer } from "@/server/socket/broadcast";
import { forgetBots, startBotDriver } from "@/server/socket/botDriver";
import { seeded } from "./harness";

/**
 * Whole games with several AI players, at several tables at once, through
 * the real driver, broadcasts and timers (on a fake clock): repeated all-ins
 * and side pots, rebuys, people dropping and coming back, joining and being
 * taken off mid-game, AI players added and removed mid-hand, people taking
 * AI players' Regulars. Checked all the way: every chip accounted for, no
 * AI move refused or doubled, nothing dealt without a person in it, every
 * Regular one player's, and the hands keep coming.
 */

vi.mock("@/server/engine/handEngine", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/engine/handEngine")>();
  return { ...actual, submitAction: vi.fn(actual.submitAction) };
});

const io = {
  in: () => ({ fetchSockets: async () => [] }),
  to: () => ({ emit: () => {} }),
} as unknown as Server;

interface Table {
  room: RoomState;
  people: string[];
  /** Chips that left the table with players taken off it. */
  gone: number;
  lastChips: Map<string, number>;
  handsWithoutPerson: number;
  allIns: number;
  sidePots: number;
  ranTwice: number;
  lastHand: number;
  lastProgressAt: number;
  lastPhaseKey: string;
  /** Time (ms) with enough players here for a hand. */
  playable: number;
  couldPlay: boolean;
  lastCheckAt: number;
}

const levels = ["easy", "medium", "hard"] as const;
/** Every AI player seen, including those gone since. */
const everBot = new Set<string>();

function buyIn(room: RoomState, playerId: string, amount: number) {
  requestBuyIn(room, playerId, amount, room.players.find((p) => p.id === playerId)!.hasBoughtIn ? "topup" : "initial");
  resolveBuyInRequest(room, room.buyInRequests.at(-1)!.id, true);
}

function makeTable(opts: { guests: number; bots: number; buyIn: number; rebuy: boolean; maxBuyIn?: number }): Table {
  const { room, playerId } = createRoom("Host", {
    smallBlind: 25, bigBlind: 50, autoDeal: true, turnTimeLimitSeconds: 15, runItTwiceEnabled: true, botRebuy: opts.rebuy,
    ...(opts.maxBuyIn ? { maxBuyIn: opts.maxBuyIn } : {}),
  });
  const people = [playerId];
  buyIn(room, playerId, opts.buyIn);
  for (let g = 0; g < opts.guests; g++) {
    const { playerId: id } = joinRoom(room.id, `Guest ${g + 1}`);
    takeSeat(room, id, freeSeat(room)!);
    buyIn(room, id, opts.buyIn);
    people.push(id);
  }
  for (let b = 0; b < opts.bots; b++) addBot(room, { difficulty: levels[b % 3] });
  return {
    room, people, gone: 0, lastChips: new Map(), handsWithoutPerson: 0, allIns: 0, sidePots: 0, ranTwice: 0,
    lastHand: 0, lastProgressAt: Date.now(), lastPhaseKey: "", playable: 0, couldPlay: false, lastCheckAt: Date.now(),
  };
}

function freeSeat(room: RoomState): SeatNumber | null {
  for (let s = 0; s < MAX_SEATS; s++) if (!room.players.some((p) => p.seat === s)) return s as SeatNumber;
  return null;
}

/** Stacks, approved top-ups and the pot. Run twice, the first board's half
 * is paid out while the second is still being dealt, so it's no longer in
 * the pot. */
function chipsHeld(room: RoomState): number {
  const stacks = room.players.reduce((n, p) => n + p.chips + (p.pendingChipTopUp ?? 0), 0);
  if (room.status !== "in-hand") return stacks;
  const committed = room.players.reduce((n, p) => n + p.totalCommittedThisHand, 0);
  const paid = (room.hand.result?.winners ?? []).reduce((n, w) => n + w.amount, 0);
  return stacks + committed - paid;
}
const boughtIn = (room: RoomState) =>
  room.ledger.filter((e) => e.type === "initial-buy-in" || e.type === "additional-buy-in").reduce((n, e) => n + e.amount, 0);

function update(t: Table) {
  void broadcastRoomState(io, t.room.id);
  scheduleTurnTimer(io, t.room.id);
  scheduleHandFlowTimer(io, t.room.id);
}

/** Everything that must hold at every moment. */
function check(t: Table) {
  const { room } = t;
  // Anyone gone since the last look took their chips with them (an AI
  // player leaving is never mid-hand, so its stack hadn't moved).
  for (const [id, chips] of t.lastChips) if (!room.players.some((p) => p.id === id)) {
    t.gone += chips;
    t.lastChips.delete(id);
  }
  expect(chipsHeld(room) + t.gone).toBe(boughtIn(room));
  for (const p of room.players) {
    t.lastChips.set(p.id, p.chips + (p.pendingChipTopUp ?? 0));
    if (p.bot) everBot.add(p.id);
  }
  expect(room.players.every((p) => p.chips >= 0)).toBe(true);

  // One player per seat, one Regular per player.
  const seats = room.players.filter((p) => p.seat !== null).map((p) => p.seat);
  expect(new Set(seats).size).toBe(seats.length);
  const looks = room.players.flatMap((p) => [p.character, p.pendingCharacter]).filter(Boolean);
  const worn = room.players.map((p) => p.character).filter(Boolean);
  expect(new Set(worn).size).toBe(worn.length);
  expect(looks.length).toBeGreaterThanOrEqual(worn.length);

  // A new hand always has a person in it.
  if (room.hand.handNumber !== t.lastHand) {
    t.lastHand = room.hand.handNumber;
    if (!room.players.some((p) => !p.bot && (p.handStatus === "active" || p.handStatus === "all-in" || p.handStatus === "folded"))) {
      t.handsWithoutPerson++;
    }
  }
  if (room.hand.phase === "hand-complete") {
    t.sidePots = Math.max(t.sidePots, room.hand.pots.length - 1);
    if (room.hand.secondBoard) t.ranTwice++;
  }

  // Never stuck: with enough players here to play, the next hand comes; and
  // in a hand, something moves on within two turn clocks.
  const key = `${room.hand.handNumber}:${room.hand.phase}:${room.hand.activePlayerId}:${room.hand.communityCards.length}:${room.hand.runout?.nextRevealAt ?? ""}:${room.status}`;
  if (key !== t.lastPhaseKey) {
    t.lastPhaseKey = key;
    t.lastProgressAt = Date.now();
  }
  const canPlay = room.status === "in-hand" || getStartHandError(room.players) === null;
  if (!canPlay) t.lastProgressAt = Date.now();
  else if (t.couldPlay) t.playable += Date.now() - t.lastCheckAt;
  t.couldPlay = canPlay;
  t.lastCheckAt = Date.now();
  expect(Date.now() - t.lastProgressAt).toBeLessThan(room.status === "in-hand" ? 2 * 15_000 + 12_000 : 10_000);
}

/** A person at the table: check or call mostly, all in now and then. */
function personTurn(t: Table, playerId: string, random: () => number) {
  const { room } = t;
  const decision = room.hand.runItDecision;
  if (decision?.eligiblePlayerIds.includes(playerId) && !decision.choices[playerId]) {
    chooseRunIt(room, playerId, random() < 0.5 ? "twice" : "once");
    update(t);
    return;
  }
  if (room.hand.activePlayerId !== playerId || room.status !== "in-hand") return;
  const me = room.players.find((p) => p.id === playerId)!;
  if (me.connectionStatus !== "connected") return; // the turn timer plays for them
  const owed = room.hand.currentBetAmount - me.currentBet;
  const r = random();
  const action: ActionRequest =
    r < 0.12 ? { action: "all-in" } : owed <= 0 ? { action: "check" } : r < 0.75 || owed <= 100 ? { action: "call" } : { action: "fold" };
  const res = submitAction(room, roomStore.getOrCreateDeck(room.id), playerId, action, { paced: true });
  if (res.ok) {
    if (me.handStatus === "all-in") t.allIns++;
    update(t);
  }
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-22T12:00:00Z") });
  vi.mocked(submitAction).mockClear();
  startBotDriver();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("complete games with several AI players", () => {
  it("hold together at three tables at once through all-ins, rebuys, drops, joins and leaves", async () => {
    const random = seeded(2026);
    const tables = [
      makeTable({ guests: 1, bots: 4, buyIn: 5000, rebuy: true }),
      // Short stacks: all-ins and side pots all night.
      makeTable({ guests: 0, bots: 6, buyIn: 1500, rebuy: true, maxBuyIn: 1500 }),
      makeTable({ guests: 2, bots: 2, buyIn: 3000, rebuy: false }),
    ];
    const away = new Map<string, number>(); // person id -> when they come back
    let joined = 0;
    let removedPeople = 0;
    let botChanges = 0;
    let regularsTaken = 0;

    for (const t of tables) {
      startHand(t.room, roomStore.replaceDeck(t.room.id), { paced: true });
      update(t);
      check(t);
    }

    const MINUTES = 45;
    for (let tick = 0; tick < (MINUTES * 60_000) / 250; tick++) {
      await vi.advanceTimersByTimeAsync(250);
      for (const t of tables) {
        const { room } = t;
        for (const id of [...t.people]) if (room.players.some((p) => p.id === id)) personTurn(t, id, random);

        // Out of chips: people buy back in between hands.
        if (room.status !== "in-hand") for (const id of t.people) {
          const p = room.players.find((x) => x.id === id);
          if (p && p.seat !== null && p.chips === 0 && !(p.pendingChipTopUp ?? 0)) {
            buyIn(room, id, Math.min(3000, room.settings.maxBuyIn ?? 3000));
            update(t);
          }
        }

        // The hand may have ended this very moment: settle the books before
        // anyone is taken off with their chips.
        check(t);
        // Every 20 seconds or so, something happens at this table.
        if (tick % 80 === 40 + tables.indexOf(t) * 13) {
          const r = random();
          const guests = t.people.filter((id) => id !== room.hostPlayerId && room.players.some((p) => p.id === id));
          const bots = room.players.filter((p) => p.bot);
          if (r < 0.2 && guests.length) {
            // A guest's connection drops, and comes back a little later.
            const id = guests[Math.floor(random() * guests.length)];
            if (!away.has(id)) {
              room.players.find((p) => p.id === id)!.connectionStatus = "disconnected";
              away.set(id, Date.now() + 5_000 + random() * 25_000);
              update(t);
            }
          } else if (r < 0.35 && freeSeat(room) !== null) {
            // Someone new joins mid-game.
            const { playerId: id } = joinRoom(room.id, `Late ${++joined}`);
            takeSeat(room, id, freeSeat(room)!);
            buyIn(room, id, Math.min(3000, room.settings.maxBuyIn ?? 3000));
            t.people.push(id);
            update(t);
          } else if (r < 0.45 && guests.length && room.status !== "in-hand") {
            // The host takes a person off between hands (their chips go with them).
            const id = guests[Math.floor(random() * guests.length)];
            removePlayer(room, id);
            t.people = t.people.filter((x) => x !== id);
            away.delete(id);
            removedPeople++;
            update(t);
          } else if ((r < 0.6 || bots.length < 2) && freeSeat(room) !== null && CHARACTERS.some((c) => c.ready && !characterHolder(room, c.id))) {
            addBot(room, { difficulty: levels[Math.floor(random() * 3)] });
            botChanges++;
            update(t);
          } else if (r < 0.72 && bots.length) {
            // Mid-hand it plays the hand out first.
            const bot = bots[Math.floor(random() * bots.length)];
            removeBot(room, bot.id);
            botChanges++;
            update(t);
          } else if (r < 0.82) {
            updateSettings(room, { botRebuy: !room.settings.botRebuy });
            update(t);
          } else if (bots.length) {
            // A person wants an AI player's Regular.
            const bot = bots[Math.floor(random() * bots.length)];
            const person = t.people.find((id) => room.players.some((p) => p.id === id))!;
            try {
              pickRegular(room, person, bot.character);
              regularsTaken++;
            } catch {
              // Nothing free for it to move to: refused, as it should be.
            }
            update(t);
          }
        }
        for (const [id, back] of away) if (Date.now() >= back) {
          const p = room.players.find((x) => x.id === id);
          if (!p) continue; // someone at another table
          p.connectionStatus = "connected";
          away.delete(id);
          update(t);
        }
        check(t);
      }
    }

    const moves = vi.mocked(submitAction).mock;
    const botMoves = moves.calls
      .map((args, i) => ({ id: args[2] as string, ok: (moves.results[i]?.value as { ok: boolean }).ok }))
      .filter((m) => everBot.has(m.id));

    for (const t of tables) {
      // Hands kept coming at every table, never without a person in them.
      expect(t.room.hand.handNumber).toBeGreaterThan(t.playable / 60_000);
      expect(t.handsWithoutPerson).toBe(0);
      forgetBots(t.room.id);
    }
    // Nothing the AI players tried was refused.
    expect(botMoves.every((m) => m.ok)).toBe(true);
    expect(botMoves.length).toBeGreaterThan(400);
    // It covered the hard parts.
    expect(tables.reduce((n, t) => n + t.allIns, 0)).toBeGreaterThan(20);
    expect(Math.max(...tables.map((t) => t.sidePots))).toBeGreaterThan(0);
    expect(tables.some((t) => t.room.ledger.some((e) => e.note === "AI player rebuy"))).toBe(true);
    expect(tables.some((t) => t.room.chatMessages.some((m) => m.text.endsWith("is out of chips and left the table")))).toBe(true);
    expect(tables.reduce((n, t) => n + t.ranTwice, 0)).toBeGreaterThan(0);
    expect(joined + removedPeople + botChanges + regularsTaken).toBeGreaterThan(10);
  }, 300_000);
});
