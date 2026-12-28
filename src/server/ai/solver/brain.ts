import type { LoggedMove } from "../observer";
import { preflopPercentile } from "../preflop";
import { scoreCodes } from "../fastEval";
import { chances, rowsOn, type Blueprint } from "./blueprint";
import { byTheBook } from "./book";
import { CARD_A, CARD_B, COMBOS, KIND, KINDS, comboOf, handSet, type HandSet } from "./cards";
import { Solver, type Lean } from "./cfr";
import { applyMove, everyHand, likelihood, preflopRanges, readStreet, without, type Habits, type Weights } from "./ranges";
import type { Spot } from "./spot";
import { groupOf, seatOf, studiedMoves, studiedShares, walkStudied } from "./studied";
import { DECISION, buildTree, type Move, type MoveKind, type Seat, type Sizes, type Tree, type TreeNode } from "./tree";

/**
 * Works out what to do in a spot. It plays for the last table's boss
 * (tycoon.ts) and thinks for G-Money's assistant, and knows exactly what the
 * player it's for can see: a Spot.
 *
 * One against one:
 *  - before the flop, the strategy worked out ahead of time (blueprint.ts),
 *    or a quick solve on the spot for a bet it has no answer to;
 *  - after it, the street is solved there and then from both ranges, with
 *    the bets that were really made in the tree, until time's up. What
 *    everyone did narrows their range for the next street.
 *  - Players who fold, call or raise more than the solve expects of them
 *    are given a small liking for it in later solves, so the answers lean on
 *    the habit, a little and never far (cfr.ts, Lean).
 * With more players in, there's no equilibrium to look for: it goes by
 * equity against everyone's range and what a bet is likely to do.
 *
 * None of this is a perfect strategy. The bets are a handful of sizes, later
 * streets are played in groups of similar hands, and time is short. Only on
 * the river is the answer checked (`accuracy`).
 */

export interface AdviceMove {
  kind: MoveKind;
  /** For a bet or raise: the street total, in the table's chips. */
  to: number;
  allIn: boolean;
  /** How often to do it, 0 to 1. */
  share: number;
  /** What it's worth in chips, against folding now. Null where that's not
   * worked out. */
  ev: number | null;
}

/** A habit seen in someone's play: how often they've done it, against how
 * often a balanced player would have. */
export interface Habit {
  what: "fold" | "raise";
  seen: number;
  expected: number;
  times: number;
}

export interface Advice {
  street: number;
  moves: AdviceMove[];
  method: "solved" | "studied" | "estimated";
  /** Share of the pot against what they might hold. */
  equity: number;
  /** The share needed to call (null with nothing to call). */
  need: number | null;
  /** Everyone still in: how likely each of the 169 kinds of hand is for
   * them (0 to 1, the likeliest 1), and how much of all hands that is. */
  versus: { id: string; grid: number[]; width: number; habits: Habit[] }[];
  /** On a solved river: the most a perfect opponent could win from the
   * answer, as a share of the pot. */
  accuracy: number | null;
  iterations: number;
  ms: number;
}

export interface Limits {
  /** How long it may take over this street, and over one it missed. */
  ms: number;
  /** Times round at most. */
  iterations?: number;
  /** Work out what each move is worth, the equity and the ranges too: for
   * someone reading it. Playing needs none of that. */
  explain?: boolean;
  /** Only what it knows by heart, with no solving: for something to read
   * while the real answer is on its way. */
  glance?: boolean;
}

export const LIVE: Record<number, Record<number, Sizes>> = {
  1: {
    1: { bet: [0.33, 0.8], raise: [0.8], most: 3, shoveUnder: 1.5 },
    2: { bet: [0.7], raise: [0.9], most: 2, shoveUnder: 1.3 },
    3: { bet: [0.75], raise: [], most: 1, shoveUnder: 1.2 },
  },
  2: {
    2: { bet: [0.4, 0.9], raise: [0.8], most: 3, shoveUnder: 2 },
    3: { bet: [0.4, 0.9], raise: [0.9], most: 2, shoveUnder: 2 },
  },
  3: { 3: { bet: [0.3, 0.7, 1.3], raise: [0.6, 1.2], most: 3, shoveUnder: 4 } },
};
/** Times round at which a solve counts for as much as the blueprint. */
const STEADY = 25;
/** Past these many times round, more hardly changes a thing. */
const ENOUGH: Record<number, number> = { 0: 400, 1: 160, 2: 400, 3: 600 };
/** Hands a solve works with, at most. A range is about a thousand; with the
 * unlikely ones thinned out (and those left counting for more, so it adds up
 * the same) it goes two or three times faster for much the same answer. */
export const HANDS: Record<number, number> = { 1: 430, 2: 560, 3: COMBOS };
/** How much of a range is kept however little a move looked like it: the
 * other player isn't the solver. */
const DOUBT = 0.12;

interface StreetSolve {
  board: string;
  solver: Solver;
  tree: Tree;
  set: HandSet;
  /** What each is counted on having at the start of the street: [the one who
   * acts last, the one who acts first]. */
  ranges: [Weights, Weights];
  pot: number;
}

interface HandMemory {
  hand: number;
  streets: Map<number, StreetSolve>;
  /** Moves already counted in what's known about someone's habits. */
  counted: Set<number>;
}

interface Model {
  fold: Tally;
  raise: Tally;
}
interface Tally {
  lean: number;
  seen: number;
  expected: number;
  times: number;
}
const freshModel = (): Model => ({ fold: { lean: 0, seen: 0, expected: 0, times: 0 }, raise: { lean: 0, seen: 0, expected: 0, times: 0 } });
/** How fast a habit is picked up, and how far it's ever trusted (shares of the pot). */
const LEARN = 0.012;
const MOST_LEAN = 0.12;

