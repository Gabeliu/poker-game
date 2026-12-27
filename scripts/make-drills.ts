/**
 * Makes the Academy's practice situations: our own solver plays hands
 * against itself, and wherever a decision comes up that can be got wrong
 * (one kind of move clearly better than another, but not by a mile), it's
 * kept, along with what's easy to get wrong about it.
 *
 *   npx tsx scripts/make-drills.ts [minutes] [workers] [seed]
 *
 * Writes src/server/academy/drills.bin.
 */
import { writeFileSync } from "node:fs";
import os from "node:os";
import { isMainThread, parentPort, workerData } from "node:worker_threads";
import { brotliCompressSync, constants } from "node:zlib";
import { leakOf, type CoachStudy, type Leak } from "../src/lib/academy";
import type { ActionRequest, Player, RoomState, SeatNumber } from "../src/lib/types";
import { DRILL_FILE, readDrill, stackedDeck, writeDrill, type Drill } from "../src/server/academy/drills";
import { cardCode } from "../src/server/ai/fastEval";
import { forgetTable, observeTable, tableNotes } from "../src/server/ai/observer";
import { CARD_A, CARD_B, COMBOS, randomFrom } from "../src/server/ai/solver/cards";
import { Coach, type OftenMove } from "../src/server/ai/solver/coach";
import "../src/server/ai/solver/files";
import type { Weights } from "../src/server/ai/solver/ranges";
import { spotFrom, type Spot } from "../src/server/ai/solver/spot";
import { tsWorker } from "../src/server/ai/solver/tsWorker";
import { startHand, submitAction } from "../src/server/engine/handEngine";
import { Deck } from "../src/server/engine/deck";
import { buildClientView, createRoom } from "../src/server/services/roomService";
import { roomStore } from "../src/server/services/roomStore";

const BB = 100;
/** Passes for each street, heads up and with more in. */
const PASSES = { 1: 110, 2: 160, 3: 260 } as Record<number, number>, CROWD = { 1: 130, 2: 150, 3: 220 } as Record<number, number>;

if (isMainThread) void main();
else {
  os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
  const { minutes, seed } = workerData as { minutes: number; seed: number };
  const random = randomFrom(seed), until = Date.now() + minutes * 60_000;
  for (let hand = 0; Date.now() < until; hand++) {
    try {
      const found = play(random, hand);
      if (found.length) parentPort!.postMessage(found);
    } catch (err) {
      parentPort!.postMessage(`a hand went wrong: ${err instanceof Error ? err.message[0] === '{' ? err.message : err.stack?.split("\n").slice(0, 3).join(" | ") : err}`);
    }
  }
}

function one<T>(items: readonly T[], weight: (item: T) => number, random: () => number): T {
  let left = random() * items.reduce((sum, x) => sum + weight(x), 0);
  for (const x of items) if ((left -= weight(x)) <= 0) return x;
  return items.at(-1)!;
}

/** Plays a hand from one player's side, and gives back their decisions worth
 * practising. */
