import { COMBOS, DRAW_BUCKETS, KIND, KINDS, RIVER_BUCKETS, boardBuckets, drawBuckets, drawCards, rankHands, riverBuckets, type HandSet, type Ranked } from "./cards";
import { DEAL, DECISION, FOLDED, SHOWDOWN, type MoveKind, type Seat, type Tree, type TreeNode } from "./tree";

/**
 * Works out how both players should play a bet tree, by counterfactual
 * regret minimisation: play it against itself, over and over, each time
 * doing a little more of what would have done better. The average of all
 * that is what's used. Against one opponent it closes in on a Nash
 * equilibrium of the tree it's given.
 *
 * The methods are published ones, written here from the papers:
 *  - Discounted CFR (Brown & Sandholm 2019), with α 1.5, β 0, γ 2;
 *  - whole ranges at once, with each showdown scored in one pass over the
 *    hands in order (Johanson et al. 2011);
 *  - cards to come dealt at random each time round (public chance
 *    sampling, Johanson et al. 2012);
 *  - the street being played kept hand by hand, later ones in groups of
 *    hands that play alike (as Pluribus does, Brown & Sandholm 2019).
 *
 * Exact only on the river, and then only for the bet sizes in the tree:
 * `exploitable` measures it. Earlier streets are an approximation.
 */

/** Chips (as a share of the pot) a player seems to be happy to give up to
 * do something, for a player who does it more often than is good for them:
 * leaning the solve this way makes the answer lean on that habit, a little. */
export type Lean = Partial<Record<MoveKind, number>>;

export interface SolveSpec {
  tree: Tree;
  set: HandSet;
  /** The board at the root (0, 3, 4 or 5 cards). */
  board: readonly number[];
  /** How likely each hand in the set is, for each player (any scale). */
  ranges: readonly [Float32Array, Float32Array];
  random: () => number;
  leans?: readonly [Lean | null, Lean | null];
}

/** Fair odds for the cards two hands take out of the deck: a sampled board
 * can't hold them, so what's left counts for this much more. */
const DEAL_WEIGHT = [1, 22100 / 17296, 49 / 45, 48 / 44];
/** Ways a board could finish, looked at to sort hands into groups. */
const FLOP_LOOKS = 48;
const TURN_LOOKS = 8;

interface TurnCard {
  card: number;
  bucket: Uint8Array;
  rivers: { card: number; ranked: Ranked; bucket: Uint8Array }[];
  next: number;
}

type Mode = "learn" | "average" | "best";

/** One time round, as one hand at one decision saw it. */
export interface Sample {
  /** How much it counts: later times round, more. */
  weight: number;
  /** What each move came to, in chips against folding there. */
  worth: Float64Array;
  /** The share of the pot the hand would have had on this time's cards, had
   * they simply been turned over. Its average is known (it's the hand's
   * equity), so it tells how lucky the cards were: see `settled`. */
  luck: number;
}

/** Someone who folds or raises so many times as often as the solve has it. */
export interface Tilt {
  player: Seat;
  fold: number;
  raise: number;
}

export class Solver {
  readonly tree: Tree;
  readonly set: HandSet;
  readonly rootStreet: number;
  private readonly board: readonly number[];
  private readonly ranges: readonly [Float32Array, Float32Array];
  private readonly random: () => number;
  private readonly leans: readonly [Lean | null, Lean | null];
  /** Rows (hands or groups of them) and where each decision's table starts. */
  private readonly rows: Uint16Array;
  private readonly start: Uint32Array;
  private readonly regret: Float32Array;
  readonly total: Float32Array;
  iterations = 0;

