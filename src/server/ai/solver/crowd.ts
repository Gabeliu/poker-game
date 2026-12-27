import { CARD_A, CARD_B, COMBOS, boardBuckets, handSet, rankHands, type HandSet, type Ranked } from "./cards";
import type { Sample } from "./cfr";
import { PLACES, laterRows } from "./later";
import type { Weights } from "./ranges";
import type { MoveKind } from "./tree";

/**
 * One street of betting with three to six still in, worked out by the same
 * method as the two-handed solver (cfr.ts): everyone's whole range against
 * everyone else's, over and over, each time doing a little more of what
 * would have done better.
 *
 * It is rougher than the two-handed one, and says so wherever it's used:
 *  - with more than two there's no single right answer to close in on, only
 *    a sensible one;
 *  - it's one street at a time: the ones after it aren't played out here.
 *    What they're usually worth, to a strong hand and a weak one, first to
 *    act and last, was measured with the two-handed solver (later.ts);
 *  - two other players' cards are taken as having nothing to do with each
 *    other. What our own cards rule out is counted exactly.
 */

export interface CrowdMove {
  kind: MoveKind;
  /** For a bet or raise: the street's total it goes to. */
  to: number;
  allIn: boolean;
}

export interface CrowdNode {
  /** Whose turn it is, by place in the order they act. -1: the street's over. */
  player: number;
  /** Chips in on this street. */
  put: number[];
  left: number[];
  bet: number;
  lastRaise: number;
  raises: number;
  moves: CrowdMove[];
  kids: CrowdNode[];
  index: number;
  /** When it's over with more to come: what that adds, for first and last
   * (later.ts), and what it came to for each player's whole range. */
  later?: { rows: [Float32Array, Float32Array]; sum: Float64Array } | null;
}

export interface CrowdTilt {
  player: number;
  fold: number;
  raise: number;
}

export interface CrowdSpec {
  board: readonly number[];
  /** Everyone still in, in the order they act. `stack`: chips left at the
   * start of the street. */
  players: { range: Weights; stack: number }[];
  pot: number;
  bigBlind: number;
  /** The street so far: always in the tree, as it was. */
  path: readonly CrowdMove[];
  /** More sizes to try at the decision the path leads to (street totals). */
  also?: readonly number[];
  /** A hand that's in the solve whatever the ranges say, and whose it is. */
  hero: { player: number; combo: number };
  random: () => number;
}

/** Hands a solve works with, by how many are in. */
const HANDS = [0, 0, 420, 260, 170, 110, 90];
const EPS = 1e-6;

export class CrowdSolver {
  readonly set: HandSet;
  readonly root: CrowdNode;
  readonly decisions: CrowdNode[] = [];
  /** The nodes the path goes through; the last is where it leads. */
  readonly path: CrowdNode[] = [];
  readonly taken: number[] = [];
  iterations = 0;

  private readonly n: number;
  private readonly count: number;
  private readonly ranges: Float32Array[];
  private readonly start: number[] = [];
  private readonly regret: Float32Array;
  private readonly total: Float32Array;
  private readonly street: number;
  private boards: { ranked: Ranked; live: Uint8Array; dead: number[] }[] = [];
  private at = 0;
  private now!: { ranked: Ranked; live: Uint8Array };
  private learning = true;
  private weight = 1;
  /** Someone who folds more (or less) than they should, for a look at what
   * that's worth: their chances of folding are multiplied by it. */
  private tilt: CrowdTilt | null = null;