function play(random: () => number, number: number): string[] {
  const seats = one([2, 3, 4, 5, 6, 8], (n) => ({ 2: 34, 3: 14, 4: 12, 5: 10, 6: 24, 8: 6 })[n]!, random);
  const deep = one([15, 20, 30, 40, 60, 100, 150, 200], (d) => (d === 100 ? 30 : d === 200 ? 7 : 11), random);
  const early = random() < 0.12, crowded = seats > 2 && random() < 0.6;
  const { room, playerId } = createRoom("Hero", { smallBlind: BB / 2, bigBlind: BB, turnTimeLimitSeconds: 30 });
  try {
    const first = room.players[0];
    room.players = Array.from({ length: seats }, (_, i): Player => ({ ...structuredClone(first), id: i ? `p${i}` : playerId, displayName: `P${i}`, seat: i as SeatNumber, chips: deep * BB, hasBoughtIn: true, isHost: !i }));
    room.hand.handNumber = 1;
    room.hand.dealerSeat = Math.floor(random() * seats);
    const coach = new Coach(random), found: string[] = [];
    let hole: number[] = [];
    const watch = () => { roomStore.bumpVersion(room.id); observeTable(buildClientView(room, null)); };
    watch();
    let deck = stackedDeck([], []);
    startHand(room, deck);
    watch();
    // Cards worth playing: dealt again until the first decision isn't an
    // easy fold (some of the time, any will do).
    for (let i = 0, any = random() < 0.1; i < 40; i++) {
      const me = room.players[0], others = room.players.slice(1).map((p) => p.holeCards);
      const rest = stackedDeck([], []).drawMany(52).filter((c) => !others.flat().some((x) => cardCode(x) === cardCode(c)));
      me.holeCards = [rest[0], rest[1]];
      hole = me.holeCards.map(cardCode);
      deck = Deck.fromOrderedDraws(rest.slice(2));
      if (any) break;
      const spot = firstLook(room, playerId);
      if (!spot || random() < playable(coach, spot)) break;
    }
    const street = () => room.hand.communityCards.length && room.hand.communityCards.length - 2;
    for (let step = 0; step < 60 && room.status === "in-hand" && room.hand.activePlayerId; step++) {
      const actor = room.hand.activePlayerId, now = street();
      const spot = spotFrom(buildClientView(room, actor), tableNotes(room.id), actor);
      if (!spot) return found;
      if (actor !== playerId) {
        const mine = { ...spot, me: playerId, hole };
        const options = coach.others(mine, actor, passesFor(mine));
        if (!options.length) return found;
        // More of those who might come along do, for pots with several in.
        const move = one(options, (m) => m.often * (crowded && !now && m.kind === "call" ? 3.5 : 1), random);
        if (!make(room, deck, actor, move, spot)) return found;
        watch();
        continue;
      }
      if (now && early) return found;
      const decision = coach.open(spot), end = performance.now() + 4000, passes = passesFor(spot);
      if (now) while (!decision.step(60) && performance.now() < end) if (decision.ready && decision.study().iterations >= passes) break;
      const study = decision.study();
      if (study.best < 0) throw new Error(JSON.stringify({ basis: study.basis, spot, moves: study.moves, odds: study.odds }));
      const kept = study.basis === "rough" ? null : worthKeeping(study);
      if (kept) found.push(writeDrill({ ...tell(room, spot, coach, random), ...kept, seats, deep }));
      const options: OftenMove[] = study.moves.map((m) => ({ kind: m.kind, to: m.to, allIn: m.allIn, often: Math.max(0, m.share) }));
      // Seeing hands through to the end is what this is for.
      const onward = options.filter((m) => m.kind !== "fold" && m.often > 0.03);
      const move = one(onward.length ? onward : options, (m) => m.often, random);
      if (move.kind === "fold" || !make(room, deck, playerId, move, spot)) return found;
      watch();
    }
    return found;
  } finally {
    forgetTable(room.id);
    roomStore.delete(room.id);
    void number;
  }
}

function passesFor(spot: Spot): number {
  const now = spot.board.length - 2, gone = new Set(spot.log.filter((m) => m.kind === "fold" && m.street < now).map((m) => m.player));
  return (spot.players.length - gone.size > 2 ? CROWD : PASSES)[now] ?? 0;
}

/** The spot as it is the first time they're asked, whoever's turn it is. */
function firstLook(room: RoomState, me: string): Spot | null {
  return room.hand.activePlayerId === me ? spotFrom(buildClientView(room, me), tableNotes(room.id), me) : null;
}

/** How often they'd play on with these cards. */
function playable(coach: Coach, spot: Spot): number {
  return Math.min(1, 0.03 + coach.open({ ...spot, hand: spot.hand + 1000 }).study().moves.reduce((sum, m) => sum + (m.kind === "fold" ? 0 : m.share), 0));
}

function make(room: RoomState, deck: Deck, id: string, move: OftenMove, spot: Spot): boolean {
  const to = spot.maxRaise === null ? 0 : Math.min(spot.maxRaise, Math.max(spot.minRaise ?? 0, Math.round(move.to / 10) * 10));
  const action: ActionRequest = move.kind === "raise" ? (move.allIn || to >= spot.maxRaise! ? { action: "all-in" } : { action: room.hand.currentBetAmount > 0 ? "raise" : "bet", amount: to }) : { action: move.kind };
  const done = submitAction(room, deck, id, action, { paced: true });
  if (!done.ok) throw new Error(`${JSON.stringify(move)} wasn't allowed: ${done.error}`);
  return true;
}