  private readonly n: number;
  private readonly scratch: Float32Array[][] = [];
  private readonly sigmas: Float32Array[] = [];
  private readonly rowSum: Float32Array;
  private readonly cardSum = new Float64Array(52);
  private readonly cardAll = new Float64Array(52);
  /** For the cards dealt this time round. */
  private groups: (Uint8Array | null)[] = [null, null, null, null];
  private dealt: number[] = [-1, -1, -1, -1];
  private ranked: Ranked | null = null;
  private turns: TurnCard[] = [];
  private turnAt = 0;
  private mode: Mode = "learn";
  private good = 1;
  private bad = 0.5;
  private weight = 1;
  private weights = 0;
  private watched: { node: TreeNode; h: number; samples: Sample[] } | null = null;
  private tilt: Tilt | null = null;

  constructor(spec: SolveSpec) {
    this.tree = spec.tree;
    this.set = spec.set;
    this.board = spec.board;
    this.ranges = spec.ranges;
    this.random = spec.random;
    this.leans = spec.leans ?? [null, null];
    this.rootStreet = spec.tree.spec.street;
    this.n = spec.set.n;
    const { decisions } = spec.tree;
    this.rows = new Uint16Array(decisions.length);
    this.start = new Uint32Array(decisions.length + 1);
    decisions.forEach((d, i) => {
      this.rows[i] = this.rowsOn(d.street);
      this.start[i + 1] = this.start[i] + this.rows[i] * d.moves.length;
    });
    const size = this.start[decisions.length];
    this.regret = new Float32Array(size);
    this.total = new Float32Array(size);
    this.rowSum = new Float32Array(Math.max(this.n, KINDS, RIVER_BUCKETS));
    if (this.rootStreet === 0) this.groups[0] = Uint8Array.from(this.set.combo, (c) => KIND[c]);
    if (this.rootStreet === 3) this.ranked = rankHands(this.set, this.board);
  }

  private rowsOn(street: number): number {
    if (street === 0) return KINDS;
    if (street === this.rootStreet) return this.n;
    return street === 3 ? RIVER_BUCKETS : DRAW_BUCKETS;
  }

  // ---------------------------------------------------------------- cards

  /** Deals the streets to come, for one time round. */
  private deal(): void {
    const { random, rootStreet, set } = this;
    if (rootStreet === 3) return;
    if (this.tree.spec.checkdown) {
      this.ranked = rankHands(set, drawCards(this.board, 5 - this.board.length, random));
      return;
    }
    if (rootStreet === 0) {
      const flop = drawCards([], 3, random);
      this.groups[1] = boardBuckets(set, flop, FLOP_LOOKS).bucket;
      this.dealTurn(this.lookAtTurn(flop, drawCards(flop, 1, random)[0], 8));
      this.dealtFlop = flop;
      return;
    }
    if (rootStreet === 2) {
      // Every river, in turn: over a lap, that's the exact answer.
      if (!this.turns.length) this.turns = [this.lookAtTurn(this.board.slice(0, 3), this.board[3], 99)];
      this.dealTurn(this.turns[0]);
      return;
    }
    if (!this.turns.length) {
      const left = Array.from({ length: 52 }, (_, c) => c).filter((c) => !this.board.includes(c));
      shuffle(left, random);
      this.turns = left.map((card) => ({ card, bucket: new Uint8Array(0), rivers: [], next: 0 }));
    }
    const at = this.turnAt++ % this.turns.length;
    if (!this.turns[at].rivers.length) this.turns[at] = this.lookAtTurn(this.board, this.turns[at].card, TURN_LOOKS);
    this.dealTurn(this.turns[at]);
  }
  private dealtFlop: number[] = [];

  private lookAtTurn(flop: readonly number[], card: number, looks: number): TurnCard {
    const four = [...flop, card];
    const left = Array.from({ length: 52 }, (_, c) => c).filter((c) => !four.includes(c));
    shuffle(left, this.random);
    const rivers = left.slice(0, looks).map((c) => {
      const ranked = rankHands(this.set, [...four, c]);
      return { card: c, ranked, bucket: riverBuckets(ranked, this.n) };
    });
    return { card, rivers, next: 0, bucket: drawBuckets(this.set, rivers.map((r) => ({ ranked: r.ranked, dead: [r.card] }))).bucket };
  }

