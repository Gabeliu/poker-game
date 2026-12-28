import type { Basis, CoachMove, CoachStudy, Place, Rival, Situation, Verdict } from "@/lib/academy";
import { gradeOf, leakOf } from "@/lib/academy";
import type { LoggedMove } from "../observer";
import { chances } from "./blueprint";
import { advice, bookPage, placeOf, walkBook, type BookWalk } from "./book";
import { Brain, HANDS, LIVE, gridOf, listed, mean, narrow, takenAt, thin, weightsAfter, widthOf } from "./brain";
import { COMBOS, KIND, KINDS, KIND_SIZE, boardBuckets, comboOf, handSet, rankHands, riverBuckets, type HandSet } from "./cards";
import { Solver, settled, type Sample } from "./cfr";
import { CrowdSolver } from "./crowd";
import { headsWorth } from "./heads";
import { drawOf, handClass, improvements, makeupOf, oddsOf, rangeEdge, startClass, textureOf, type HandOdds } from "./look";
import { applyMove, everyHand, preflopRanges, readStreet, without, type Weights } from "./ranges";
import type { Spot } from "./spot";
import { seatOf, walkStudied } from "./studied";
import { buildTree, type Move, type MoveKind, type Seat, type Tree, type TreeNode } from "./tree";

/**
 * The Academy's coach: takes a decision apart. What every option is worth,
 * how often a balanced player takes each, what the others are likely to
 * hold, and then how the move that was made measures up.
 *
 * It knows what the player it's for knows (a Spot) and nothing else, so a
 * decision is judged on what could be known when it was made. It never sees
 * the other hands, and never asks how it turned out.
 *
 * Where its answers come from:
 *  - after the flop with two left, the street is solved there and then
 *    (cfr.ts), with the bets that were really made;
 *  - with more in, a street at a time (crowd.ts), which is rougher;
 *  - before the flop, from strategies worked out ahead of time: the
 *    blueprint one against one, the book with three or more.
 * Everyone's taken to play a balanced game: what a real opponent does
 * differently is a separate look (`exploit`), never mixed into the grade.
 */

/** Times round after which more hardly changes a thing, and before which
 * there's nothing worth saying. */
const ENOUGH: Record<number, number> = { 1: 240, 2: 420, 3: 700 };
const LEAST: Record<number, number> = { 1: 50, 2: 70, 3: 160 };
const CROWD_ENOUGH: Record<number, number> = { 1: 320, 2: 320, 3: 420 };
/** What an earlier street gets, when it hasn't been solved on the way.
 * (Twice this is twice the wait and no nearer a solve several times as long:
 * measured on forty river situations.) */
const EARLIER: Record<number, number> = { 1: 100, 2: 120 };
/** The sizes tried at the decision being looked at (shares of the pot):
 * the table's own buttons. Elsewhere in the tree, fewer. */
const HERE = { bet: [0.33, 0.5, 0.75, 1], raise: [0.5, 1] } as const;
const SIZES: typeof LIVE = {
  1: { ...LIVE[1], 1: { ...LIVE[1][1], bet: [0.33, 0.75] } },
  2: { ...LIVE[2], 2: { ...LIVE[2][2], bet: [0.33, 0.75] } },
  3: { 3: { ...LIVE[3][3], bet: [0.33, 0.75], raise: [0.8] } },
};
/** How much of a range is kept however little a move looked like it. */
const DOUBT = 0.06;

/** How far off a move's worth usually is against the best one's, as a share
 * of the pot: the margin is never less. Measured by solving some two hundred
 * of the Academy's own situations twice over. */
const APART: Record<number, number> = { 1: 0.015, 2: 0.01, 3: 0.005 };
/** The same for a move a balanced player hardly ever makes: how it does
 * hangs on a few of the other's hands, and nobody's sure of those. */
const SELDOM = 0.08, SELDOM_APART = 0.025;

/** One street of a hand, being worked out. */
interface StreetWork {
  street: number;
  board: string;
  /** How it got to this street: having another go at a hand can come back
   * to the same cards another way. */
  past: string;
  /** Everyone in at the start of it, in the order they act. */
  ids: string[];
  /** Goes on for so long. False when it's gone far enough. */
  run(until: number, most: number): boolean;
  readonly iterations: number;
  /** The street's moves so far are in it, as they were. */
  fits(moves: readonly LoggedMove[], sizes: readonly number[]): boolean;
  /** Everyone's range after those moves. */
  ranges(moves: readonly LoggedMove[]): Map<string, Weights>;
  /** What was expected of whoever made each: how often each kind of move. */
  expected(moves: readonly LoggedMove[]): Partial<Record<MoveKind, number>>[];
  /** What whoever's turn it is after them does, over everything they could
   * be holding. */
  next(moves: readonly LoggedMove[]): OftenMove[];
  answer(moves: readonly LoggedMove[], fair: number, tilt: { id: string; fold: number; raise: number } | null, final: boolean): Answer | null;
  basis: Basis;
}

/** A move and how often it's made. */
export interface OftenMove { kind: MoveKind; to: number; allIn: boolean; often: number }

interface Answer {
  moves: { kind: MoveKind; to: number; allIn: boolean; share: number; ev: number; margin: number; folds: number | null; stays: Map<string, Weights> | null }[];
  /** The same moves' worth with someone leaning on a habit. */
  tilted: number[] | null;
  accuracy: number | null;
}

interface Tally { seen: number; expected: number; times: number }
interface HandWork {
  key: string;
  streets: Map<number, StreetWork>;
  start: Map<string, Weights> | null;
  counted: Set<number>;
}

const streetOf = (spot: Pick<Spot, "board">): number => (spot.board.length ? spot.board.length - 2 : 0);

/** One decision, from the moment it's someone's turn. */
export interface Decision {
  spot: Spot;
  turn: string;
  /** Works on for so long; true once there's no more worth doing. */
  step(ms: number): boolean;
  /** Enough has been done to say something. */
  readonly ready: boolean;
  /** The whole account of it, as it stands. */
  study(final?: boolean): CoachStudy;
}

export class Coach {
  private readonly brain: Brain;
  private hand: HandWork | null = null;
  private readonly habits = new Map<string, { fold: Tally; raise: Tally }>();