export class Brain {
  private hands = new Map<string, HandMemory>();
  private models = new Map<string, Model>();

  constructor(private readonly random: () => number = Math.random, private readonly adapts = true, private readonly steadies = true) {}

  forget(table: string): void {
    for (const key of this.hands.keys()) if (key.startsWith(`${table}:`)) this.hands.delete(key);
    for (const key of this.models.keys()) if (key.startsWith(`${table}:`)) this.models.delete(key);
  }

  think(spot: Spot, limits: Limits): Advice {
    const started = performance.now();
    const street = spot.board.length ? spot.board.length - 2 : 0;
    const key = `${spot.table}:${spot.me}`;
    let memory = this.hands.get(key);
    if (!memory || memory.hand !== spot.hand) this.hands.set(key, (memory = { hand: spot.hand, streets: new Map(), counted: new Set() }));

    let answer: Answer | null = null;
    try {
      answer = limits.glance ? this.glance(spot, street, limits) : street === 0
        ? spot.players.length === 2 ? this.headsUpPreflop(spot, memory, limits, started) : this.crowdPreflop(spot)
        : this.afterFlop(spot, street, memory, limits, started);
    } catch (err) {
      // A hand it can't follow through the tree is still a hand to play.
      console.error("[solver] fell back to an estimate:", err);
    }
    if (!answer?.moves.length) answer = this.roughly(spot, limits);
    return { ...answer, street, need: spot.toCall > 0 ? spot.toCall / (spot.pot + spot.toCall) : null, ms: performance.now() - started };
  }

  /** What the blueprint does here, against what it makes of their moves. */
  private glance(spot: Spot, street: number, limits: Limits): Answer | null {
    const moves = studiedMoves(spot), walk = moves && walkStudied(spot, street);
    if (!moves || !walk) return null;
    const seat = seatOf(spot, spot.me), range = everyHand(spot.board);
    for (const { move, node, shares } of walk.steps) {
      if (node.player === seat) continue;
      const board = move.street ? spot.board.slice(0, move.street + 2) : [];
      const table = Array.from({ length: rowsOn(node.street) }, (_, row) => {
        const c = chances(walk.bp, node, row);
        return shares.reduce((sum, s) => sum + s.share * c[s.move], 0);
      });
      narrow(range, (c) => table[groupOf(board, c)]);
    }
    const explained = this.explain(spot, [{ id: spot.players[seat === 0 ? 0 : 1].id, range: without(range, spot.hole) }], limits);
    return { ...explained, method: "studied", iterations: 0, accuracy: null, moves: legalMoves(spot, moves.map((m) => ({ ...m, ev: null }))) };
  }

  /** Without a solve: by the ranges their betting suggests, and the price. */
  private roughly(spot: Spot, limits: Limits): Answer {
    if (!spot.board.length) return this.crowdPreflop(spot);
    const gone = new Set(spot.log.filter((m) => m.kind === "fold").map((m) => m.player));
    const ranges = [...preflopRanges(spot)].filter(([id]) => id !== spot.me && !gone.has(id));
    return this.crowdPostflop(spot, ranges.map(([id, range]) => ({ id, range: without(range, [...spot.board, ...spot.hole]) })), limits);
  }

  // ---------------------------------------------------------- before the flop

  private headsUpPreflop(spot: Spot, memory: HandMemory, limits: Limits, started: number): Answer {
    const walk = this.walkPreflop(spot, memory, limits, started);
    const seat = seatOf(spot, spot.me);
    const theirs = without(Float32Array.from(walk.ranges[1 - seat]), spot.hole);
    const explained = this.explain(spot, [{ id: spot.players[seat === 0 ? 0 : 1].id, range: theirs }], limits);
    const combos = spot.hole.length === 2 ? [comboOf(spot.hole[0], spot.hole[1])] : inTheDark(spot.hole[0]);
    const average = (rows: number[][]) => rows[0].map((_, m) => rows.reduce((sum, r) => sum + r[m], 0) / rows.length);

    if (walk.quick?.node) {
      const { solver, node } = walk.quick;
      const shares = average(combos.map((c) => solver.frequencies(node, solver.set.at[c])));
      return { ...explained, method: "solved", iterations: solver.iterations, accuracy: null, moves: this.quickMoves(spot, walk.quick, shares, combos, theirs, limits, 1) };
    }
    const { bp, node, real } = walk;
    if (!bp || !node) return { ...this.crowdPreflop(spot), ...explained };
    const shares = average(combos.map((c) => chances(bp, node, KIND[c])));
    const treeOwes = seat ? node.bet0 : node.bet1;
    const realOwes = real[1 - seat];
    const moves: AdviceMove[] = node.moves.map((m, i) => ({
      kind: m.kind, allIn: m.allIn, share: shares[i], ev: m.kind === "fold" ? 0 : null,
      to: m.kind === "raise" ? (m.allIn ? Infinity : realOwes * (m.to / treeOwes)) : 0,
    }));
    if (limits.explain) {
      // What each is worth, near enough: with the hands played to the end
      // and no more betting after the flop.
      const quick = this.quickPreflop(spot, moves.flatMap((m) => (m.kind === "raise" && !m.allIn ? [m.to] : [])), limits, performance.now());
      if (quick?.node) {
        const worth = this.quickMoves(spot, quick, quick.node.moves.map(() => 0), combos, theirs, limits, 40);
        for (const m of moves) {
          if (m.kind === "fold") continue;
          const same = worth.filter((w) => w.kind === m.kind).sort((x, y) => Math.abs(x.to - Math.min(m.to, 1e12)) - Math.abs(y.to - Math.min(m.to, 1e12)))[0];
          m.ev = m.allIn ? worth.find((w) => w.allIn)?.ev ?? null : same?.ev ?? null;
        }
      }
    }
    return { ...explained, method: "studied", iterations: 0, accuracy: null, moves: legalMoves(spot, moves) };
  }