  private dealTurn(turn: TurnCard): void {
    const river = turn.rivers[turn.next++ % turn.rivers.length];
    if (this.rootStreet < 2) this.groups[2] = turn.bucket;
    this.groups[3] = river.bucket;
    this.dealt[2] = turn.card;
    this.dealt[3] = river.card;
    this.ranked = river.ranked;
  }

  // ---------------------------------------------------------------- learning

  /** Plays it through once more for each player. */
  step(): void {
    const t = ++this.iterations;
    this.mode = "learn";
    const a = Math.pow(t, 1.5);
    this.good = a / (a + 1);
    this.bad = 0.5;
    this.weight = (t / 100) * (t / 100);
    this.weights += this.weight;
    this.deal();
    const out = this.buffer(0, 0);
    this.walk(this.tree.root, 0, this.ranges[1], out, 1);
    this.walk(this.tree.root, 1, this.ranges[0], out, 1);
  }

  /** Keeps at it until `until` (ms, on performance.now's clock) or so many
   * times round, whichever is first. */
  run(limit: { until?: number; iterations?: number }): number {
    const most = limit.iterations ?? Infinity;
    for (let i = 0; i < most; i++) {
      this.step();
      if (limit.until !== undefined && performance.now() >= limit.until) break;
    }
    return this.iterations;
  }

  private buffer(depth: number, k: number): Float32Array {
    const level = (this.scratch[depth] ??= []);
    return (level[k] ??= new Float32Array(this.n));
  }

  /** What each row does at a decision: a table of moves × rows. */
  private strategy(node: TreeNode, depth: number, from: Float32Array): Float32Array {
    const rows = this.rows[node.index], moves = node.moves.length, at = this.start[node.index];
    let sigma = this.sigmas[depth];
    if (!sigma || sigma.length < rows * moves) sigma = this.sigmas[depth] = new Float32Array(rows * Math.max(moves, 6));
    const sum = this.rowSum;
    sum.fill(0, 0, rows);
    for (let m = 0; m < moves; m++) {
      const o = m * rows;
      for (let r = 0; r < rows; r++) {
        const v = from[at + o + r];
        if (v > 0) {
          sigma[o + r] = v;
          sum[r] += v;
        } else sigma[o + r] = 0;
      }
    }
    const even = 1 / moves;
    for (let m = 0; m < moves; m++) {
      const o = m * rows;
      for (let r = 0; r < rows; r++) sigma[o + r] = sum[r] > 0 ? sigma[o + r] / sum[r] : even;
    }
    const { tilt } = this;
    if (tilt && tilt.player === node.player && this.mode === "average") {
      for (let r = 0; r < rows; r++) {
        let all = 0;
        for (let m = 0; m < moves; m++) {
          const { kind } = node.moves[m];
          all += sigma[m * rows + r] *= kind === "fold" ? tilt.fold : kind === "raise" ? tilt.raise : 1;
        }
        if (all > 0) for (let m = 0; m < moves; m++) sigma[m * rows + r] /= all;
      }
    }
    return sigma;
  }