  constructor(private readonly spec: CrowdSpec) {
    const { board, players, hero } = spec;
    this.street = board.length - 2;
    this.count = players.length;
    const kept = this.thin(players.map((p) => p.range), HANDS[Math.min(6, players.length)], hero.combo);
    this.set = handSet(board, (c) => kept.some((r) => r[c] > 0) || c === hero.combo);
    this.n = this.set.n;
    this.ranges = kept.map((r, i) => {
      const out = new Float32Array(this.n);
      let sum = 0;
      for (let h = 0; h < this.n; h++) sum += out[h] = r[this.set.combo[h]];
      // The solve has to have our own hand in it to say anything about it.
      if (i === hero.player) { const h = this.set.at[hero.combo], least = (sum / this.n) * 0.05; if (out[h] < least) { sum += least - out[h]; out[h] = least; } }
      for (let h = 0; h < this.n; h++) out[h] = sum > 0 ? out[h] / sum : 1 / this.n;
      return out;
    });
    this.root = this.grow(0, players.map(() => 0), players.map((_, i) => i), 0, 0, 0, (1 << players.length) - 1, spec.path);
    let size = 0;
    for (const d of this.decisions) { this.start.push(size); size += d.moves.length * this.n; }
    this.regret = new Float32Array(size);
    this.total = new Float32Array(size);
  }

  /** Ranges down to so many hands between them, the unlikely ones by lot
   * (and those that stay counting for more): the lots are drawn in order of
   * how good the hands are, so what's left is spread the same way. */
  private thin(ranges: Weights[], target: number, keep: number): Weights[] {
    const { board, random } = this.spec;
    const most = ranges.map((r) => r.reduce((a, b) => Math.max(a, b), 0) || 1);
    const weight = Float32Array.from({ length: COMBOS }, (_, c) => (board.includes(CARD_A[c]) || board.includes(CARD_B[c]) ? 0 : Math.max(...ranges.map((r, i) => r[c] / most[i]))));
    for (let c = 0; c < COMBOS; c++) if (weight[c] < 0.004) weight[c] = 0;
    const kept = (k: number) => weight.reduce((sum, w) => sum + Math.min(1, w * k), 0);
    let lo = 0.02, hi = 1e4;
    if (kept(hi) > target) for (let i = 0; i < 24; i++) {
      const mid = Math.sqrt(lo * hi);
      if (kept(mid) > target) hi = mid;
      else lo = mid;
    }
    // In order of strength on one way the board could end.
    const all = handSet(board), rest: number[] = [];
    while (rest.length < 5 - board.length) { const c = Math.floor(random() * 52); if (!board.includes(c) && !rest.includes(c)) rest.push(c); }
    const { percentile } = rankHands(all, [...board, ...rest]);
    const order = Array.from({ length: all.n }, (_, h) => h).filter((h) => weight[all.combo[h]] > 0).sort((x, y) => percentile[x] - percentile[y]);
    const out = ranges.map(() => new Float32Array(COMBOS));
    let owed = random();
    for (const h of order) {
      const c = all.combo[h], chance = Math.min(1, weight[c] * hi);
      owed += chance;
      const stays = owed >= 1;
      if (stays) owed -= 1;
      if (c === keep) ranges.forEach((r, i) => { out[i][c] = r[c]; });
      else if (stays) ranges.forEach((r, i) => { out[i][c] = r[c] / chance; });
    }
    return out;
  }

  // ---------------------------------------------------------------- the tree