  private quickMoves(spot: Spot, quick: Quick, shares: number[], combos: number[], theirs: Weights, limits: Limits, looks: number): AdviceMove[] {
    const { solver } = quick, node = quick.node!;
    const worth = limits.explain ? solver.valuesAt(node, listed(solver.set, theirs), Math.max(looks, 60)).values : null;
    return legalMoves(spot, node.moves.map((m, i) => ({
      kind: m.kind, allIn: m.allIn, to: m.allIn ? Infinity : m.to, share: shares[i],
      ev: worth ? combos.reduce((sum, c) => sum + worth[i][solver.set.at[c]], 0) / combos.length : null,
    })));
  }

  /** Both ranges after the betting before the flop, going by the blueprint.
   * A raise it has nothing like is solved on the spot instead. */
  private walkPreflop(spot: Spot, memory: HandMemory, limits: Limits, started: number): PreflopWalk {
    const walk = walkStudied(spot, 0);
    const done = spot.board.length > 0;
    const before = spot.log.filter((m) => m.street === 0).length;
    if (walk && walk.steps.length === before && (walk.node || done)) {
      const { bp } = walk;
      const ranges: [Weights, Weights] = [everyHand(), everyHand()];
      for (const { index, move, node, shares } of walk.steps) {
        const range = ranges[node.player];
        const table = Array.from({ length: KINDS }, (_, k) => chances(bp, node, k));
        if (move.player !== spot.me) this.learn(spot, memory, index, move, node.moves.map((x) => x.kind), node.moves.map((_, i) => mean(range, (c) => table[KIND[c]][i])));
        const chance = table.map((c) => shares.reduce((sum, s) => sum + s.share * c[s.move], 0));
        narrow(range, (c) => chance[KIND[c]]);
      }
      return { ranges, bp, node: walk.node, real: walk.real, quick: null };
    }
    const real = walk?.real ?? [0, 0];
    const quick = this.quickPreflop(spot, [], limits, started);
    if (!quick) return { ranges: [everyHand(), everyHand()], bp: null, node: null, real, quick: null };
    const after = ([0, 1] as const).map((seat) => weightsAfter(quick.solver, seat, quick.nodes, quick.taken)) as [Weights, Weights];
    return { ranges: after, bp: null, node: null, real, quick };
  }

  /** What two players' betting before the flop leaves each of them with. */
  rangesBefore(spot: Spot, ms: number): Map<string, Weights> {
    const { ranges } = this.walkPreflop(spot, { hand: spot.hand, streets: new Map(), counted: new Set(spot.log.keys()) }, { ms }, performance.now());
    return new Map([[spot.players[1].id, ranges[0]], [spot.players[0].id, ranges[1]]]);
  }

  /** Before the flop, solved in a moment, as if nobody could bet after it. */
  private quickPreflop(spot: Spot, sizes: number[], limits: Limits, started: number): Quick | null {
    const [big, button] = spot.players;
    const stack = Math.min(big.chips, button.chips);
    const path = spot.log.filter((m) => m.street === 0).map((m): Move => ({ kind: m.kind, to: Math.min(m.to, stack), allIn: Math.min(m.to, stack) >= stack }));
    const deep = path.filter((m) => m.kind === "raise").length;
    const tree = buildTree({
      street: 0, pot: 0, stack, bets: [Math.min(button.blind, stack), Math.min(big.blind, stack)], first: 0, bigBlind: spot.bigBlind, checkdown: true,
      sizes: { 0: { bet: [], raise: [], most: deep + 2, shoveUnder: 1e9 } },
      preflop: (toMatch, raises) => (raises === deep && sizes.length ? sizes : raises > deep + 1 ? [] : [toMatch * 2.6]),
      path,
    });
    const set = handSet([]);
    const even = new Float32Array(set.n).fill(1 / set.n);
    const solver = new Solver({ tree, set, board: [], ranges: [even, even], random: this.random });
    solver.run({ until: started + limits.ms, iterations: Math.min(ENOUGH[0], limits.iterations ?? Infinity) });
    const node = tree.path[path.length];
    return tree.path.length >= path.length && (node || spot.board.length) ? { solver, node: node ?? null, nodes: tree.path.slice(0, path.length), taken: path.map((m, i) => takenAt(tree.path[i], m, stack, 0)) } : null;
  }

  // ---------------------------------------------------------- after the flop