  /** What each of player `p`'s hands is worth from here, given how likely
   * the other player is to be here with each of theirs. */
  private walk(node: TreeNode, p: Seat, reach: Float32Array, out: Float32Array, depth: number): void {
    const { n } = this;
    if (node.type === FOLDED) return this.folded(node, p, reach, out);
    if (node.type === SHOWDOWN) return this.showdown(node, p, reach, out);
    if (node.type === DEAL) {
      const there = this.buffer(depth, 0);
      there.set(reach);
      const cards = node.street === 1 ? this.dealtFlop : [this.dealt[node.street]];
      for (const c of cards) for (const h of this.set.holding[c]) there[h] = 0;
      this.walk(node.kids[0], p, there, out, depth + 1);
      for (const c of cards) for (const h of this.set.holding[c]) out[h] = 0;
      const k = DEAL_WEIGHT[node.street];
      for (let h = 0; h < n; h++) out[h] *= k;
      return;
    }

    const rows = this.rows[node.index], at = this.start[node.index], moves = node.moves.length;
    const learning = this.mode === "learn";
    const sigma = this.strategy(node, depth, learning ? this.regret : this.total);
    const group = this.groups[node.street];
    out.fill(0);

    if (node.player !== p) {
      const next = this.buffer(depth, 0), value = this.buffer(depth, 1);
      const w = this.weight, { total } = this;
      for (let m = 0; m < moves; m++) {
        const o = m * rows, store = at + o;
        let any = 0;
        if (group) for (let h = 0; h < n; h++) any += next[h] = reach[h] * sigma[o + group[h]];
        else for (let h = 0; h < n; h++) any += next[h] = reach[h] * sigma[o + h];
        if (any <= 1e-12) continue;
        if (learning) {
          if (group) for (let h = 0; h < n; h++) total[store + group[h]] += w * next[h];
          else for (let h = 0; h < n; h++) total[store + h] += w * next[h];
        }
        this.walk(node.kids[m], p, next, value, depth + 1);
        for (let h = 0; h < n; h++) out[h] += value[h];
      }
      return;
    }

    const lean = this.leans[p];
    let mass = 0;
    if (lean && learning) for (let h = 0; h < n; h++) mass += reach[h];
    for (let m = 0; m < moves; m++) {
      const value = this.buffer(depth, 1 + m), o = m * rows;
      this.walk(node.kids[m], p, reach, value, depth + 1);
      const extra = lean?.[node.moves[m].kind];
      if (extra && learning) {
        const bonus = extra * mass * (this.tree.spec.pot + node.in0 + node.in1);
        for (let h = 0; h < n; h++) value[h] += bonus;
      }
      if (this.mode === "best") {
        for (let h = 0; h < n; h++) if (m === 0 || value[h] > out[h]) out[h] = value[h];
      } else if (group) for (let h = 0; h < n; h++) out[h] += value[h] * sigma[o + group[h]];
      else for (let h = 0; h < n; h++) out[h] += value[h] * sigma[o + h];
    }
    if (!learning) return;
    if (this.watched?.node === node) this.note(node, reach, depth);
    const { regret, good, bad } = this;
    for (let m = 0; m < moves; m++) {
      const value = this.buffer(depth, 1 + m), o = at + m * rows;
      for (let r = o; r < o + rows; r++) regret[r] *= regret[r] > 0 ? good : bad;
      if (group) for (let h = 0; h < n; h++) regret[o + group[h]] += value[h] - out[h];
      else for (let h = 0; h < n; h++) regret[o + h] += value[h] - out[h];
    }
  }

  // ---------------------------------------------------------------- watching

  /** Keeps an account of what each move is worth to one hand at a decision
   * on the root's street, every time round from here on: the solve works
   * it out anyway, and its average is the answer. */
  watch(node: TreeNode, h: number): Sample[] {
    if (this.watched?.node !== node || this.watched.h !== h) this.watched = { node, h, samples: [] };
    return this.watched.samples;
  }

  private note(node: TreeNode, reach: Float32Array, depth: number): void {
    const { h, samples } = this.watched!, p = node.player;
    const { met, luck } = this.luckOf(h, reach);
    if (met <= 0) return;
    const already = p ? node.in1 : node.in0;
    samples.push({ weight: this.weight, luck, worth: Float64Array.from(node.moves, (_, m) => this.buffer(depth, 1 + m)[h] / met + already) });
  }

  /** How much of the other's range a hand meets, and its share of the pot
   * against that on the cards dealt this time. */
  private luckOf(h: number, reach: Float32Array): { met: number; luck: number } {
    const { n } = this, { a, b } = this.set, x = a[h], y = b[h], { percentile } = this.ranked!;
    let met = 0, won = 0, k = 1;
    const dealt: number[] = [];
    for (let s = this.rootStreet + 1; s <= 3; s++) { k *= DEAL_WEIGHT[s]; dealt.push(this.dealt[s]); }
    const dead = dealt.includes(x) || dealt.includes(y);
    for (let i = 0; i < n; i++) {
      const r = reach[i];
      if (r === 0 || a[i] === x || b[i] === x || a[i] === y || b[i] === y) continue;
      met += r;
      if (dead || dealt.includes(a[i]) || dealt.includes(b[i])) continue;
      if (percentile[h] > percentile[i]) won += r;
      else if (percentile[h] === percentile[i]) won += r / 2;
    }
    return { met, luck: met > 0 ? (won * k) / met : 0 };
  }