  private grow(from: number, put: number[], left: number[], bet: number, lastRaise: number, raises: number, toAct: number, path: readonly CrowdMove[] | null): CrowdNode {
    const { players, bigBlind, pot, also } = this.spec, n = players.length;
    const over: CrowdNode = { player: -1, put, left, bet, lastRaise, raises, moves: [], kids: [], index: -1 };
    const can = (q: number) => left.includes(q) && put[q] < players[q].stack - EPS;
    let waiting = toAct;
    for (let q = 0; q < n; q++) if (!can(q)) waiting &= ~(1 << q);
    // One left with chips and nothing to answer: there's nobody to bet at.
    const able = left.filter(can);
    if (left.length === 1 || !waiting || (able.length === 1 && put[able[0]] >= bet - EPS)) return over;
    let p = from % n;
    while (!(waiting & (1 << p))) p = (p + 1) % n;
    const node: CrowdNode = { ...over, player: p, index: this.decisions.length, moves: [], kids: [] };
    this.decisions.push(node);
    const here = path !== null;
    if (here) this.path.push(node);
    const real = path?.[0] ?? null, last = here && !real;

    const owed = Math.max(0, bet - put[p]), ceiling = players[p].stack, all = put.reduce((a, b) => a + b, pot);
    const moves: CrowdMove[] = owed > EPS ? [{ kind: "fold", to: 0, allIn: false }, { kind: "call", to: Math.min(bet, ceiling), allIn: bet >= ceiling - EPS }] : [{ kind: "check", to: 0, allIn: false }];
    const someone = left.some((q) => q !== p && players[q].stack > bet + EPS);
    if (ceiling > bet + EPS && someone) {
      const crowd = left.length > 3, tos: number[] = [];
      const most = this.street === 3 ? 2 : crowd ? 1 : 2;
      if (raises === 0) for (const f of crowd && !here ? [0.6] : this.street === 3 ? [0.4, 0.85] : [0.35, 0.8]) tos.push(bet + f * all);
      else if (raises < most || (here && raises < most + 1)) tos.push(bet + 0.85 * (all + owed));
      // With five or more in, answering a bet with a shove is left to
      // whoever's asking: it would triple the work.
      if (ceiling - bet <= 1.4 * (all + owed) && raises <= most && (here || !raises || left.length < 5)) tos.push(ceiling);
      const least = bet + Math.max(lastRaise, bigBlind);
      const fixed = [...(last ? also ?? [] : []), ...(real?.kind === "raise" ? [real.to] : [])].map((to) => Math.min(to, ceiling));
      let kept = [...new Set(tos.map((to) => Math.max(to, least)).map((to) => (to >= ceiling * 0.75 ? ceiling : Math.round(to * 100) / 100)))].sort((x, y) => x - y);
      // A size that's really been bet stands in for the one nearest to it.
      for (const to of fixed) kept = [...kept.filter((x) => Math.abs(x - to) > to * 0.2 || (x >= ceiling - EPS && to < ceiling - EPS)), to].sort((x, y) => x - y);
      for (const to of new Set(kept)) moves.push({ kind: "raise", to, allIn: to >= ceiling - EPS });
    }
    const taken = real ? moves.findIndex((m) => (m.kind === real.kind || (real.kind === "call" && m.kind === "check")) && (m.kind !== "raise" || Math.abs(m.to - Math.min(real.to, ceiling)) < 0.02)) : -1;
    if (real) this.taken.push(taken);
    node.moves = moves;
    node.kids = moves.map((m, i) => {
      const onward = i === taken ? path!.slice(1) : null, rest = waiting & ~(1 << p);
      if (m.kind === "fold") return this.grow(p + 1, put, left.filter((q) => q !== p), bet, lastRaise, raises, rest, onward);
      if (m.kind === "check") return this.grow(p + 1, put, left, bet, lastRaise, raises, rest, onward);
      const paid = put.map((x, q) => (q === p ? m.to : x));
      if (m.kind === "call") return this.grow(p + 1, paid, left, bet, lastRaise, raises, rest, onward);
      return this.grow(p + 1, paid, left, m.to, Math.max(lastRaise, m.to - bet), raises + 1, left.filter((q) => q !== p).reduce((bits, q) => bits | (1 << q), 0), onward);
    });
    return node;
  }

  // ---------------------------------------------------------------- the cards

  private deal(): void {
    const { board, random } = this.spec;
    if (!this.boards.length || (this.street < 3 && this.at >= this.boards.length && this.boards.length < (this.street === 2 ? 48 : 400))) {
      if (this.street === 2 && !this.boards.length) {
        // Every river there is, in no particular order.
        const left = Array.from({ length: 52 }, (_, c) => c).filter((c) => !board.includes(c));
        for (let i = left.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [left[i], left[j]] = [left[j], left[i]]; }
        this.rivers = left;
      }
      const dead: number[] = [];
      if (this.street === 2) dead.push(this.rivers[this.boards.length]);
      else while (dead.length < 5 - board.length) { const c = Math.floor(random() * 52); if (!board.includes(c) && !dead.includes(c)) dead.push(c); }
      const live = new Uint8Array(this.n).fill(1);
      for (const c of dead) for (const h of this.set.holding[c]) live[h] = 0;
      this.boards.push({ ranked: rankHands(this.set, [...board, ...dead]), live, dead });
    }
    this.now = this.boards[this.at++ % this.boards.length];
  }
  private rivers: number[] = [];