/** Whether a decision is worth practising, and what's easy to get wrong. */
function worthKeeping(study: CoachStudy): { street: number; left: number; allIn: boolean; traps: Partial<Record<Leak, number>> } | null {
  const { moves, best, bigBlind } = study, of = Math.max(study.pot, bigBlind), top = Math.max(...moves.map((m) => m.ev)), right = moves[best];
  // First to speak after the flop, checking is what nearly everyone does.
  if (study.street && right.kind === "check" && !study.last) return null;
  const traps: Partial<Record<Leak, number>> = {};
  let nearest = Infinity;
  moves.forEach((m, i) => {
    if (i === best) return;
    const loss = (top - m.ev) / of, leak = leakOf(study, i);
    if (m.kind !== right.kind) nearest = Math.min(nearest, loss);
    if (!leak || top - m.ev < 1.5 * Math.max(m.margin, right.margin)) return;
    // Enough to matter, not so much that nobody would.
    const small = m.kind === right.kind ? 0.03 : 0.025, blinds = (top - m.ev) / bigBlind;
    if (loss >= small && loss <= (study.street ? 0.5 : 0.9) && blinds >= 0.15) traps[leak] = Math.min(traps[leak] ?? Infinity, loss);
  });
  // Every other kind of move is out of the question, or none of them is.
  if (!Object.keys(traps).length || nearest > (study.street ? 0.5 : 0.9) || nearest < 0.008) return null;
  // The move itself has to be a clear one, or "right" is only a guess.
  if (moves.reduce((sum, m) => sum + (m.kind === right.kind ? m.share : 0), 0) < 0.55) return null;
  return { street: study.street, left: study.players, allIn: study.situation === "allIn" || (right.kind === "raise" && right.allIn), traps };
}

/** The hand so far, and what everyone turns out to have. */
function tell(room: RoomState, spot: Spot, coach: Coach, random: () => number): Pick<Drill, "hero" | "hands" | "board" | "log"> {
  const could = coach.holdings(spot), known = new Set([...spot.hole, ...spot.board]);
  const hands = spot.players.map(({ id }): [number, number] => {
    if (id === spot.me) return [spot.hole[0], spot.hole[1]];
    const c = draw(could.get(id)!, known, random), hand: [number, number] = [CARD_A[c], CARD_B[c]];
    hand.forEach((x) => known.add(x));
    return hand;
  });
  const at = new Map(spot.players.map((p, i) => [p.id, i]));
  return { hero: at.get(spot.me)!, hands, board: spot.board, log: spot.log.map((m) => ({ at: at.get(m.player)!, kind: m.kind, to: m.to / BB, allIn: m.allIn })) };
}

function draw(range: Weights, known: ReadonlySet<number>, random: () => number): number {
  const open: number[] = [];
  let sum = 0;
  for (let c = 0; c < COMBOS; c++) if (range[c] > 0 && !known.has(CARD_A[c]) && !known.has(CARD_B[c])) { open.push(c); sum += range[c]; }
  let left = random() * sum;
  for (const c of open) if ((left -= range[c]) <= 0) return c;
  return open.at(-1)!;
}

async function main() {
  const minutes = Number(process.argv[2] ?? 60), workers = Number(process.argv[3] ?? 5), seed = Number(process.argv[4] ?? 1);
  const lines: string[] = [], started = Date.now();
  let told = 0;
  const report = () => {
    const all = lines.map(readDrill), count = (of: (d: Drill) => string) => [...Map.groupBy(all, of)].sort().map(([k, v]) => `${k} ${v.length}`).join(", ");
    console.log(`${Math.round((Date.now() - started) / 1000)}s ${lines.length} situations | street ${count((d) => String(d.street))} | in ${count((d) => String(d.left))} | all-in ${all.filter((d) => d.allIn).length} | traps ${count((d) => Object.keys(d.traps)[0])}`);
  };
  await Promise.all(Array.from({ length: workers }, (_, i) => new Promise<void>((done) => {
    const worker = tsWorker(__filename, { minutes, seed: seed * 1000 + i });
    worker.on("message", (m: string[] | string) => {
      if (typeof m === "string") return void (told++ < 12 && console.log(m));
      lines.push(...m);
      if (Date.now() - started > told * 1000 * 60 && lines.length % 50 < m.length) report();
    });
    worker.on("error", (err) => { console.error(err); done(); });
    worker.on("exit", () => done());
  })));
  report();
  const kept = balanced(lines.map(readDrill));
  const packed = brotliCompressSync(Buffer.from(kept.map((d) => writeDrill(d)).join("\n")), { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 24 } });
  writeFileSync(DRILL_FILE, packed);
  console.log(`${DRILL_FILE}: ${kept.length} situations, ${packed.length} bytes`);
}

/** No more of any one sort than there's use for. */
function balanced(all: Drill[]): Drill[] {
  const most = new Map<string, number>();
  return all.filter((d) => {
    const key = `${d.street}:${Math.min(3, d.seats)}:${Math.min(3, d.left)}:${Object.keys(d.traps).sort()[0]}:${d.deep < 35 ? 0 : d.deep < 80 ? 1 : 2}`, n = most.get(key) ?? 0;
    most.set(key, n + 1);
    return n < 110;
  });
}