  private afterFlop(spot: Spot, street: number, memory: HandMemory, limits: Limits, started: number): Answer {
    const ranges = new Map<string, Weights>();
    if (spot.players.length === 2) {
      const { ranges: r } = memory.streets.size ? { ranges: null } : this.walkPreflop(spot, memory, { ...limits, ms: limits.ms * 0.3 }, started);
      const first = memory.streets.get(1);
      ranges.set(spot.players[1].id, r?.[0] ?? Float32Array.from(first?.ranges[0] ?? everyHand()));
      ranges.set(spot.players[0].id, r?.[1] ?? Float32Array.from(first?.ranges[1] ?? everyHand()));
    } else for (const [id, w] of preflopRanges(spot)) ranges.set(id, w);

    let left = spot.players.map((p) => p.id);
    const goneBy = (s: number) => new Set(spot.log.filter((m) => m.street < s && m.kind === "fold").map((m) => m.player));
    const putBy = (id: string, s: number) => spot.players.find((p) => p.id === id)!.blind + spot.log.reduce((sum, m) => sum + (m.player === id && m.street < s ? m.put : 0), 0);

    for (let s = 1; s <= street; s++) {
      const gone = goneBy(s);
      left = left.filter((id) => !gone.has(id));
      const board = spot.board.slice(0, s + 2);
      for (const id of left) without(ranges.get(id)!, board);
      const pot = spot.players.reduce((sum, p) => sum + putBy(p.id, s), 0);
      const indexed = spot.log.map((m, index) => ({ m, index })).filter(({ m }) => m.street === s);

      if (left.length === 2) {
        const [first, last] = left;
        const behind = (id: string) => spot.players.find((p) => p.id === id)!.chips - putBy(id, s);
        const stack = Math.min(behind(first), behind(last));
        if (stack <= 0) continue;
        const now = s === street;
        const solve = this.solveStreet(spot, s, board, [ranges.get(last)!, ranges.get(first)!], pot, stack, indexed.map(({ m }) => m), memory,
          now ? limits : { ...limits, ms: Math.min(limits.ms * 0.35, 350) }, now ? started : performance.now(), [last, first]);
        const nodes = followed(solve, indexed.map(({ m }) => m), stack);
        // What the others did, against what was expected of them.
        nodes.taken.forEach((_, i) => {
          const { m, index } = indexed[i];
          if (m.player === spot.me) return;
          const node = nodes.nodes[i], range = weightsAfter(solve.solver, node.player, nodes.nodes.slice(0, i), nodes.taken.slice(0, i));
          this.learn(spot, memory, index, m, node.moves.map((x) => x.kind), node.moves.map((_, k) => mean(range, (c) => { const h = solve.set.at[c]; return h < 0 ? 0 : solve.solver.frequencies(node, h)[k]; })));
        });
        if (now) return this.solvedAnswer(spot, solve, nodes.nodes, nodes.taken, nodes.at, limits, [last, first]);
        ranges.set(last, weightsAfter(solve.solver, 0, nodes.nodes, nodes.taken));
        ranges.set(first, weightsAfter(solve.solver, 1, nodes.nodes, nodes.taken));
        continue;
      }

      // A crowd: by how good each hand is, and each player's habits.
      const read = readStreet(board);
      const inFor = new Map(left.map((id) => [id, 0]));
      let potNow = pot;
      for (const { m } of indexed) {
        const most = Math.max(...inFor.values());
        const w = ranges.get(m.player);
        if (w && m.player !== spot.me) applyMove(w, read, m.kind, m.kind === "raise" ? (m.to - most) / Math.max(1, potNow) : (most - (inFor.get(m.player) ?? 0)) / Math.max(1, potNow), habitsOf(spot, m.player));
        if (m.kind === "raise" || m.kind === "call") inFor.set(m.player, m.to);
        potNow += m.put;
      }
      if (s === street) {
        const still = left.filter((id) => id !== spot.me && !spot.log.some((m) => m.player === id && m.kind === "fold"));
        return this.crowdPostflop(spot, still.map((id) => ({ id, range: without(ranges.get(id)!, spot.hole) })), limits);
      }
    }
    // All in already on an earlier street: there's nothing to decide.
    return { ...this.crowdPreflop(spot) };
  }

  private solveStreet(
    spot: Spot, street: number, board: number[], ranges: [Weights, Weights], pot: number, stack: number,
    moves: LoggedMove[], memory: HandMemory, limits: Limits, started: number, seats: [string, string]
  ): StreetSolve {
    const key = board.join(",");
    let solve = memory.streets.get(street);
    if (!solve || solve.board !== key || !fits(solve, moves, stack)) {
      const mine = spot.hole.length === 2 ? comboOf(spot.hole[0], spot.hole[1]) : -1;
      ranges = thin(ranges, HANDS[street], mine, this.random);
      const set = handSet(board, (c) => c === mine || ranges[0][c] > 0 || ranges[1][c] > 0);
      const me = seats.indexOf(spot.me);
      const lists = ranges.map((r, i) => listed(set, r, i === me ? 0.0015 : 0)) as [Float32Array, Float32Array];
      const tree = buildTree({
        street, pot, stack, bets: [0, 0], first: 1, bigBlind: Math.min(spot.bigBlind, stack), sizes: LIVE[street],
        path: moves.map((m) => ({ kind: m.kind, to: Math.min(m.to, stack), allIn: m.allIn })),
      });
      const leans = seats.map((id) => (id === spot.me ? null : this.leanFor(spot, id))) as [Lean | null, Lean | null];
      solve = { board: key, tree, set, ranges, pot, solver: new Solver({ tree, set, board, ranges: lists, random: this.random, leans }) };
      memory.streets.set(street, solve);
    }
    const left = Math.min(ENOUGH[street], limits.iterations ?? Infinity) - solve.solver.iterations;
    if (left > 0) solve.solver.run({ until: Math.max(started + limits.ms, performance.now() + 5), iterations: left });
    return solve;
  }