  constructor(private readonly random: () => number = Math.random) {
    this.brain = new Brain(random, false, false);
  }

  /** Forget everyone's habits: another table. */
  forget(): void {
    this.habits.clear();
    this.hand = null;
  }

  // ------------------------------------------------------------ a decision

  open(spot: Spot, also: readonly number[] = []): Decision {
    const work = this.handOf(spot), street = streetOf(spot), turn = `${spot.hand}:${spot.log.length}`;
    const started = performance.now();
    if (!street) return this.beforeFlop(spot, turn, started);

    let now: StreetWork | null = null, stage = 1;
    const moves = spot.log.filter((m) => m.street === street);
    /** The streets on the way first (what everyone did on them says what
     * they've got), then this one. */
    const step = (ms: number): boolean => {
      const until = performance.now() + ms;
      while (stage < street) {
        const at = this.streetWork(spot, stage, work, []);
        if (at && !at.run(until, EARLIER[stage])) return false;
        stage++;
        if (performance.now() >= until) return false;
      }
      now ??= this.streetWork(spot, street, work, also);
      return now ? now.run(until, now.basis === "crowd" ? CROWD_ENOUGH[street] : ENOUGH[street]) : true;
    };
    return {
      spot, turn, step,
      get ready() { return !!now && now.iterations >= LEAST[street] * (now.basis === "crowd" ? 1.4 : 1); },
      study: (final = false) => {
        while (!now) step(400);
        return this.studyOf(spot, turn, now, moves, started, final);
      },
    };
  }

  /** The move that was made, measured. When it's a size nobody had thought
   * of, the street is gone through again with it in. */
  judge(decision: Decision, move: { kind: MoveKind; to: number; allIn: boolean }, ms: number, flags: { helped?: boolean; again?: boolean } = {}): Verdict {
    const until = performance.now() + ms, { spot } = decision;
    let from = decision;
    while (!from.ready && performance.now() < until) if (from.step(120)) break;
    let study = from.study(true), chosen = placeIn(study, move);
    if (chosen < 0 && move.kind === "raise" && study.street) {
      from = this.open(spot, [move.to]);
      while (performance.now() < until + ms * 0.5 && !from.step(120));
      study = from.study(true);
      chosen = placeIn(study, move, true);
    }
    if (chosen < 0) ({ study, chosen } = between(study, move));
    return verdictOn(study, chosen, decision.turn, flags);
  }

  // ------------------------------------------------------------ the streets

  private startRanges(spot: Spot): Map<string, Weights> {
    if (spot.players.length === 2) return this.brain.rangesBefore(spot, 400);
    const walk = walkBook(spot);
    const guess = preflopRanges({ ...spot, reads: {} });
    if (!walk) return guess;
    const ranges = new Map(spot.players.map((p) => [p.id, everyHand()]));
    const read = bookRanges(walk, ranges);
    // Someone it couldn't follow goes by what's usual instead.
    for (const id of read.lost) ranges.set(id, guess.get(id)!);
    return ranges;
  }

  private streetWork(spot: Spot, street: number, work: HandWork, also: readonly number[]): StreetWork | null {
    const gone = new Set(spot.log.filter((m) => m.street < street && m.kind === "fold").map((m) => m.player));
    const ids = spot.players.map((p) => p.id).filter((id) => !gone.has(id));
    const board = spot.board.slice(0, street + 2), moves = spot.log.filter((m) => m.street === street);
    const putBefore = (id: string) => spot.players.find((p) => p.id === id)!.blind + spot.log.reduce((sum, m) => sum + (m.player === id && m.street < street ? m.put : 0), 0);
    const behind = (id: string) => Math.max(0, spot.players.find((p) => p.id === id)!.chips - putBefore(id));
    // All in already: there's no betting left to learn from.
    if (ids.filter((id) => behind(id) > 0).length < 2) return null;
    const past = spot.log.filter((m) => m.street < street).map((m) => `${m.player}${m.kind}${m.to}`).join();
    const had = work.streets.get(street);
    if (had && had.board === board.join(",") && had.past === past && had.fits(moves, also)) return had;

    work.start ??= this.startRanges(spot);
    let ranges = new Map<string, Weights>([...work.start].map(([id, w]) => [id, Float32Array.from(w)]));
    for (let s = street - 1; s >= 1; s--) {
      const before = work.streets.get(s);
      if (before && past.startsWith(before.past)) { ranges = new Map([...before.ranges(spot.log.filter((m) => m.street === s))].map(([id, w]) => [id, Float32Array.from(w)])); break; }
    }
    for (const id of ids) without(ranges.get(id) ?? ranges.set(id, everyHand()).get(id)!, board);
    const pot = spot.players.reduce((sum, p) => sum + putBefore(p.id), 0), hero = comboOf(spot.hole[0], spot.hole[1]);
    const made = ids.length === 2
      ? this.twoHanded(past, spot, street, board, ids as [string, string], ids.map((id) => ranges.get(id)!) as [Weights, Weights], pot, Math.min(...ids.map(behind)), moves, hero, also)
      : this.crowded(past, spot, street, board, ids, ids.map((id) => ({ range: ranges.get(id)!, stack: behind(id) })), pot, moves, hero, also);
    work.streets.set(street, made);
    return made;
  }