  // ---------------------------------------------------------------- learning

  private readonly buffers: Float32Array[][] = [];
  private buffer(depth: number, k: number): Float32Array {
    const level = (this.buffers[depth] ??= []);
    return (level[k] ??= new Float32Array(this.n));
  }
  private readonly sigmas: Float32Array[] = [];

  private strategy(node: CrowdNode, depth: number): Float32Array {
    const { n } = this, moves = node.moves.length, at = this.start[node.index], from = this.learning ? this.regret : this.total;
    let sigma = this.sigmas[depth];
    if (!sigma || sigma.length < moves * n) sigma = this.sigmas[depth] = new Float32Array(n * Math.max(7, moves));
    for (let h = 0; h < n; h++) {
      let sum = 0;
      for (let m = 0; m < moves; m++) { const v = from[at + m * n + h]; if (v > 0) sum += v; }
      for (let m = 0; m < moves; m++) { const v = from[at + m * n + h]; sigma[m * n + h] = sum > 0 ? (v > 0 ? v / sum : 0) : 1 / moves; }
    }
    const { tilt } = this;
    if (tilt && tilt.player === node.player) for (let h = 0; h < n; h++) lean(node.moves, sigma, n, h, tilt);
    return sigma;
  }

  /** How much of `reach` each of our hands could be up against. Exact. */
  private readonly cardSum = new Float64Array(52);
  private massOf(reach: Float32Array, out: Float32Array): number {
    const { n, cardSum } = this, { a, b } = this.set;
    cardSum.fill(0);
    let all = 0;
    for (let h = 0; h < n; h++) { const r = reach[h]; if (r === 0) continue; all += r; cardSum[a[h]] += r; cardSum[b[h]] += r; }
    for (let h = 0; h < n; h++) out[h] = Math.max(0, all - cardSum[a[h]] - cardSum[b[h]] + reach[h]);
    return all;
  }

  step(): void {
    this.iterations++;
    this.learning = true;
    this.weight = (this.iterations / 100) ** 2;
    this.deal();
    const out = this.buffer(0, 0);
    for (let p = 0; p < this.count; p++) this.walkFor(p, out);
  }

  private walkFor(p: number, out: Float32Array): void {
    const reach = this.ranges.slice(), mass = reach.map((r, q) => { const m = this.buffer(0, 1 + q); this.massOf(r, m); return m; });
    this.walk(this.root, p, reach, mass, this.buffer(0, 8).fill(1), out, 1);
  }

  run(limit: { until?: number; iterations?: number }): number {
    for (let i = 0; i < (limit.iterations ?? Infinity); i++) {
      this.step();
      if (limit.until !== undefined && performance.now() >= limit.until) break;
    }
    return this.iterations;
  }