  private solvedAnswer(spot: Spot, solve: StreetSolve, nodes: TreeNode[], taken: number[], at: TreeNode, limits: Limits, seats: [string, string]): Answer {
    const { solver, set } = solve;
    const me = seats.indexOf(spot.me) as Seat;
    if (at.type !== DECISION || at.player !== me) throw new Error("not this player's decision");
    // With a card still face down: every hand it could be, the same amount.
    const mine = (spot.hole.length === 2 ? [comboOf(spot.hole[0], spot.hole[1])] : inTheDark(spot.hole[0])).map((c) => set.at[c]).filter((h) => h >= 0);
    if (!mine.length) throw new Error("own hand not in the solve");
    const usual = (of: (h: number, move: number) => number) => at.moves.map((_, m) => mine.reduce((sum, h) => sum + of(h, m), 0) / mine.length);
    const often = mine.map((h) => solver.frequencies(at, h));
    const theirs = without(weightsAfter(solver, (1 - me) as Seat, nodes, taken), spot.hole);
    const shares = this.steadied(spot, at, usual((h, m) => often[mine.indexOf(h)][m]), solver.iterations);
    const worth = limits.explain ? solver.valuesAt(at, listed(set, theirs), looksFor(at.street, solver.iterations)).values : null;
    const value = worth && usual((h, m) => worth[m][h]);
    const exploitable = limits.explain ? solver.exploitable() : null;
    return {
      ...this.explain(spot, [{ id: seats[1 - me], range: theirs }], limits),
      method: "solved",
      iterations: solver.iterations,
      accuracy: exploitable === null ? null : Math.max(0, exploitable) / solve.pot,
      moves: legalMoves(spot, at.moves.map((m, i) => ({ kind: m.kind, allIn: m.allIn, to: m.to, share: shares[i], ev: value ? value[i] : null }))),
    };
  }

  /** A solve that had little time is steadied by what the blueprint does
   * here: the less time, the more. */
  private steadied(spot: Spot, at: TreeNode, shares: number[], iterations: number): number[] {
    const trust = iterations / (iterations + STEADY);
    const known = this.steadies && trust < 0.9 ? studiedShares(spot) : null;
    if (!known) return shares;
    const kinds = at.moves.map((m) => m.kind);
    const total = (kind: MoveKind) => shares.reduce((sum, s, i) => sum + (kinds[i] === kind ? s : 0), 0);
    return shares.map((s, i) => {
      const kind = kinds[i], all = total(kind), theirs = known[kind] ?? 0;
      const ofKind = kinds.filter((k) => k === kind).length;
      return trust * s + (1 - trust) * theirs * (all > 0 ? s / all : 1 / ofKind);
    });
  }

  // ---------------------------------------------------------- habits

  /** Someone made a move: how often would a balanced player have? */
  private learn(spot: Spot, memory: HandMemory, index: number, m: LoggedMove, kinds: MoveKind[], expected: number[]): void {
    if (memory.counted.has(index)) return;
    memory.counted.add(index);
    const model = this.modelOf(spot, m.player);
    const of = (kind: MoveKind) => kinds.reduce((sum, k, i) => sum + (k === kind ? expected[i] : 0), 0);
    for (const what of ["fold", "raise"] as const) {
      if (!kinds.includes(what)) continue;
      const tally = model[what], seen = m.kind === what ? 1 : 0, ought = of(what);
      tally.seen += seen;
      tally.expected += ought;
      tally.times++;
      tally.lean = Math.max(-MOST_LEAN, Math.min(MOST_LEAN, tally.lean + LEARN * (seen - ought)));
    }
  }

  private modelOf(spot: Spot, id: string): Model {
    const key = `${spot.table}:${id}`;
    let model = this.models.get(key);
    if (!model) this.models.set(key, (model = freshModel()));
    return model;
  }

  private leanFor(spot: Spot, id: string): Lean | null {
    if (!this.adapts) return null;
    const { fold, raise } = this.modelOf(spot, id);
    return Math.abs(fold.lean) + Math.abs(raise.lean) < 0.004 ? null : { fold: fold.lean, raise: raise.lean };
  }

  private habitsSeen(spot: Spot, id: string): Habit[] {
    const model = this.models.get(`${spot.table}:${id}`);
    if (!model) return [];
    return (["fold", "raise"] as const).flatMap((what) => {
      const { seen, expected, times } = model[what];
      if (times < 8) return [];
      const gap = (seen - expected) / times, spread = Math.sqrt(Math.max(0.02, (expected / times) * (1 - expected / times)) / times);
      return Math.abs(gap) > 1.3 * spread && Math.abs(gap) > 0.06 ? [{ what, seen: seen / times, expected: expected / times, times }] : [];
    });
  }

  // ---------------------------------------------------------- more than two