  private twoHanded(past: string, spot: Spot, street: number, board: number[], ids: [string, string], ranges: [Weights, Weights], pot: number, stack: number, moves: LoggedMove[], hero: number, also: readonly number[]): StreetWork {
    // The solver's seats: 0 acts last.
    const seats = [ids[1], ids[0]], me = seats.indexOf(spot.me) as Seat, { random } = this;
    const [r0, r1] = thin([ranges[1], ranges[0]], HANDS[street], hero, random);
    const set: HandSet = handSet(board, (c) => c === hero || r0[c] > 0 || r1[c] > 0);
    const lists = [r0, r1].map((r, i) => listed(set, r, i === me ? 0.0015 : 0)) as [Float32Array, Float32Array];
    const tree: Tree = buildTree({
      street, pot, stack, bets: [0, 0], first: 1, bigBlind: Math.min(spot.bigBlind, stack), sizes: SIZES[street],
      path: moves.map((m): Move => ({ kind: m.kind, to: Math.min(m.to, stack), allIn: m.allIn })), here: { ...HERE, also },
    });
    const solver = new Solver({ tree, set, board, ranges: lists, random }), h = set.at[hero];
    const whole: [Weights, Weights] = [ranges[1], ranges[0]];
    let group: Int16Array | null = null;
    /** One player's hands after the first moves of the street. */
    const after = (seat: Seat, nodes: readonly TreeNode[], taken: readonly number[]): Weights => carried(whole[seat], (group ??= groupsOn(board)), nodes.flatMap((node, i) => (node.player !== seat ? [] : [(c: number) => {
      const k = set.at[c];
      return k < 0 ? null : solver.frequencies(node, k)[taken[i]];
    }])));
    const follow = (log: readonly LoggedMove[]) => {
      const nodes: TreeNode[] = [], taken: number[] = [];
      let at = tree.root;
      for (const m of log) {
        const i = at.type === 0 ? takenAt(at, m, stack, 0.05) : -1;
        if (i < 0) return null;
        nodes.push(at);
        taken.push(i);
        at = at.kids[i];
      }
      return { nodes, taken, at };
    };
    const middle = moves.reduce((sum, m) => sum + m.put, pot);
    const start = follow(moves), watched = start?.at.type === 0 && start.at.player === me ? solver.watch(start.at, h) : [];
    const foldsAt = (kid: TreeNode, theirs: Weights) => {
      const fold = kid.type === 0 ? kid.moves.findIndex((m) => m.kind === "fold") : -1;
      if (fold < 0) return null;
      const often = (c: number) => { const k = set.at[c]; return k < 0 ? 0 : solver.frequencies(kid, k)[fold]; };
      return { folds: mean(theirs, often), stays: Float32Array.from(theirs, (w, c) => (w > 0 ? w * (1 - often(c)) : 0)) };
    };
    return {
      street, board: board.join(","), past, ids, basis: street === 3 ? "checked" : "solved",
      get iterations() { return solver.iterations; },
      run(until, most) {
        if (solver.iterations < most) solver.run({ until, iterations: most - solver.iterations });
        return solver.iterations >= most;
      },
      fits(log, sizes) {
        const path = follow(log);
        return !!path && sizes.every((to) => path.at.moves?.some((m) => m.kind === "raise" && Math.abs(m.to - Math.min(to, stack)) < 0.02));
      },
      ranges(log) {
        const path = follow(log);
        return new Map(seats.map((id, seat) => [id, path ? after(seat as Seat, path.nodes, path.taken) : Float32Array.from(whole[seat])]));
      },
      expected(log) {
        const path = follow(log);
        return (path?.nodes ?? []).map((node, i) => {
          const range = weightsAfter(solver, node.player, path!.nodes.slice(0, i), path!.taken.slice(0, i), DOUBT), out: Partial<Record<MoveKind, number>> = {};
          node.moves.forEach((m, k) => { out[m.kind] = (out[m.kind] ?? 0) + mean(range, (c) => { const x = set.at[c]; return x < 0 ? 0 : solver.frequencies(node, x)[k]; }); });
          return out;
        });
      },
      next(log) {
        const path = follow(log);
        if (!path || path.at.type !== 0) return [];
        const { at } = path, range = weightsAfter(solver, at.player, path.nodes, path.taken, DOUBT);
        return at.moves.map((m, k) => ({ ...m, often: mean(range, (c) => { const x = set.at[c]; return x < 0 ? 0 : solver.frequencies(at, x)[k]; }) }));
      },
      answer(log, fair, tilt, final) {
        const path = follow(log);
        if (!path || path.at.type !== 0 || path.at.player !== me) return null;
        const { at } = path, theirs = without(weightsAfter(solver, (1 - me) as Seat, path.nodes, path.taken, DOUBT), spot.hole), list = listed(set, theirs);
        const share = solver.frequencies(at, h);
        // The last two streets can be gone through card by card at the end;
        // on the flop it's the running account, with a last look added.
        const looks = street === 3 ? 1 : street === 2 ? 48 : final ? 60 : 0;
        const tilts = tilt ? [null, { player: (1 - me) as Seat, fold: tilt.fold, raise: tilt.raise }] : [null];
        const looked = looks && (final || street === 3) ? solver.worthOf(at, h, list, looks, tilts) : null;
        let worth: number[], error: number[];
        if (street >= 2 && looked) {
          worth = at.moves.map((_, m) => looked[0].reduce((sum, s) => sum + s.worth[m], 0) / Math.max(1, looked[0].length));
          error = worth.map(() => 0);
        } else {
          const heavy = watched.reduce((most, s) => Math.max(most, s.weight), 0);
          const all: Sample[] = [...watched, ...(looked?.[0] ?? []).map((s) => ({ ...s, weight: heavy || 1 }))];
          const found = settled(all, fair);
          if (!found) return null;
          ({ worth, error } = found);
        }
        const exploitable = street === 3 && final ? Math.max(0, solver.exploitable() ?? 0) : null;
        const gap = unsettled(share, worth);
        const tilted = looked?.[1] ? worth.map((w, m) => w + looked[1].reduce((sum, s, i) => sum + s.worth[m] - looked[0][i].worth[m], 0) / looked[1].length) : null;
        return {
          accuracy: exploitable === null ? null : exploitable / pot, tilted,
          moves: at.moves.map((m, i) => {
            const after = m.kind === "raise" ? foldsAt(at.kids[i], theirs) : null;
            return { kind: m.kind, to: m.to, allIn: m.allIn, share: share[i], ev: worth[i], margin: Math.max(2 * error[i], gap, exploitable ?? 0, (share[i] < SELDOM && m.kind !== "fold" ? SELDOM_APART : APART[street]) * middle), folds: after?.folds ?? null, stays: after ? new Map([[seats[1 - me], after.stays]]) : null };
          }),
        };
      },
    };
  }