  /** What each of `p`'s hands is worth from here, times how likely everyone
   * else is to be here. `gone`: the same for those who've folded since the
   * street began. */
  private walk(node: CrowdNode, p: number, reach: Float32Array[], mass: Float32Array[], gone: Float32Array, out: Float32Array, depth: number): void {
    if (node.player < 0) return this.end(node, p, reach, mass, gone, out);
    const { n } = this, moves = node.moves.length, at = this.start[node.index], sigma = this.strategy(node, depth);
    out.fill(0);
    if (node.player !== p) {
      const q = node.player, was = reach[q], had = mass[q];
      const next = this.buffer(depth, 0), nextMass = this.buffer(depth, 1), value = this.buffer(depth, 2), nextGone = this.buffer(depth, 3);
      for (let m = 0; m < moves; m++) {
        for (let h = 0; h < n; h++) next[h] = was[h] * sigma[m * n + h];
        if (this.massOf(next, nextMass) < 1e-9) continue;
        if (node.moves[m].kind === "fold") {
          for (let h = 0; h < n; h++) nextGone[h] = gone[h] * nextMass[h];
          this.walk(node.kids[m], p, reach, mass, nextGone, value, depth + 1);
        } else {
          reach[q] = next;
          mass[q] = nextMass;
          this.walk(node.kids[m], p, reach, mass, gone, value, depth + 1);
          reach[q] = was;
          mass[q] = had;
        }
        for (let h = 0; h < n; h++) out[h] += value[h];
      }
      return;
    }
    const mine = reach[p];
    for (let m = 0; m < moves; m++) {
      const value = this.buffer(depth, 4 + m);
      if (node.moves[m].kind === "fold") for (let h = 0; h < n; h++) { let x = gone[h]; for (const q of node.left) if (q !== p) x *= mass[q][h]; value[h] = -node.put[p] * x; }
      else {
        const next = this.buffer(depth, 14 + m);
        for (let h = 0; h < n; h++) next[h] = mine[h] * sigma[m * n + h];
        reach[p] = next;
        this.walk(node.kids[m], p, reach, mass, gone, value, depth + 1);
        reach[p] = mine;
      }
      for (let h = 0; h < n; h++) out[h] += value[h] * sigma[m * n + h];
    }
    if (!this.learning) return;
    const { regret, total, weight } = this, { live } = this.now;
    const a = Math.pow(this.iterations, 1.5), good = a / (a + 1);
    for (let m = 0; m < moves; m++) {
      const value = this.buffer(depth, 4 + m), o = at + m * n;
      for (let h = 0; h < n; h++) {
        // A hand this board leaves no room for has learnt nothing from it.
        if (live[h]) { const r = regret[o + h]; regret[o + h] = r * (r > 0 ? good : 0.5) + value[h] - out[h]; }
        total[o + h] += weight * mine[h] * sigma[m * n + h];
      }
    }
  }

  private readonly below = new Float32Array(COMBOS);
  /** For each hand, how likely it is to be the best against one range on
   * this board (a tie counting half). */
  private beats(range: Float32Array, out: Float32Array): void {
    const { cardSum, below } = this, { a, b } = this.set, { order, groupEnd } = this.now.ranked, m = order.length;
    cardSum.fill(0);
    let sum = 0;
    for (let i = 0; i < m; ) {
      const end = groupEnd[i];
      for (let j = i; j < end; j++) { const h = order[j]; below[h] = sum - cardSum[a[h]] - cardSum[b[h]]; }
      for (let j = i; j < end; j++) { const h = order[j], r = range[h]; sum += r; cardSum[a[h]] += r; cardSum[b[h]] += r; }
      for (let j = i; j < end; j++) { const h = order[j]; below[h] = (below[h] + sum - cardSum[a[h]] - cardSum[b[h]] + range[h]) / 2; }
      i = end;
    }
    for (let i = 0; i < m; i++) { const h = order[i], met = sum - cardSum[a[h]] - cardSum[b[h]] + range[h]; out[h] = met > 1e-12 ? Math.max(0, Math.min(1, below[h] / met)) : 0.5; }
  }