  private crowdPreflop(spot: Spot): Answer {
    const ranges = preflopRanges(spot);
    const folded = new Set(spot.log.filter((m) => m.kind === "fold").map((m) => m.player));
    const others = spot.players.filter((p) => p.id !== spot.me && !folded.has(p.id));
    const n = spot.players.length;
    const at = spot.players.findIndex((p) => p.id === spot.me);
    const behind = n - 1 - ((at + n - (n === 2 ? 1 : 2)) % n);
    const raised = spot.log.filter((m) => m.street === 0 && m.kind === "raise");
    const limpers = spot.log.filter((m) => m.street === 0 && m.kind === "call").length;
    const pct = spot.hole.length === 2 ? preflopPercentile(spot.hole[0], spot.hole[1]) : 0.5;
    const seen = others.map((p) => ({ id: p.id, range: without(ranges.get(p.id)!, spot.hole) }));
    // Those who've put chips in on purpose are who it's up against.
    const voluntary = seen.filter(({ id }) => spot.log.some((m) => m.player === id && (m.kind === "raise" || m.kind === "call")));
    const equity = this.equity(spot, voluntary.length ? voluntary : seen, 5_000);
    const mine = spot.players[at];
    const stack = mine.chips / spot.bigBlind;
    const curve = (x: number, from: number, soft: number) => 1 / (1 + Math.exp((from - x) / soft));
    const need = spot.toCall / (spot.pot + spot.toCall);
    const inPosition = behind <= 2 && behind > 0;
    let raise: number, call: number;
    if (!raised.length) {
      const share = [0.2, 0.4, 0.46, 0.28, 0.21, 0.17, 0.15, 0.13][Math.min(7, behind)] * (n === 2 ? 1.7 : 1) * (limpers ? 0.7 : 1);
      raise = curve(pct, 1 - share, 0.015);
      call = (1 - raise) * (spot.toCall === 0 ? 1 : limpers || behind === 1 ? curve(pct, 1 - share * 1.7, 0.02) : 0);
    } else {
      const theirs = voluntary.length ? Math.min(...voluntary.map((v) => widthOf(v.range))) : 0.2;
      raise = curve(pct, 1 - Math.max(0.018, theirs * (raised.length > 1 ? 0.22 : 0.3)), 0.012);
      call = (1 - raise) * curve(equity * (inPosition ? 0.96 : 0.86), need + 0.015, 0.012);
    }
    // Worked out ahead of time, for nearly everything that comes up. (With
    // one card face down there's no saying which hand it is.)
    const book = spot.hole.length === 2 ? byTheBook(spot, KIND[comboOf(spot.hole[0], spot.hole[1])]) : null;
    if (book) return { ...this.shown(spot, seen, equity), method: "studied", iterations: 0, accuracy: null, moves: legalMoves(spot, book) };
    const last = raised.at(-1)?.to ?? spot.bigBlind;
    const to = stack <= 14 ? Infinity : raised.length ? last * (inPosition ? 3 : 3.6) : spot.bigBlind * (2.4 + limpers);
    const calls: AdviceMove = { kind: spot.toCall > 0 ? "call" : "check", to: 0, allIn: false, share: call, ev: spot.toCall > 0 ? equity * (spot.pot + spot.toCall) - spot.toCall : null };
    return {
      ...this.shown(spot, seen, equity),
      method: "estimated", iterations: 0, accuracy: null,
      moves: legalMoves(spot, [
        ...(spot.toCall > 0 ? [{ kind: "fold" as const, to: 0, allIn: false, share: Math.max(0, 1 - raise - call), ev: 0 }] : []),
        calls,
        { kind: "raise", to, allIn: to === Infinity, share: raise, ev: null },
      ]),
    };
  }

  private crowdPostflop(spot: Spot, versus: { id: string; range: Weights }[], limits: Limits): Answer {
    const equity = this.equity(spot, versus, 6_000);
    const read = readStreet(spot.board);
    const last = spot.players.filter((p) => p.id === spot.me || versus.some((v) => v.id === p.id)).at(-1)!.id === spot.me;
    const river = spot.board.length === 5;
    const { pot, toCall } = spot;
    // Part of the equity slips away with betting still to come.
    const kept = river ? 1 : last ? 0.95 : 0.86;
    const options: AdviceMove[] = [];
    if (toCall > 0) {
      options.push({ kind: "fold", to: 0, allIn: false, share: 0, ev: 0 });
      options.push({ kind: "call", to: 0, allIn: false, share: 0, ev: equity * kept * (pot + toCall) - toCall });
    } else options.push({ kind: "check", to: 0, allIn: false, share: 0, ev: equity * kept * pot });
    if (spot.maxRaise !== null && spot.minRaise !== null) {
      const matched = spot.maxRaise - (spot.players.find((p) => p.id === spot.me)!.chips - putBy(spot, spot.me));
      const bet = matched + toCall;
      const sizes = (river ? [0.5, 0.9] : [0.4, 0.8]).map((f) => bet + f * (pot + toCall)).map((to) => Math.min(Math.max(to, spot.minRaise!), spot.maxRaise!));
      if (spot.maxRaise - bet <= 1.3 * (pot + toCall)) sizes.push(spot.maxRaise);
      for (const to of new Set(sizes)) {
        const risk = to - matched, size = (to - bet) / (pot + toCall);
        let allFold = 1;
        const callers = versus.map(({ id, range }) => {
          const habits = habitsOf(spot, id), stays = Float32Array.from(range);
          let before = 0, after = 0;
          for (let h = 0; h < read.set.n; h++) {
            const c = read.set.combo[h];
            before += range[c];
            after += stays[c] *= likelihood("call", read.strength[h], read.draws[h] === 1, size, habits) + 0.6 * likelihood("raise", read.strength[h], false, size, { ...habits, bluffiness: 0, aggression: 0.3 });
          }
          const stay = before > 0 ? Math.min(1, after / before) : 0.5;
          allFold *= 1 - stay;
          return { id, range: stays, stay };
        });
        const likely = callers.sort((x, y) => y.stay - x.stay).slice(0, 1);
        const called = this.equity(spot, likely, 3_000);
        const ev = allFold * pot + (1 - allFold) * (called * (river ? 1 : 0.95) * (pot + risk + (to - bet)) - risk);
        options.push({ kind: "raise", to, allIn: to >= spot.maxRaise, share: 0, ev });
      }
    }
    const best = Math.max(...options.map((o) => o.ev!));
    const soft = pot * 0.035;
    const weights = options.map((o) => Math.exp((o.ev! - best) / soft));
    const sum = weights.reduce((a, b) => a + b, 0);
    options.forEach((o, i) => { o.share = weights[i] / sum; });
    return { ...this.shown(spot, versus, equity), method: "estimated", iterations: 0, accuracy: null, moves: legalMoves(spot, options), ...(limits.explain ? {} : { versus: [] }) };
  }

  // ---------------------------------------------------------- what's shown

  private explain(spot: Spot, versus: { id: string; range: Weights }[], limits: Limits): Pick<Answer, "equity" | "versus"> {
    if (!limits.explain) return { equity: NaN, versus: [] };
    return this.shown(spot, versus, this.equity(spot, versus, 12_000));
  }