  private crowded(past: string, spot: Spot, street: number, board: number[], ids: string[], players: { range: Weights; stack: number }[], pot: number, moves: LoggedMove[], hero: number, also: readonly number[]): StreetWork {
    const me = ids.indexOf(spot.me), { random } = this;
    const raises = moves.filter((m) => m.kind === "raise").length, bet = moves.reduce((most, m) => Math.max(most, m.to), 0), mine = moves.reduce((most, m) => (m.player === spot.me ? Math.max(most, m.to) : most), 0);
    const middle = moves.reduce((sum, m) => sum + m.put, pot), stack = players[me].stack;
    const tries = (raises ? HERE.raise : HERE.bet).map((f) => bet + f * (middle + Math.max(0, bet - mine))).filter((to) => to < stack * 0.75);
    const solver = new CrowdSolver({
      board, players, pot, bigBlind: spot.bigBlind, path: moves.map((m) => ({ kind: m.kind, to: m.to, allIn: m.allIn })), also: [...tries, ...also], hero: { player: me, combo: hero }, random,
    });
    const h = solver.set.at[hero], node = solver.path[solver.taken.length] ?? null;
    let group: Int16Array | null = null;
    const same = (log: readonly LoggedMove[]) => log.length === moves.length && solver.taken.every((i) => i >= 0);
    /** An earlier point on the same path: the first so many of its moves. */
    const upTo = (log: readonly LoggedMove[]) => log.length <= moves.length && log.every((m, i) => m.player === moves[i].player && m.kind === moves[i].kind && Math.abs(m.to - moves[i].to) < 0.5);
    return {
      street, board: board.join(","), past, ids, basis: "crowd",
      get iterations() { return solver.iterations; },
      run(until, most) {
        if (solver.iterations < most) solver.run({ until, iterations: most - solver.iterations });
        return solver.iterations >= most;
      },
      fits: (log, sizes) => same(log) && upTo(log) && (!sizes.length || !!node?.moves && sizes.every((to) => node.moves.some((m) => m.kind === "raise" && Math.abs(m.to - Math.min(to, stack)) < 0.02))),
      ranges(log) {
        group ??= groupsOn(board);
        const steps = solver.taken.map((t, i) => ({ node: solver.path[i], t }));
        const out = new Map(players.map((p, q) => [ids[q], carried(p.range, group!, steps.flatMap(({ node, t }) => (node.player !== q || t < 0 ? [] : [(c: number) => {
          const k = solver.set.at[c];
          return k < 0 ? null : solver.frequencies(node, k)[t];
        }])))]));
        // Moves after the ones it was made for: by how good each hand is.
        const rest = log.slice(moves.length);
        if (rest.length) {
          const read = readStreet(board);
          let middleNow = middle, most = bet;
          for (const m of rest) {
            const w = out.get(m.player);
            if (w) applyMove(w, read, m.kind, m.kind === "raise" ? (m.to - most) / Math.max(1, middleNow) : Math.max(0, most - (m.to - m.put)) / Math.max(1, middleNow), { aggression: 0.5, foldToBet: 0.45, bluffiness: 0.3 });
            middleNow += m.put;
            most = Math.max(most, m.to);
          }
        }
        return out;
      },
      expected: () => [],
      next(log) {
        if (!node?.moves || !same(log)) return [];
        const range = solver.rangesNow(DOUBT)[node.player];
        return node.moves.map((m, k) => ({ ...m, often: mean(range, (c) => { const x = solver.set.at[c]; return x < 0 ? 0 : solver.frequencies(node, x)[k]; }) }));
      },
      answer(_log, fair, tilt, final) {
        if (!node || node.player !== me) return null;
        const who = tilt ? ids.indexOf(tilt.id) : -1;
        const samples = solver.worth(h, final ? 90 : 36, tilt && who >= 0 ? [null, { player: who, fold: tilt.fold, raise: tilt.raise }] : [null]);
        const found = settled(samples[0], fair);
        if (!found) return null;
        const share = solver.frequencies(node, h), gap = unsettled(share, found.worth), now = solver.rangesNow(DOUBT);
        const tilted = samples[1]?.length ? found.worth.map((w, m) => w + samples[1].reduce((sum, s, i) => sum + s.worth[m] - samples[0][i].worth[m], 0) / samples[1].length) : null;
        return {
          accuracy: null, tilted,
          moves: node.moves.map((m, i) => {
            let folds: number | null = null, stays: Map<string, Weights> | null = null;
            if (m.kind === "raise") {
              folds = solver.foldsTo(i);
              const next = node.kids[i], fold = next.player >= 0 ? next.moves.findIndex((x) => x.kind === "fold") : -1;
              if (fold >= 0) stays = new Map([[ids[next.player], Float32Array.from(now[next.player], (w, c) => { const k = solver.set.at[c]; return w > 0 && k >= 0 ? w * (1 - solver.frequencies(next, k)[fold]) : 0; })]]);
            }
            // What a street at a time leaves out is worth a few percent of
            // the pot either way, on top of the rest.
            return { kind: m.kind, to: m.to, allIn: m.allIn, share: share[i], ev: found.worth[i], margin: Math.max(2 * found.error[i], gap, 0.035 * middle), folds, stays };
          }),
        };
      },
    };
  }

  // ------------------------------------------------------------ setting hands up

  /** What someone else would do when it's their turn (`spot.me` is still
   * whoever the coach is for): every move with how often it's made, over all
   * they could be holding. For dealing practice hands (scripts/make-drills.ts). */
  others(spot: Spot, player: string, passes: number): OftenMove[] {
    const street = streetOf(spot), moves = spot.log.filter((m) => m.street === street);
    if (street) {
      const work = this.handOf(spot), at = this.streetWork(spot, street, work, []);
      at?.run(Infinity, passes);
      return at?.next(moves) ?? [];
    }
    const theirs = { ...spot, me: player }, found = spot.players.length === 2 ? this.headsUp(theirs, 0) : this.fromBook(theirs, 0);
    if (!found) return [];
    const range = found.ranges.get(player)!;
    return found.moves.map((m, i) => ({ kind: m.kind, to: m.to, allIn: m.allIn, often: mean(range, (c) => found.chance[i][KIND[c]]) }));
  }

  /** What everyone could be holding by now. */
  holdings(spot: Spot): Map<string, Weights> {
    const street = streetOf(spot);
    let start: Map<string, Weights>;
    if (street) {
      start = this.startRanges(spot);
      const at = this.streetWork(spot, street, this.handOf(spot), []);
      for (const [id, range] of at?.ranges(spot.log.filter((m) => m.street === street)) ?? []) start.set(id, range);
    } else start = (spot.players.length === 2 ? this.headsUp(spot, 0) : this.fromBook(spot, 0))?.ranges ?? preflopRanges({ ...spot, reads: {} });
    return new Map([...start].map(([id, w]) => [id, without(Float32Array.from(w), [...spot.board, ...spot.hole])]));
  }