  private end(node: CrowdNode, p: number, reach: Float32Array[], mass: Float32Array[], gone: Float32Array, out: Float32Array): void {
    const { n, spec } = this, { live } = this.now, put = node.put[p];
    const others = node.left.filter((q) => q !== p);
    const middle = node.put.reduce((a, b) => a + b, spec.pot);
    if (!others.length) {
      for (let h = 0; h < n; h++) out[h] = (middle - put) * gone[h];
      return;
    }
    // What's in the middle, in layers: each belongs to whoever put in for it.
    const chance = others.map((q, i) => { const c = this.buffer(63, i); this.beats(reach[q], c); return c; });
    const levels = [...new Set(node.left.map((q) => node.put[q]))].sort((x, y) => x - y);
    out.fill(0);
    let under = 0;
    for (const [k, level] of levels.entries()) {
      const layer = node.put.reduce((sum, x) => sum + Math.max(0, Math.min(x, level) - under), k === 0 ? spec.pot : 0) + (k === levels.length - 1 ? node.put.reduce((sum, x) => sum + Math.max(0, x - level), 0) : 0);
      if (put >= level - EPS) {
        const rivals = others.flatMap((q, i) => (node.put[q] >= level - EPS ? [i] : []));
        for (let h = 0; h < n; h++) {
          if (!live[h]) continue;
          let share = layer;
          for (const i of rivals) share *= chance[i][h];
          out[h] += share;
        }
      }
      under = level;
    }
    this.addLater(node, p, reach, middle, out);
    for (let h = 0; h < n; h++) {
      let there = gone[h];
      for (const q of others) there *= mass[q][h];
      out[h] = there * (out[h] - put);
    }
  }

  /** The set's hands from weakest to best on average over the cards to
   * come, how good each is, and how much a card could change it. */
  private order: { by: Uint16Array; strength: Float32Array; swing: Uint8Array } | null = null;

  /** What the streets to come add: it goes by how much of everyone else's
   * hands ours is ahead of. */
  private addLater(node: CrowdNode, p: number, reach: Float32Array[], middle: number, out: Float32Array): void {
    if (this.street > 2) return;
    const { players } = this.spec, { n } = this, able = node.left.filter((q) => players[q].stack - node.put[q] > EPS);
    if (node.later === undefined) {
      const spr = able.length > 1 ? Math.min(...able.map((q) => players[q].stack - node.put[q])) / middle : 0;
      node.later = spr > 0 ? { rows: [laterRows(this.street, false, spr), laterRows(this.street, true, spr)], sum: new Float64Array(this.count) } : null;
    }
    if (!node.later || !able.includes(p)) return;
    if (!this.order) {
      const { bucket, strength } = boardBuckets(this.set, this.spec.board, this.street === 1 ? 40 : 44);
      this.order = { by: Uint16Array.from({ length: n }, (_, h) => h).sort((x, y) => strength[x] - strength[y]), strength, swing: Uint8Array.from(bucket, (b) => b % 4) };
    }
    const { by, swing } = this.order, ahead = this.buffer(62, 0).fill(1);
    for (const q of able) {
      if (q === p) continue;
      const r = reach[q];
      let all = 0, below = 0;
      for (let h = 0; h < n; h++) all += r[h];
      if (all <= 0) continue;
      for (let i = 0; i < n; i++) { const h = by[i]; ahead[h] *= (below + r[h] / 2) / all; below += r[h]; }
    }
    // Last, first or in between: a bit of each.
    const place = able.indexOf(p) / (able.length - 1), [first, last] = node.later.rows, { sum } = node.later;
    let mine = 0, had = 0;
    const extra = this.buffer(62, 1);
    for (let h = 0; h < n; h++) {
      const x = Math.min(PLACES - 1.001, Math.max(0, ahead[h] * PLACES - 0.5)), k = Math.floor(x), f = x - k, o = swing[h] * PLACES + k;
      extra[h] = (1 - place) * (first[o] * (1 - f) + first[o + 1] * f) + place * (last[o] * (1 - f) + last[o + 1] * f);
      mine += reach[p][h] * extra[h];
      had += reach[p][h];
    }
    // Between them they can only win what's there: whatever everyone's adds
    // up to over nothing is taken off again.
    if (had > 1e-9) sum[p] = mine / had;
    let over = 0;
    for (const q of able) over += sum[q];
    over /= able.length;
    for (let h = 0; h < n; h++) out[h] += (extra[h] - over) * middle;
  }