  private shown(spot: Spot, versus: { id: string; range: Weights }[], equity: number): Pick<Answer, "equity" | "versus"> {
    return { equity, versus: versus.map(({ id, range }) => ({ id, grid: gridOf(range, [...spot.board, ...spot.hole]), width: widthOf(range), habits: this.habitsSeen(spot, id) })) };
  }

  /** Our share of the pot against hands drawn from everyone's ranges, with
   * the rest of the board dealt from the cards nobody has seen. */
  private equity(spot: Spot, versus: { range: Weights }[], tries: number): number {
    if (!versus.length) return 1;
    const random = this.random;
    const piles = versus.map(({ range }) => {
      const upTo = new Float64Array(COMBOS);
      let sum = 0;
      for (let i = 0; i < COMBOS; i++) upTo[i] = sum += range[i];
      return { upTo, sum };
    });
    if (piles.some((p) => p.sum <= 0)) return 0.5;
    const mine = new Uint8Array(7), theirs = new Uint8Array(7), used = new Uint8Array(52);
    let won = 0, counted = 0;
    for (let i = 0; i < tries; i++) {
      used.fill(0);
      for (const c of spot.board) used[c] = 1;
      for (const c of spot.hole) used[c] = 1;
      const pick = () => {
        let c;
        do c = Math.floor(random() * 52); while (used[c]);
        used[c] = 1;
        return c;
      };
      const held = versus.map((_, k) => {
        const { upTo, sum } = piles[k], x = random() * sum;
        let lo = 0, hi = COMBOS - 1;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (upTo[mid] > x) hi = mid;
          else lo = mid + 1;
        }
        return lo;
      });
      let clash = false;
      for (const c of held) {
        if (used[CARD_A[c]] || used[CARD_B[c]]) { clash = true; break; }
        used[CARD_A[c]] = used[CARD_B[c]] = 1;
      }
      if (clash) continue;
      mine[0] = spot.hole[0];
      mine[1] = spot.hole[1] ?? pick();
      for (let k = 0; k < 5; k++) mine[2 + k] = theirs[2 + k] = spot.board[k] ?? pick();
      const score = scoreCodes(mine, 7);
      let level = 1, best = true;
      for (const c of held) {
        theirs[0] = CARD_A[c];
        theirs[1] = CARD_B[c];
        const other = scoreCodes(theirs, 7);
        if (other > score) { best = false; break; }
        if (other === score) level++;
      }
      if (best) won += 1 / level;
      counted++;
    }
    return counted ? won / counted : 0.5;
  }
}

type Answer = Omit<Advice, "street" | "need" | "ms">;
interface Quick {
  solver: Solver;
  /** Whose turn it is there. Null once the flop's out. */
  node: TreeNode | null;
  nodes: TreeNode[];
  taken: number[];
}
interface PreflopWalk {
  /** [the button's, the big blind's] */
  ranges: [Weights, Weights];
  bp: Blueprint | null;
  node: TreeNode | null;
  /** What each has in, in the table's chips. */
  real: [number, number];
  quick: Quick | null;
}

/** Boards dealt out to say what each move is worth. A server too slow to go
 * round often doesn't get to deal many of them either. */
const looksFor = (street: number, iterations: number): number => (street === 3 ? 1 : Math.max(14, Math.min(street === 2 ? 44 : 60, iterations)));

const putBy = (spot: Spot, id: string): number => spot.players.find((p) => p.id === id)!.blind + spot.log.reduce((sum, m) => sum + (m.player === id ? m.put : 0), 0);

const habitsOf = (spot: Spot, id: string): Habits => spot.reads[id] ?? { aggression: 0.5, foldToBet: 0.45, bluffiness: 0.2 };

/** Every hand they could have with one card face down. */
const inTheDark = (card: number): number[] => Array.from({ length: 52 }, (_, c) => c).filter((c) => c !== card).map((c) => comboOf(card, c));

export function mean(range: Weights, of: (combo: number) => number): number {
  let sum = 0, all = 0;
  for (let c = 0; c < COMBOS; c++) if (range[c] > 0) { sum += range[c] * of(c); all += range[c]; }
  return all > 0 ? sum / all : 0;
}

/** What's left of a range after a move each hand makes this often, with
 * some doubt that it was made for the reasons the solver would have. */
export function narrow(range: Weights, chance: (combo: number) => number, doubt = DOUBT): void {
  const usual = mean(range, chance);
  for (let c = 0; c < COMBOS; c++) if (range[c] > 0) range[c] *= (1 - doubt) * chance(c) + doubt * Math.max(usual, 1e-4);
}

/** Two ranges down to about so many hands between them. */
export function thin(ranges: [Weights, Weights], target: number, keep: number, random: () => number): [Weights, Weights] {
  const most = ranges.map((r) => r.reduce((a, b) => Math.max(a, b), 0) || 1);
  const weight = Float32Array.from({ length: COMBOS }, (_, c) => Math.max(ranges[0][c] / most[0], ranges[1][c] / most[1]));
  // Those too unlikely to matter go whatever happens.
  for (let c = 0; c < COMBOS; c++) if (weight[c] < 0.002) weight[c] = 0;
  let lo = 1, hi = 1e4;
  const kept = (k: number) => weight.reduce((sum, w) => sum + Math.min(1, w * k), 0);
  if (kept(hi) > target) for (let i = 0; i < 24; i++) {
    const mid = Math.sqrt(lo * hi);
    if (kept(mid) > target) hi = mid;
    else lo = mid;
  }
  const out: [Weights, Weights] = [Float32Array.from(ranges[0]), Float32Array.from(ranges[1])];
  for (let c = 0; c < COMBOS; c++) {
    const chance = c === keep ? 1 : Math.min(1, weight[c] * hi);
    const stays = chance > 0 && random() < chance;
    for (const w of out) w[c] = stays ? w[c] / chance : 0;
  }
  return out;
}