  private handOf(spot: Spot): HandWork {
    const key = `${spot.table}:${spot.hand}`;
    if (this.hand?.key !== key) this.hand = { key, streets: new Map(), start: null, counted: new Set() };
    return this.hand;
  }

  // ------------------------------------------------------------ the account

  private studyOf(spot: Spot, turn: string, work: StreetWork, moves: readonly LoggedMove[], started: number, final: boolean): CoachStudy {
    const ranges = work.ranges(moves), gone = new Set(spot.log.filter((m) => m.kind === "fold").map((m) => m.player));
    const versus = work.ids.filter((id) => id !== spot.me && !gone.has(id)).map((id) => ({ id, range: without(Float32Array.from(ranges.get(id)!), [...spot.hole, ...spot.board]) }));
    const odds = this.oddsOf(spot, versus.map((v) => v.range), final);
    const lean = final ? this.habitToUse(spot, versus.map((v) => v.id)) : null;
    const answer = work.answer(moves, odds.equity, lean && { id: lean.rival, fold: lean.fold, raise: lean.raise }, final);
    const basis: Basis = !answer ? "rough" : work.basis;
    const found = answer ?? this.guess(spot, odds.equity);
    const facts = this.facts(spot, versus, ranges.get(spot.me) ?? null);
    const list = found.moves.map((m): CoachMove => ({
      kind: m.kind, to: m.to, allIn: m.allIn, share: m.share, ev: m.ev, margin: m.margin, folds: m.folds,
      called: m.stays && final ? this.oddsOf(spot, [...m.stays.values()].map((r) => without(r, spot.hole)), false).equity : null,
    }));
    const best = pick(list);
    return {
      ...facts, turn, basis, odds, moves: list, best, accuracy: found.accuracy, iterations: work.iterations, done: final, ms: performance.now() - started,
      exploit: lean && found.tilted ? { rival: lean.rival, what: lean.what, more: lean.more, seen: lean.seen, expected: lean.expected, times: lean.times, evs: found.tilted, best: found.tilted.indexOf(Math.max(...found.tilted)) } : null,
    };
  }

  private oddsOf(spot: Spot, versus: Weights[], final: boolean): HandOdds {
    return oddsOf(spot.hole, spot.board, versus, final ? 24_000 : 6_000, this.random);
  }

  /** What there is to go on when nothing could be solved: the price. */
  private guess(spot: Spot, equity: number): Answer {
    const { pot, toCall } = spot, margin = 0.08 * (pot + toCall);
    const moves: Answer["moves"] = [];
    const add = (kind: MoveKind, ev: number, share: number) => moves.push({ kind, to: 0, allIn: false, share, ev, margin, folds: null, stays: null });
    if (toCall > 0) {
      const worth = equity * 0.92 * (pot + toCall) - toCall;
      add("fold", 0, worth < 0 ? 1 : 0);
      add("call", worth, worth < 0 ? 0 : 1);
    } else add("check", equity * 0.92 * pot, 1);
    return { moves, tilted: null, accuracy: null };
  }

  /** Everything about the spot itself. */
  private facts(spot: Spot, versus: { id: string; range: Weights }[], mine: Weights | null): Omit<CoachStudy, "turn" | "basis" | "odds" | "moves" | "best" | "accuracy" | "iterations" | "done" | "ms" | "exploit"> {
    const street = streetOf(spot), n = spot.players.length, { board, hole, bigBlind, pot, toCall } = spot;
    const at = spot.players.findIndex((p) => p.id === spot.me);
    const putBy = (id: string) => spot.players.find((p) => p.id === id)!.blind + spot.log.reduce((sum, m) => sum + (m.player === id ? m.put : 0), 0);
    const left = (id: string) => spot.players.find((p) => p.id === id)!.chips - putBy(id);
    const deep = Math.min(left(spot.me), Math.max(0, ...versus.map((v) => left(v.id))));
    const now = spot.log.filter((m) => m.street === street), acted = new Set<string>();
    for (const m of now) { if (m.kind === "raise") acted.clear(); acted.add(m.player); }
    const able = versus.filter((v) => left(v.id) > 0);
    const after = spot.players.slice(at + 1).map((p) => p.id);
    const raises = now.filter((m) => m.kind === "raise").length, potKind = spot.log.filter((m) => m.street === 0 && m.kind === "raise").length;
    const shoved = toCall > 0 && (toCall >= left(spot.me) || versus.some((v) => left(v.id) <= 0 && spot.log.some((m) => m.player === v.id && m.allIn && m.street === street)));
    const situation: Situation = shoved ? "allIn" : street === 0 ? (raises === 0 ? "open" : raises === 1 ? "versusRaise" : "versusReraise") : toCall > 0 ? "versusBet" : "betOrCheck";
    const drawing = drawOf(hole, board), ways = improvements(hole, board);
    return {
      street, board: [...board], hole: [...hole], pot, toCall, bigBlind,
      need: toCall > 0 ? toCall / (pot + toCall) : null,
      draws: ways && { ...ways, ...drawing },
      hand: street ? handClass(hole, board) : startClass(hole),
      place: n === 2 ? (at === 1 ? "btn" : "bb") : placeOf(at === 0 ? 6 : at === 1 ? 7 : at - 2 + 8 - n, n) as Place,
      last: street ? !able.some((v) => after.includes(v.id)) : (n === 2 ? at === 1 : !versus.some((v) => after.includes(v.id) && at > 0) && at !== 0),
      behind: versus.filter((v) => left(v.id) > 0 && !acted.has(v.id)).length,
      players: versus.length + 1, situation, deep: deep / bigBlind, spr: deep / Math.max(1, pot),
      texture: street ? textureOf(board) : null,
      edge: street && versus.length === 1 && mine ? rangeEdge(without(Float32Array.from(mine), board), versus[0].range, board, 40, this.random) : null,
      usual: null, raises, potKind,
      rivals: versus.map(({ id, range }): Rival => ({ id, grid: gridOf(range, [...board, ...hole]), width: widthOf(range), makeup: street ? makeupOf(range, board, hole) : null, habits: this.habitsSeen(id) })),
    };
  }