  // ---------------------------------------------------------------- answers

  frequencies(node: CrowdNode, h: number): number[] {
    const { n } = this, at = this.start[node.index];
    let raw = node.moves.map((_, m) => this.total[at + m * n + h]);
    let sum = raw.reduce((x, y) => x + y, 0);
    if (sum <= 0) {
      raw = node.moves.map((_, m) => Math.max(0, this.regret[at + m * n + h]));
      sum = raw.reduce((x, y) => x + y, 0);
    }
    return raw.map((v) => (sum > 0 ? v / sum : 1 / raw.length));
  }

  /** Everyone's range at the end of the path, going by what they did. */
  rangesNow(doubt = 0): Weights[] {
    const at = this.ranges.map((r) => r.slice());
    this.path.slice(0, this.taken.length).forEach((node, i) => {
      if (this.taken[i] < 0) return;
      const r = at[node.player], chance = Float32Array.from({ length: this.n }, (_, h) => (r[h] > 0 ? this.frequencies(node, h)[this.taken[i]] : 0));
      let sum = 0, all = 0;
      for (let h = 0; h < this.n; h++) { sum += r[h] * chance[h]; all += r[h]; }
      for (let h = 0; h < this.n; h++) r[h] *= (1 - doubt) * chance[h] + doubt * (all > 0 ? sum / all : 0);
    });
    return at.map((r) => { const out = new Float32Array(COMBOS); for (let h = 0; h < this.n; h++) out[this.set.combo[h]] = r[h]; return out; });
  }

  /** What each move is worth to one hand at the end of the path, in chips
   * against folding now, on each of `looks` boards (one, on the river): as
   * the solve plays on, or with someone leaning on a habit. */
  worth(h: number, looks: number, tilts: readonly (CrowdTilt | null)[] = [null]): Sample[][] {
    const node = this.path[this.taken.length], p = node.player;
    this.learning = false;
    const found: Sample[][] = tilts.map(() => []), value = this.buffer(0, 0), scratch = new Float32Array(this.n);
    // Where everyone is by now, folds along the way included.
    const reach = this.ranges.slice(), gone = new Float32Array(this.n).fill(1);
    for (let i = 0; i < this.taken.length; i++) {
      const at = this.path[i], m = this.taken[i];
      if (at.player === p) continue;
      const sigma = this.strategy(at, 0);
      reach[at.player] = Float32Array.from(reach[at.player], (r, k) => r * sigma[m * this.n + k] + r * 1e-4);
      if (at.moves[m].kind === "fold") { this.massOf(reach[at.player], scratch); for (let k = 0; k < this.n; k++) gone[k] *= scratch[k]; }
    }
    const mass = reach.map((r) => { const m = new Float32Array(this.n); this.massOf(r, m); return m; });
    const others = node.left.filter((q) => q !== p);
    let there = gone[h];
    for (const q of others) there *= mass[q][h];
    const lucky = () => { let share = 1; for (const q of others) { this.beats(reach[q], scratch); share *= scratch[h]; } return share; };
    const times = this.street === 3 ? 1 : looks;
    for (let i = 0, tries = 0; i < times && tries < looks * 4 && there > 0; tries++) {
      this.deal();
      if (!this.now.live[h]) continue;
      i++;
      const luck = lucky();
      tilts.forEach((tilt, t) => {
        this.tilt = tilt;
        found[t].push({ weight: 1, luck, worth: Float64Array.from(node.kids, (kid, m) => {
          if (node.moves[m].kind === "fold") return 0;
          this.walk(kid, p, reach, mass, gone, value, 1);
          return value[h] / there + node.put[p];
        }) });
      });
      this.tilt = null;
    }
    this.learning = true;
    return found;
  }