export function weightsAfter(solver: Solver, seat: Seat, nodes: readonly TreeNode[], taken: readonly number[], doubt = DOUBT): Weights {
  const out = solver.startingWeights(seat);
  nodes.forEach((node, i) => {
    if (node.player !== seat || taken[i] === undefined) return;
    narrow(out, (c) => solver.frequencies(node, solver.set.at[c])[taken[i]], doubt);
  });
  return out;
}

/** A range as a list for a hand set, adding up to 1, with at least `floor`
 * of the likeliest hand's weight on every one. */
export function listed(set: HandSet, weights: Weights, floor = 0): Float32Array {
  const out = new Float32Array(set.n);
  let most = 0, sum = 0;
  for (let h = 0; h < set.n; h++) most = Math.max(most, (out[h] = weights[set.combo[h]]));
  if (most <= 0) return out.fill(1 / set.n);
  for (let h = 0; h < set.n; h++) sum += out[h] = Math.max(out[h], most * floor);
  for (let h = 0; h < set.n; h++) out[h] /= sum;
  return out;
}

/** Which of a node's moves a real one is. */
export function takenAt(node: TreeNode, m: Pick<Move, "kind" | "to">, ceiling: number, slack: number): number {
  const to = Math.min(m.to, ceiling);
  if (m.kind !== "raise") {
    const same = node.moves.findIndex((x) => x.kind === m.kind);
    return same >= 0 ? same : node.moves.findIndex((x) => x.kind === "check" || x.kind === "call");
  }
  let best = -1;
  node.moves.forEach((x, i) => {
    if (x.kind === "raise" && Math.abs(x.to - to) <= slack + 0.02 && (best < 0 || Math.abs(x.to - to) < Math.abs(node.moves[best].to - to))) best = i;
  });
  return best;
}

const slackOf = (solve: StreetSolve) => solve.pot * 0.05;

function fits(solve: StreetSolve, moves: LoggedMove[], stack: number): boolean {
  let node = solve.tree.root;
  for (const m of moves) {
    if (node.type !== 0) return false;
    const i = takenAt(node, m, stack, slackOf(solve));
    if (i < 0) return false;
    node = node.kids[i];
  }
  return true;
}

function followed(solve: StreetSolve, moves: LoggedMove[], stack: number): { nodes: TreeNode[]; taken: number[]; at: TreeNode } {
  const nodes: TreeNode[] = [], taken: number[] = [];
  let node = solve.tree.root;
  for (const m of moves) {
    if (node.type !== 0) break;
    const i = takenAt(node, m, stack, slackOf(solve));
    if (i < 0) break;
    nodes.push(node);
    taken.push(i);
    node = node.kids[i];
  }
  return { nodes, taken, at: node };
}

/** The moves as the table would have them: sizes within the rules, a raise
 * nobody can make left out, and shares that add up to 1. */
export function legalMoves(spot: Spot, moves: AdviceMove[]): AdviceMove[] {
  const out: AdviceMove[] = [];
  const step = Math.max(1, spot.bigBlind / 2);
  for (const m of moves) {
    let kind = m.kind;
    if (kind === "check" && spot.toCall > 0) kind = "call";
    if (kind === "call" && spot.toCall === 0) kind = "check";
    if (kind === "fold" && spot.toCall === 0) kind = "check";
    let to = 0, allIn = false;
    if (kind === "raise") {
      if (spot.minRaise === null || spot.maxRaise === null) kind = spot.toCall > 0 ? "call" : "check";
      else {
        to = Math.min(spot.maxRaise, Math.max(spot.minRaise, Number.isFinite(m.to) ? Math.round(m.to / step) * step : spot.maxRaise));
        if (m.allIn || to >= spot.maxRaise * 0.9) to = spot.maxRaise;
        allIn = to >= spot.maxRaise;
      }
    }
    const same = out.find((x) => x.kind === kind && x.to === to);
    if (same) {
      same.share += m.share;
      if (m.ev !== null) same.ev = same.ev === null ? m.ev : Math.max(same.ev, m.ev);
    } else out.push({ kind, to, allIn, share: m.share, ev: m.ev });
  }
  const sum = out.reduce((a, m) => a + m.share, 0);
  for (const m of out) m.share = sum > 0 ? m.share / sum : 1 / out.length;
  return out;
}

/** How likely each of the 169 kinds is, the likeliest at 1. */
export function gridOf(range: Weights, dead: readonly number[]): number[] {
  const sum = new Float64Array(KINDS), count = new Uint16Array(KINDS), possible = everyHand(dead);
  for (let c = 0; c < COMBOS; c++) if (possible[c]) { sum[KIND[c]] += range[c]; count[KIND[c]]++; }
  const each = Array.from(sum, (v, k) => (count[k] ? v / count[k] : 0));
  const most = Math.max(...each);
  return each.map((v) => (most > 0 ? Math.round((v / most) * 100) / 100 : 0));
}

/** How much of every hand that's as much as: 1 any two cards. */
export function widthOf(range: Weights): number {
  let sum = 0, squares = 0, count = 0;
  for (let c = 0; c < COMBOS; c++) { sum += range[c]; squares += range[c] * range[c]; if (range[c] > 0) count++; }
  return squares > 0 && count ? Math.min(1, (sum * sum) / squares / 1326) : 0;
}