  // ------------------------------------------------------------ before the flop

  private beforeFlop(spot: Spot, turn: string, started: number): Decision {
    const kind = KIND[comboOf(spot.hole[0], spot.hole[1])], bb = spot.bigBlind;
    const study = (final = false): CoachStudy => {
      const found = spot.players.length === 2 ? this.headsUp(spot, kind) : this.fromBook(spot, kind);
      const gone = new Set(spot.log.filter((m) => m.kind === "fold").map((m) => m.player));
      const rough = found ? null : preflopRanges({ ...spot, reads: {} });
      const ranges = found?.ranges ?? rough!;
      const versus = spot.players.filter((p) => p.id !== spot.me && !gone.has(p.id)).map((p) => ({ id: p.id, range: without(Float32Array.from(ranges.get(p.id)!), spot.hole) }));
      // Those who came in on purpose are who it's up against; with nobody in
      // yet, the blinds and whoever's behind.
      const inOnPurpose = versus.filter((v) => spot.log.some((m) => m.player === v.id && (m.kind === "raise" || m.kind === "call")));
      const odds = this.oddsOf(spot, (inOnPurpose.length ? inOnPurpose : versus.slice(0, 1)).map((v) => v.range), final);
      const fallback = found ? null : this.brain.think({ ...spot, reads: {} }, { ms: 500, explain: true });
      const moves: CoachMove[] = found?.moves ?? fallback!.moves.map((m) => ({ kind: m.kind, to: m.to, allIn: m.allIn, share: m.share, ev: m.ev ?? (m.kind === "fold" ? 0 : NaN), margin: 0.6 * bb + 0.06 * spot.pot, folds: null, called: null }));
      // A move nobody has a price for: about as good as it's often made,
      // next to what the cards are worth on their own.
      const known = Math.max(odds.equity * 0.9 * (spot.pot + spot.toCall) - spot.toCall, ...moves.map((m) => (Number.isNaN(m.ev) ? -Infinity : m.ev)));
      for (const m of moves) if (Number.isNaN(m.ev)) m.ev = known + (m.share > 0.4 ? 0.3 : m.share > 0.1 ? 0 : -1.2) * bb;
      return {
        ...this.facts(spot, versus, null), usual: found?.usual ?? null, turn, basis: found && !found.rough ? "book" : "rough", odds, moves, best: pick(moves), accuracy: null, iterations: 0, exploit: null, done: true, ms: performance.now() - started,
      };
    };
    return { spot, turn, step: () => true, ready: true, study };
  }

  private fromBook(real: Spot, kind: number) {
    if (real.log.some((m) => m.street > 0)) return null;
    // The book stops at a few callers. With more, it's the nearest thing to
    // it: the same with one of them out of it (and a wider margin).
    let spot = real, dropped = 0, walk = walkBook(spot), page = walk && bookPage(walk.book, walk.state);
    while (!page) {
      const next = withoutCaller(spot);
      if (!next) return null;
      spot = next;
      dropped++;
      walk = walkBook(spot);
      page = walk && bookPage(walk.book, walk.state);
    }
    if (!walk) return null;
    const bb = spot.bigBlind, stack = spot.players.find((p) => p.id === spot.me)!.chips;
    const realBet = Math.max(bb, ...spot.log.map((m) => m.to));
    const ranges = new Map(spot.players.map((p) => [p.id, everyHand()]));
    bookRanges(walk, ranges);
    const { moves, chance, worth, odd } = advice(page);
    const error = pageError(chance, worth, gridOf(ranges.get(spot.me)!, [])) + (walk.faithful ? 0.04 : 0.25) + dropped * 0.4;
    if (dropped) {
      const usual = preflopRanges({ ...real, reads: {} });
      for (const p of real.players) if (spot.log.some((m) => m.player === p.id && m.kind === "fold") && !real.log.some((m) => m.player === p.id && m.kind === "fold")) ranges.set(p.id, usual.get(p.id)!);
    }
    return { rough: dropped > 0, ranges, ...this.priced(spot, moves.map((m, i) => ({ ...m, to: m.allIn ? stack : (m.to / walk.state.bet) * realBet, limp: odd[i] && m.kind === "call" })), chance, worth, kind, error), usual: usualOf(moves, chance) };
  }

  private headsUp(spot: Spot, kind: number) {
    const walk = walkStudied(spot, 0);
    if (!walk?.node || walk.steps.length !== spot.log.length) return null;
    const { bp, node, real } = walk, worth = headsWorth(bp, node);
    if (!worth) return null;
    const table = Array.from({ length: KINDS }, (_, k) => chances(bp, node, k)), chance = node.moves.map((_, m) => Float32Array.from(table, (row) => row[m]));
    const seat = seatOf(spot, spot.me), stack = Math.min(...spot.players.map((p) => p.chips)), owes = seat ? node.bet0 : node.bet1;
    const ranges = this.brain.rangesBefore(spot, 300);
    // Worked out for the nearest of ten depths: chips come to scale.
    return {
      rough: false, ranges, usual: usualOf(node.moves, chance),
      ...this.priced(spot, node.moves.map((m) => ({ kind: m.kind, allIn: m.allIn, to: m.kind === "raise" ? (m.allIn ? stack : (m.to / owes) * real[1 - seat]) : 0 })), chance, worth, kind, pageError(chance, worth, gridOf(ranges.get(spot.me)!, [])) + 0.05),
    };
  }

  private priced(spot: Spot, moves: { kind: MoveKind; to: number; allIn: boolean; limp?: boolean }[], chance: readonly Float32Array[], worth: readonly Float32Array[], kind: number, error: number): { moves: CoachMove[]; chance: Float32Array[] } {
    const bb = spot.bigBlind;
    const all = moves.map((m, i): CoachMove => ({
      kind: m.kind === "check" && spot.toCall > 0 ? "call" : m.kind === "call" && spot.toCall === 0 ? "check" : m.kind,
      to: m.kind === "raise" ? Math.min(spot.maxRaise ?? m.to, Math.max(spot.minRaise ?? 0, m.allIn ? m.to : Math.round(m.to))) : 0,
      allIn: m.allIn, share: chance[i][kind], ev: worth[i][kind] * bb, margin: error * bb, folds: null, called: null, ...(m.limp && { limp: true }),
    }));
    const kept = all.flatMap((m, i) => ((m.kind === "raise" && spot.maxRaise === null) || all.findIndex((x) => x.kind === m.kind && x.to === m.to) !== i ? [] : [i]));
    return { moves: kept.map((i) => all[i]), chance: kept.map((i) => chance[i]) };
  }