  /** Someone let it go. The other's hands count unless they'd share a card. */
  private folded(node: TreeNode, p: Seat, reach: Float32Array, out: Float32Array): void {
    const { n, cardSum } = this;
    const { a, b } = this.set;
    const mine = p ? node.in1 : node.in0, theirs = p ? node.in0 : node.in1;
    const pay = node.player === p ? -mine : this.tree.spec.pot + theirs;
    cardSum.fill(0);
    let all = 0;
    for (let h = 0; h < n; h++) {
      const r = reach[h];
      if (r === 0) continue;
      all += r;
      cardSum[a[h]] += r;
      cardSum[b[h]] += r;
    }
    for (let h = 0; h < n; h++) out[h] = pay * (all - cardSum[a[h]] - cardSum[b[h]] + reach[h]);
  }

  /** Cards over. One pass up the ranking: what each hand beats is everyone
   * before its group, less those who'd share a card with it; what it ties
   * with, its group; and what beats it, the rest. */
  private showdown(node: TreeNode, p: Seat, reach: Float32Array, out: Float32Array): void {
    const { cardSum, cardAll, n } = this;
    const { a, b } = this.set;
    const { order, groupEnd, orderA, orderB } = this.ranked!;
    const mine = p ? node.in1 : node.in0, theirs = p ? node.in0 : node.in1;
    // Cards still to come when the money went in.
    let k = 1;
    for (let s = Math.max(node.street, this.rootStreet) + 1; s <= 3; s++) k *= DEAL_WEIGHT[s];
    const pot = this.tree.spec.pot + mine + theirs;
    const win = k * (pot - mine), lose = k * -mine, tie = k * (pot / 2 - mine);
    const m = order.length;
    if (m < n) out.fill(0);
    cardSum.fill(0);
    cardAll.fill(0);
    let all = 0;
    for (let j = 0; j < m; j++) {
      const r = reach[order[j]];
      all += r;
      cardAll[orderA[j]] += r;
      cardAll[orderB[j]] += r;
    }
    let below = 0;
    const forWin = win - tie, forTie = tie - lose;
    for (let i = 0; i < m; ) {
      const end = groupEnd[i];
      if (end === i + 1) {
        // On its own: nothing to tie with but itself.
        const h = order[i], x = a[h], y = b[h], r = reach[h];
        const beats = below - cardSum[x] - cardSum[y];
        out[h] = (win - lose) * beats + lose * (all - cardAll[x] - cardAll[y] + r);
        below += r;
        cardSum[x] += r;
        cardSum[y] += r;
        i = end;
        continue;
      }
      for (let j = i; j < end; j++) out[order[j]] = forWin * (below - cardSum[orderA[j]] - cardSum[orderB[j]]);
      for (let j = i; j < end; j++) {
        const r = reach[order[j]];
        below += r;
        cardSum[orderA[j]] += r;
        cardSum[orderB[j]] += r;
      }
      for (let j = i; j < end; j++) {
        const h = order[j], x = orderA[j], y = orderB[j], r = reach[h];
        out[h] += forTie * (below - cardSum[x] - cardSum[y] + r) + lose * (all - cardAll[x] - cardAll[y] + r);
      }
      i = end;
    }
  }

  // ---------------------------------------------------------------- answers