  /** How often everyone behind lets it go when this move is made here. */
  foldsTo(move: number): number {
    const node = this.path[this.taken.length], ranges = this.rangesNow();
    let kid = node.kids[move], all = 1;
    while (kid.player >= 0 && kid.player !== node.player) {
      const fold = kid.moves.findIndex((m) => m.kind === "fold");
      if (fold < 0) return 0;
      let sum = 0, had = 0;
      for (let h = 0; h < this.n; h++) { const r = ranges[kid.player][this.set.combo[h]]; if (r > 0) { sum += r * this.frequencies(kid, h)[fold]; had += r; } }
      all *= had > 0 ? sum / had : 0;
      kid = kid.kids[fold];
    }
    return all;
  }

  /** On the river: the most any one player could add by playing perfectly
   * against the rest, in chips a hand, on average over everyone. */
  exploitable(): number | null {
    if (this.street !== 3) return null;
    this.deal();
    const out = this.buffer(0, 0);
    let gap = 0;
    for (let p = 0; p < this.count; p++) {
      const sum = (best: boolean) => {
        this.learning = false;
        this.best = best ? p : -1;
        const reach = this.ranges.slice(), mass = reach.map((r) => { const m = new Float32Array(this.n); this.massOf(r, m); return m; });
        this.walkBest(this.root, p, reach, mass, new Float32Array(this.n).fill(1), out, 1);
        let v = 0, w = 0;
        for (let h = 0; h < this.n; h++) { let there = 1; mass.forEach((m, q) => { if (q !== p) there *= m[h]; }); v += out[h] * this.ranges[p][h]; w += there * this.ranges[p][h]; }
        return w > 0 ? v / w : 0;
      };
      gap += sum(true) - sum(false);
    }
    this.learning = true;
    return gap / this.count;
  }
  private best = -1;
  /** `walk`, with our own moves the best there are when `best` is us. */
  private walkBest(node: CrowdNode, p: number, reach: Float32Array[], mass: Float32Array[], gone: Float32Array, out: Float32Array, depth: number): void {
    if (this.best !== p || node.player < 0) return this.walk(node, p, reach, mass, gone, out, depth);
    const { n } = this, value = new Float32Array(n);
    if (node.player === p) {
      node.kids.forEach((kid, m) => {
        if (node.moves[m].kind === "fold") for (let h = 0; h < n; h++) { let x = gone[h]; for (const q of node.left) if (q !== p) x *= mass[q][h]; value[h] = -node.put[p] * x; }
        else this.walkBest(kid, p, reach, mass, gone, value, depth + 1);
        for (let h = 0; h < n; h++) out[h] = m === 0 ? value[h] : Math.max(out[h], value[h]);
      });
      return;
    }
    const q = node.player, sigma = this.strategy(node, depth).slice();
    const sums = new Float32Array(n);
    node.kids.forEach((kid, m) => {
      const next = Float32Array.from(reach[q], (r, h) => r * sigma[m * n + h]), nextMass = new Float32Array(n);
      if (this.massOf(next, nextMass) < 1e-9) return;
      if (node.moves[m].kind === "fold") this.walkBest(kid, p, reach, mass, gone.map((g, h) => g * nextMass[h]), value, depth + 1);
      else this.walkBest(kid, p, reach.map((r, i) => (i === q ? next : r)), mass.map((x, i) => (i === q ? nextMass : x)), gone, value, depth + 1);
      for (let h = 0; h < n; h++) sums[h] += value[h];
    });
    out.set(sums);
  }
}

/** A strategy leaning on a habit: folding (or raising) so many times as
 * often as it would, and the rest shared out as before. */
function lean(moves: readonly { kind: MoveKind }[], sigma: Float32Array, rows: number, h: number, tilt: { fold: number; raise: number }): void {
  let sum = 0;
  for (let m = 0; m < moves.length; m++) {
    const { kind } = moves[m];
    sum += sigma[m * rows + h] *= kind === "fold" ? tilt.fold : kind === "raise" ? tilt.raise : 1;
  }
  if (sum > 0) for (let m = 0; m < moves.length; m++) sigma[m * rows + h] /= sum;
}