  // ------------------------------------------------------------ habits

  /** The hand is over: what everyone did, against what was expected of
   * them. Only hands that were dealt (not set up) are told to this. */
  finish(spot: Spot): void {
    const work = this.hand;
    if (!work || work.key !== `${spot.table}:${spot.hand}`) return;
    for (const [street, at] of work.streets) {
      const moves = spot.log.filter((m) => m.street === street), expected = at.expected(moves);
      expected.forEach((of, i) => {
        const move = moves[i], index = spot.log.indexOf(move);
        if (move.player === spot.me || work.counted.has(index)) return;
        work.counted.add(index);
        let tally = this.habits.get(move.player);
        if (!tally) this.habits.set(move.player, (tally = { fold: { seen: 0, expected: 0, times: 0 }, raise: { seen: 0, expected: 0, times: 0 } }));
        for (const what of ["fold", "raise"] as const) {
          if (of[what] === undefined) continue;
          tally[what].times++;
          tally[what].expected += of[what]!;
          if (move.kind === what) tally[what].seen++;
        }
      });
    }
  }

  private habitsSeen(id: string): Rival["habits"] {
    const tally = this.habits.get(id);
    if (!tally) return [];
    return (["fold", "raise"] as const).flatMap((what) => {
      const { seen, expected, times } = tally[what];
      if (times < 6) return [];
      const usual = expected / times, gap = seen / times - usual, spread = Math.sqrt(Math.max(0.02, usual * (1 - usual)) / times);
      return Math.abs(gap) > 1.2 * spread && Math.abs(gap) > 0.08 ? [{ what, seen: seen / times, expected: usual, times }] : [];
    });
  }

  /** The clearest habit of anyone still in, as how much more often than a
   * balanced player they do it (leaning on "as often" until there's a good
   * deal seen). */
  private habitToUse(spot: Spot, ids: string[]) {
    let best: { rival: string; what: "fold" | "raise"; more: boolean; seen: number; expected: number; times: number; fold: number; raise: number } | null = null, size = 0;
    for (const id of ids) for (const h of this.habitsSeen(id)) {
      const gap = Math.abs(h.seen - h.expected) * Math.sqrt(h.times);
      if (gap <= size) continue;
      size = gap;
      const often = (h.seen * h.times + h.expected * 8) / (h.times + 8);
      // As odds, so folding "twice as often" can't come to more than always.
      const by = Math.min(4, Math.max(0.25, (often / (1 - Math.min(0.97, often))) / (h.expected / (1 - Math.min(0.97, h.expected)) || 0.05)));
      best = { rival: id, what: h.what, more: h.seen > h.expected, seen: h.seen, expected: h.expected, times: h.times, fold: h.what === "fold" ? by : 1, raise: h.what === "raise" ? by : 1 };
    }
    return best;
  }
}

// ---------------------------------------------------------------- helpers

/** Which hands are alike on a board: how good, and how much a card to come
 * could change that. */
function groupsOn(board: readonly number[]): Int16Array {
  const all = handSet(board), out = new Int16Array(COMBOS).fill(-1);
  const bucket = board.length === 5 ? riverBuckets(rankHands(all, board), all.n) : boardBuckets(all, board, board.length === 4 ? 44 : 48).bucket;
  for (let h = 0; h < all.n; h++) out[all.combo[h]] = bucket[h];
  return out;
}

/** A whole range after some moves. A solve only works with some of the
 * hands in it; the rest do what those most like them did, so none of them
 * is lost on the way to the next street. */
function carried(range: Weights, group: Int16Array, steps: readonly ((combo: number) => number | null)[]): Weights {
  const out = Float32Array.from(range);
  for (const chance of steps) {
    const own = new Float32Array(COMBOS).fill(-1), sum = new Float64Array(256), all = new Float64Array(256);
    let total = 0, weight = 0;
    for (let c = 0; c < COMBOS; c++) {
      if (out[c] <= 0 || group[c] < 0) continue;
      const p = chance(c);
      if (p === null) continue;
      own[c] = p;
      sum[group[c]] += out[c] * p;
      all[group[c]] += out[c];
      total += out[c] * p;
      weight += out[c];
    }
    const usual = weight > 0 ? total / weight : 1;
    // The nearest group anyone in the solve was in.
    const like = (g: number) => { for (let d = 0; d < 100; d++) for (const x of [g - d * 4, g + d * 4]) if (x >= 0 && x < 256 && all[x] > 0) return sum[x] / all[x]; return usual; };
    for (let c = 0; c < COMBOS; c++) {
      if (out[c] <= 0) continue;
      if (group[c] < 0) { out[c] = 0; continue; }
      // Half its own, half what its likes do: one hand's habits in one solve
      // are partly luck, and by the river that adds up.
      const p = own[c] >= 0 ? (own[c] + like(group[c])) / 2 : like(group[c]);
      out[c] *= (1 - DOUBT) * p + DOUBT * Math.max(usual, 1e-4);
    }
  }
  return out;
}

/** Everyone's hands after the betting before the flop, by the book. */
function bookRanges(walk: BookWalk, ranges: Map<string, Weights>): { lost: Set<string> } {
  const lost = new Set<string>();
  for (const { move, chance } of walk.steps) {
    const range = ranges.get(move.player)!;
    if (!chance) { if (move.kind !== "fold") lost.add(move.player); continue; }
    narrow(range, (c) => chance[KIND[c]], DOUBT);
  }
  return { lost };
}

/** The move to recommend: the one made most often of those that are as good
 * as the best, near enough. */
export function pick(moves: readonly CoachMove[]): number {
  const top = Math.max(...moves.map((m) => m.ev));
  let best = -1;
  moves.forEach((m, i) => { if (!m.limp && top - m.ev <= Math.max(m.margin, 1e-6) * 0.5 && (best < 0 || m.share > moves[best].share + 1e-9)) best = i; });
  const first = moves.findIndex((m) => m.ev === top && !m.limp);
  // Hardly ever made, however good it looks: the one that looks best.
  return best >= 0 && moves[best].share >= 0.08 ? best : first;
}