  /** How much of the other range each hand could be up against (what's left
   * once it takes its own two cards out). */
  meets(range: Float32Array): Float32Array {
    const { n, cardSum } = this;
    const { a, b } = this.set;
    cardSum.fill(0);
    let all = 0;
    for (let h = 0; h < n; h++) {
      all += range[h];
      cardSum[a[h]] += range[h];
      cardSum[b[h]] += range[h];
    }
    const out = new Float32Array(n);
    for (let h = 0; h < n; h++) out[h] = Math.max(0, all - cardSum[a[h]] - cardSum[b[h]] + range[h]);
    return out;
  }

  /** How often the hand at `h` makes each move at a decision on the root's
   * street, on average over the whole solve. For a hand the solve would
   * hardly ever have got here with, there's no average to speak of: then
   * it's what it had learnt to do by the end. */
  frequencies(node: TreeNode, h: number): number[] {
    const rows = this.rows[node.index], at = this.start[node.index];
    const group = this.groups[node.street];
    const row = group ? group[h] : h;
    let raw = node.moves.map((_, m) => Math.max(0, this.total[at + m * rows + row]));
    let sum = raw.reduce((x, y) => x + y, 0);
    if (!group && sum <= this.weights * this.ranges[node.player][h] * 0.004) {
      raw = node.moves.map((_, m) => Math.max(0, this.regret[at + m * rows + row]));
      sum = raw.reduce((x, y) => x + y, 0);
    }
    return raw.map((v) => (sum > 0 ? v / sum : 1 / raw.length));
  }

  /** The range a player started the solve with, by hand (all 1,326). */
  startingWeights(player: Seat): Float32Array {
    return weightsFrom(this.set, this.ranges[player]);
  }

  /** What each move is worth to every hand at `node`, in chips against
   * folding now, playing on as the solve would. Averaged over `looks` ways
   * the rest of the board could come. */
  valuesAt(node: TreeNode, theirRange: Float32Array, looks: number): { values: Float32Array[]; mass: Float32Array } {
    const p = node.player;
    const sums = node.moves.map(() => new Float32Array(this.n));
    const mass = this.meets(theirRange);
    this.mode = "average";
    const times = this.rootStreet === 3 ? 1 : looks;
    const out = new Float32Array(this.n);
    for (let i = 0; i < times; i++) {
      this.deal();
      node.kids.forEach((kid, m) => {
        this.walk(kid, p, theirRange, out, 1);
        for (let h = 0; h < this.n; h++) sums[m][h] += out[h];
      });
    }
    const already = p ? node.in1 : node.in0;
    for (const sum of sums) for (let h = 0; h < this.n; h++) sum[h] = mass[h] > 0 ? sum[h] / times / mass[h] + already : 0;
    this.mode = "learn";
    return { values: sums, mass };
  }

  /** The same for one hand, board by board, playing on as the solve would,
   * against someone who plays as it would or leans one way. */
  worthOf(node: TreeNode, h: number, theirRange: Float32Array, looks: number, tilts: readonly (Tilt | null)[] = [null]): Sample[][] {
    const p = node.player, out = new Float32Array(this.n), found: Sample[][] = tilts.map(() => []);
    const already = p ? node.in1 : node.in0, times = this.rootStreet === 3 ? 1 : looks;
    this.mode = "average";
    for (let i = 0; i < times; i++) {
      this.deal();
      const { met, luck } = this.luckOf(h, theirRange);
      if (met <= 0) break;
      tilts.forEach((tilt, t) => {
        this.tilt = tilt;
        found[t].push({ weight: 1, luck, worth: Float64Array.from(node.kids, (kid) => { this.walk(kid, p, theirRange, out, 1); return out[h] / met + already; }) });
      });
    }
    this.tilt = null;
    this.mode = "learn";
    return found;
  }