/** Moves a balanced player mixes are worth the same to them. How far apart
 * a solve still has them says how settled it is. */
function unsettled(share: readonly number[], worth: readonly number[]): number {
  const best = Math.max(...worth);
  let gap = 0, all = 0;
  share.forEach((s, m) => { if (s >= 0.2) { gap += s * (best - worth[m]); all += s; } });
  return all > 0 ? gap / all : 0;
}

/** The same for a page of a strategy worked out ahead of time, over every
 * hand that mixes and that they'd have got here with (`held`: how likely
 * each kind is): in big blinds. */
export function pageError(chance: readonly Float32Array[], worth: readonly Float32Array[], held: readonly number[]): number {
  let sum = 0, all = 0;
  for (let k = 0; k < KINDS; k++) {
    const mixed = chance.flatMap((c, m) => (c[k] >= 0.25 ? [worth[m][k]] : [])), size = KIND_SIZE[k] * held[k];
    if (mixed.length < 2 || held[k] < 0.2) continue;
    sum += size * (Math.max(...mixed) - Math.min(...mixed)) ** 2;
    all += size;
  }
  return all > 0 ? Math.sqrt(sum / all) : 0;
}

/** The same hand with the last to call along (and not all in) out of it. */
function withoutCaller(spot: Spot): Spot | null {
  const raised = new Set(spot.log.filter((m) => m.kind === "raise").map((m) => m.player));
  const at = spot.log.findLastIndex((m) => m.kind === "call" && !m.allIn && m.player !== spot.me && !raised.has(m.player));
  if (at < 0) return null;
  const { player, put, to, street } = spot.log[at];
  return { ...spot, log: spot.log.flatMap((m, i) => (i === at ? [{ player, street, kind: "fold" as const, to: to - put, put: 0, allIn: false }] : i > at && m.player === player ? [] : [m])) };
}

function usualOf(moves: readonly { kind: MoveKind }[], chance: readonly Float32Array[]): { raise: number; call: number } {
  const of = (kind: MoveKind) => moves.reduce((sum, m, i) => sum + (m.kind === kind ? chance[i].reduce((s, c, k) => s + c * KIND_SIZE[k], 0) : 0), 0) / COMBOS;
  return { raise: of("raise"), call: of("call") };
}

/** Which of a study's moves a real one is. */
export function placeIn(study: CoachStudy, move: { kind: MoveKind; to: number; allIn: boolean }, nearest = false): number {
  if (move.kind !== "raise") return study.moves.findIndex((m) => m.kind === move.kind || (move.kind === "call" && m.kind === "check") || (move.kind === "check" && m.kind === "call" && study.toCall === 0));
  const near = study.moves.map((m, i) => ({ i, m, off: m.kind === "raise" ? Math.abs(m.to - move.to) : Infinity })).filter((x) => x.off < Infinity).sort((x, y) => x.off - y.off)[0];
  if (!near) return -1;
  if (move.allIn && near.m.allIn) return near.i;
  // A size within a few percent of the pot is the same bet.
  return nearest || near.off <= Math.max(0.05 * (study.pot + study.toCall), 0.26 * study.bigBlind) ? near.i : -1;
}

/** A size the study hasn't got, put in between the two it's between. */
function between(study: CoachStudy, move: { kind: MoveKind; to: number; allIn: boolean }): { study: CoachStudy; chosen: number } {
  const raises = study.moves.filter((m) => m.kind === "raise").sort((x, y) => x.to - y.to);
  if (move.kind !== "raise" || !raises.length) {
    // Nothing it could raise to: as good as going along.
    const chosen = Math.max(0, study.moves.findIndex((m) => m.kind === "call" || m.kind === "check"));
    return { study, chosen };
  }
  const above = raises.find((m) => m.to >= move.to), below = raises.findLast((m) => m.to <= move.to);
  const lo = below ?? above!, hi = above ?? below!;
  const x = hi === lo ? 0 : Math.log(move.to / lo.to) / Math.log(hi.to / lo.to);
  const made: CoachMove = { kind: "raise", to: move.to, allIn: move.allIn, share: 0, ev: lo.ev + (hi.ev - lo.ev) * x, margin: Math.max(lo.margin, hi.margin) + 0.15 * Math.abs(hi.ev - lo.ev) * Math.min(x, 1 - x), folds: null, called: null };
  const moves = [...study.moves, made].sort((a, b) => (a.kind === "raise" ? a.to : -1) - (b.kind === "raise" ? b.to : -1)), best = study.moves[study.best];
  return { study: { ...study, moves, best: moves.indexOf(best), exploit: null }, chosen: moves.indexOf(made) };
}

export function verdictOn(study: CoachStudy, chosen: number, turn: string, flags: { helped?: boolean; again?: boolean } = {}): Verdict {
  const did = study.moves[chosen], best = study.moves[study.best];
  const top = Math.max(...study.moves.map((m) => m.ev)), loss = chosen === study.best ? 0 : Math.max(0, top - did.ev);
  const kindShare = study.moves.reduce((sum, m) => sum + (m.kind === did.kind ? m.share : 0), 0);
  const margin = Math.max(did.margin, best.margin);
  let grade = gradeOf({ loss, margin, share: did.share, kindShare, best: chosen === study.best, limp: !!did.limp, pot: study.pot, bigBlind: study.bigBlind });
  // Right against this player, wrong against a balanced one: the balanced
  // grade says what it is, but it isn't a mistake.
  const { exploit } = study;
  const exploits = !!exploit && (grade === "acceptable" || grade === "mistake" || grade === "major")
    && exploit.evs[chosen] >= exploit.evs[study.best] + 0.005 * study.pot && exploit.evs[chosen] >= exploit.evs[exploit.best] - 0.015 * study.pot;
  if (exploits) grade = "good";
  const leak = grade === "excellent" || grade === "good" ? null : leakOf(study, chosen);
  return { turn, grade, chosen, loss, margin, leak, exploit: exploits, helped: !!flags.helped, again: !!flags.again, study };
}