  /** On the river: how much a perfect opponent could win from this
   * strategy, in chips a hand on average over both seats. 0 is a Nash
   * equilibrium of this tree. Null on earlier streets, where it can't be
   * worked out exactly. */
  exploitable(): number | null {
    if (this.rootStreet !== 3) return null;
    const out = new Float32Array(this.n);
    const sum = (p: Seat, mode: Mode) => {
      this.mode = mode;
      this.walk(this.tree.root, p, this.ranges[1 - p], out, 1);
      let v = 0;
      for (let h = 0; h < this.n; h++) v += out[h] * this.ranges[p][h];
      return v;
    };
    let pairs = 0;
    const mass = this.meets(this.ranges[1]);
    for (let h = 0; h < this.n; h++) pairs += mass[h] * this.ranges[0][h];
    const gap = sum(0, "best") - sum(0, "average") + sum(1, "best") - sum(1, "average");
    this.mode = "learn";
    return pairs > 0 ? gap / pairs / 2 : 0;
  }

  /** The average strategy in one byte a cell, for keeping. */
  packed(): Uint8Array {
    const out = new Uint8Array(this.total.length);
    this.tree.decisions.forEach((node, i) => {
      const rows = this.rows[i], at = this.start[i], moves = node.moves.length;
      for (let r = 0; r < rows; r++) {
        let sum = 0;
        for (let m = 0; m < moves; m++) sum += this.total[at + m * rows + r];
        for (let m = 0; m < moves; m++) out[at + m * rows + r] = Math.round(255 * (sum > 0 ? this.total[at + m * rows + r] / sum : 1 / moves));
      }
    });
    return out;
  }
}

/**
 * What each move is worth, from so many times round, and how far off that
 * might be. How lucky the cards were in each explains most of the ups and
 * downs; how lucky they should be on average (`fair`, the hand's equity) is
 * known, so that part can be taken out. `error` is for the difference from
 * the best move, two times in three.
 */
export function settled(samples: readonly Sample[], fair: number): { worth: number[]; error: number[] } | null {
  // The first few times round, nobody knew how to play yet.
  const used = samples.length > 40 ? samples.slice(Math.floor(samples.length * 0.15)) : samples;
  if (!used.length) return null;
  const moves = used[0].worth.length, all = used.reduce((s, x) => s + x.weight, 0);
  const luck = used.reduce((s, x) => s + x.weight * x.luck, 0) / all;
  const spread = used.reduce((s, x) => s + x.weight * (x.luck - luck) ** 2, 0) / all;
  const fit = (of: (x: Sample) => number) => {
    const mean = used.reduce((s, x) => s + x.weight * of(x), 0) / all;
    const slope = spread > 1e-9 && used.length > 8 ? used.reduce((s, x) => s + x.weight * (x.luck - luck) * (of(x) - mean), 0) / all / spread : 0;
    const left = used.reduce((s, x) => s + (x.weight * (of(x) - mean - slope * (x.luck - luck))) ** 2, 0);
    return { value: mean + slope * (fair - luck), error: used.length > 1 ? Math.sqrt(left) / all : 0 };
  };
  const worth = Array.from({ length: moves }, (_, m) => fit((x) => x.worth[m]).value);
  const best = worth.indexOf(Math.max(...worth));
  return { worth, error: worth.map((_, m) => (m === best ? 0 : fit((x) => x.worth[m] - x.worth[best]).error)) };
}

function shuffle(items: number[], random: () => number): void {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
}

/** Every hand as likely as any other. */
export const anyHand = (set: HandSet): Float32Array => new Float32Array(set.n).fill(1);

/** Weights by hand (all 1,326) as a list for a hand set, adding up to 1. */
export function rangeFor(set: HandSet, weights: ArrayLike<number>): Float32Array {
  const out = new Float32Array(set.n);
  let sum = 0;
  for (let h = 0; h < set.n; h++) sum += out[h] = weights[set.combo[h]];
  if (sum > 0) for (let h = 0; h < set.n; h++) out[h] /= sum;
  else out.fill(1 / set.n);
  return out;
}

/** And back. */
export function weightsFrom(set: HandSet, range: Float32Array): Float32Array {
  const out = new Float32Array(COMBOS);
  for (let h = 0; h < set.n; h++) out[set.combo[h]] = range[h];
  return out;
}

export { DECISION };
