/**
 * Works out the preflop book (src/server/ai/solver/book.bin): how to play
 * before the flop with three to eight at the table, by our own solver.
 *
 *   npx tsx scripts/train-preflop.ts [workers] [rounds] [depths, e.g. 40,100]
 *
 * Two solves feed each other, a few rounds of them at every stack depth:
 *
 *  1. The betting before the flop (bookTree.ts), everyone's whole range at
 *     once, by discounted CFR. When two are left and there's more to play
 *     for, what each hand gets out of the pot is its equity plus what step 2
 *     says position and playability add or cost. All in, it's equity alone.
 *     With three or more in, it's the chance of winning on boards dealt out,
 *     adjusted the same way.
 *  2. For the usual ways to see a flop two-handed (somebody opens and the big
 *     blind calls, and so on), the hand is played from there to the river
 *     with the ranges step 1 came up with, in the blueprint's groups.
 *
 * So it's an approximation, and a consistent one: nothing in it was looked
 * up, and the parts that are exact are the pot, the price and the equities.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { brotliCompressSync, constants } from "node:zlib";
import { isMainThread, parentPort, workerData } from "node:worker_threads";
import { blueprintSpec } from "../src/server/ai/solver/blueprint";
import { bookNodes, packBook } from "../src/server/ai/solver/bookPack";
import { BOOK_FILE } from "../src/server/ai/solver/files";
import { BOOK_DEPTHS, SEATS, after, buildBookTree, isOffbeat, type BookNode, type BookTree } from "../src/server/ai/solver/bookTree";
import { CARD_A, CARD_B, COMBOS, KIND, KINDS, KIND_SIZE, boardBuckets, drawBuckets, drawCards, handSet, randomFrom, rankHands, riverBuckets, type Ranked } from "../src/server/ai/solver/cards";
import { Solver } from "../src/server/ai/solver/cfr";
import { DEAL, buildTree, type TreeNode } from "../src/server/ai/solver/tree";
import { tsWorker } from "../src/server/ai/solver/tsWorker";

const CACHE = path.join(process.cwd(), "node_modules/.cache/noirante");
const EQUITY = path.join(CACHE, "equity.bin");
/** Boards everyone's dealt with three or more in. */
const BOARDS = 3000;
const K = KINDS;
/** How often anyone does something the book wouldn't (see isOffbeat). */
const WHIM = 0.05;

type Job = { job: "equity"; boards: number; seed: number } | { job: "book"; depth: number; rounds: number; iterations: number };

async function main() {
  const workers = Number(process.argv[2] ?? 4), rounds = Number(process.argv[3] ?? 3);
  const depths = process.argv[4] ? process.argv[4].split(",").map(Number) : [...BOOK_DEPTHS];
  const iterations = Number(process.argv[5] ?? 160);
  mkdirSync(CACHE, { recursive: true });
  if (!existsSync(EQUITY)) {
    const parts = await Promise.all(Array.from({ length: workers }, (_, i) => run<{ win: Float64Array; count: Float64Array; orders: Uint8Array }>({ job: "equity", boards: Math.ceil(72_000 / workers), seed: 77 + i })));
    const equity = new Float32Array(K * K);
    for (let i = 0; i < K * K; i++) {
      const win = parts.reduce((s, p) => s + p.win[i], 0), count = parts.reduce((s, p) => s + p.count[i], 0);
      equity[i] = win / count;
    }
    writeFileSync(EQUITY, Buffer.concat([Buffer.from(equity.buffer), Buffer.from(parts[0].orders.buffer)]));
    console.log("equities done");
  }
  const queue = [...depths].reverse(), done = new Map<number, Uint8Array>();
  await Promise.all(Array.from({ length: Math.min(workers, queue.length) }, async () => {
    for (let depth = queue.shift(); depth !== undefined; depth = queue.shift()) done.set(depth, await run<Uint8Array>({ job: "book", depth, rounds, iterations }));
  }));
  for (const [depth, part] of done) writeFileSync(path.join(CACHE, `book-${depth}.bin`), part);
  if (!BOOK_DEPTHS.every((d) => existsSync(path.join(CACHE, `book-${d}.bin`)))) return console.log("(some depths are still to do: no book written)");
  const parts = BOOK_DEPTHS.map((d) => readFileSync(path.join(CACHE, `book-${d}.bin`)));
  // How long each part is comes first, then the parts.
  const lengths = Buffer.alloc(parts.length * 4);
  parts.forEach((part, i) => lengths.writeUInt32LE(part.length, i * 4));
  const all = Buffer.concat([lengths, ...parts]);
  const file = brotliCompressSync(all, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 24 } });
  writeFileSync(BOOK_FILE, file);
  console.log(`${BOOK_FILE}: ${all.length} bytes, ${file.length} packed`);
}

function run<T>(job: Job): Promise<T> {
  return new Promise((resolve, reject) => {
    const worker = tsWorker(__filename, { job });
    worker.on("message", (m: T | string) => (typeof m === "string" ? console.log(m) : resolve(m)));
    worker.on("error", reject);
  });
}

// ---------------------------------------------------------------- equities

/** How often each of the 169 kinds beats each other, all in, over random
 * boards; and the kinds in order on some of them. */
function equityPart(boards: number, seed: number) {
  const random = randomFrom(seed), set = handSet([]);
  const win = new Float64Array(K * K), count = new Float64Array(K * K);
  const orders = new Uint8Array(BOARDS * K);
  const place = new Int32Array(COMBOS);
  for (let b = 0; b < boards; b++) {
    const board = drawCards([], 5, random), ranked = rankHands(set, board);
    const m = ranked.order.length;
    place.fill(-1);
    for (let i = 0; i < m; i++) place[ranked.order[i]] = ranked.groupEnd[i];
    for (let x = 0; x < COMBOS; x++) {
      const px = place[x];
      if (px < 0) continue;
      const a = CARD_A[x], c = CARD_B[x], row = KIND[x] * K;
      for (let y = 0; y < x; y++) {
        const py = place[y];
        if (py < 0 || CARD_A[y] === a || CARD_B[y] === a || CARD_A[y] === c || CARD_B[y] === c) continue;
        const w = px > py ? 1 : px === py ? 0.5 : 0, ky = KIND[y];
        win[row + ky] += w;
        win[ky * K + KIND[x]] += 1 - w;
        count[row + ky]++;
        count[ky * K + KIND[x]]++;
      }
    }
    if (b < BOARDS) {
      const sum = new Float64Array(K), n = new Float64Array(K);
      for (let x = 0; x < COMBOS; x++) if (place[x] >= 0) { sum[KIND[x]] += ranked.percentile[x]; n[KIND[x]]++; }
      const kinds = Array.from({ length: K }, (_, k) => k).sort((p, q) => sum[p] / n[p] - sum[q] / n[q]);
      orders.set(kinds, b * K);
    }
  }
  return { win, count, orders };
}

/** The two ranks of each kind, and how many of its hands hold one given
 * card of the first, and of the second. */
const RANK_1 = new Uint8Array(K), RANK_2 = new Uint8Array(K), HOLDS_1 = new Float32Array(K), HOLDS_2 = new Float32Array(K);
for (let k = 0; k < K; k++) {
  const row = Math.floor(k / 13), col = k % 13;
  RANK_1[k] = row;
  RANK_2[k] = col;
  if (row === col) HOLDS_1[k] = 3;
  else HOLDS_1[k] = HOLDS_2[k] = col > row ? 1 : 3;
}
const BYRANK = new Float64Array(13);
/** How likely someone playing these kinds this often is to be there, given
 * the cards each of our kinds takes out of the deck. Exact. */
function massOf(reach: Float32Array, out: Float32Array): void {
  BYRANK.fill(0);
  let all = 0;
  for (let k = 0; k < K; k++) {
    const r = reach[k];
    if (r === 0) continue;
    all += r * KIND_SIZE[k];
    BYRANK[RANK_1[k]] += r * HOLDS_1[k];
    if (HOLDS_2[k]) BYRANK[RANK_2[k]] += r * HOLDS_2[k];
  }
  for (let k = 0; k < K; k++) out[k] = Math.max(0, (all - BYRANK[RANK_1[k]] - BYRANK[RANK_2[k]] + reach[k]) / 1225);
}
/** For one hand of kind i, the share of all other hands that are kind j. */
const OF = new Float32Array(K * K);
{
  const unit = new Float32Array(K), out = new Float32Array(K);
  for (let j = 0; j < K; j++) {
    unit.fill(0);
    unit[j] = 1;
    massOf(unit, out);
    for (let i = 0; i < K; i++) OF[i * K + j] = out[i];
  }
}

// ---------------------------------------------------------------- the book

/** A way of seeing the flop two-handed, whose ranges get played out. */
interface Line {
  name: string;
  /** Kind of pot: 0 limped, 1 raised once, 2 twice, 3 three times. */
  raises: number;
  /** Who acts last (ip) and first (oop) after the flop. */
  ip: number;
  oop: number;
  node: BookNode;
  /** What each kind gets of the pot, beyond its equity against that range. */
  ipExtra: Float32Array;
  oopExtra: Float32Array;
  /** The same as a multiple, for pots with more in. */
  ipTimes: Float32Array;
  oopTimes: Float32Array;
  /** Share of the pot by [ours × theirs], times how likely theirs is. */
  ipShare: Float32Array;
  oopShare: Float32Array;
}

class BookSolver {
  readonly tree: BookTree;
  private readonly start: Uint32Array;
  private readonly regret: Float32Array;
  private readonly total: Float32Array;
  /** Pot share all in, times how likely the other hand is. */
  private readonly allIn = new Float32Array(K * K);
  private readonly equity: Float32Array;
  private readonly orders: Uint8Array;
  private lines: Line[] = [];
  private readonly lineOf = new Map<BookNode, Line>();
  private readonly tremble: Float32Array;
  private readonly random: () => number;
  private t = 0;
  private boards: number[] = [];
  private pool: { flop: number[]; flopBucket: Uint8Array; turn: number; turnBucket: Uint8Array; rivers: { card: number; ranked: Ranked; bucket: Uint8Array }[] }[] = [];

  constructor(readonly depth: number) {
    this.tree = buildBookTree(depth);
    this.random = randomFrom(9000 + depth);
    this.start = new Uint32Array(this.tree.decisions.length + 1);
    this.tree.decisions.forEach((d, i) => { this.start[i + 1] = this.start[i] + d.moves.length * K; });
    this.regret = new Float32Array(this.start.at(-1)!);
    this.total = new Float32Array(this.start.at(-1)!);
    const file = readFileSync(EQUITY);
    this.equity = new Float32Array(file.buffer.slice(file.byteOffset, file.byteOffset + K * K * 4));
    this.orders = new Uint8Array(file.buffer.slice(file.byteOffset + K * K * 4, file.byteOffset + K * K * 4 + BOARDS * K));
    for (let i = 0; i < K * K; i++) this.allIn[i] = this.equity[i] * OF[i];
    // Nobody plays perfectly: now and then anyone does anything a hand like
    // theirs might tempt them to. That's what tells the solve who's there
    // when someone does what it never would.
    const good = Array.from({ length: K }, (_, k) => { let s = 0; for (let j = 0; j < K; j++) s += this.allIn[k * K + j]; return s; });
    const sorted = [...good].sort((a, b) => a - b);
    this.tremble = Float32Array.from(good, (g) => Math.min(1, Math.max(0.03, (sorted.indexOf(g) / K - 0.3) / 0.35)));
    this.findLines();
  }

  // -------------------------------------------------------------- lines

  private findLines(): void {
    const flops: BookNode[] = [];
    const go = (n: BookNode) => { if (n.player < 0) { if (n.left.length === 2 && n.bet < this.depth) flops.push(n); } else n.kids.forEach(go); };
    go(this.tree.root);
    const at = (raises: number, ip: number, oop: number, raiser: number) =>
      flops.find((n) => n.raises === raises && n.left.includes(ip) && n.left.includes(oop) && n.raiser === raiser && n.entered.length <= 2 && !n.path.includes("R") && !/c.*c/.test(n.path.replace(/[0-7][fk]/g, "")));
    const wanted: [number, number, number, number, string][] = [
      [0, 7, 6, -1, "small blind limps"], [0, 5, 7, -1, "button limps"], [0, 2, 7, -1, "early limp"],
      [1, 0, 7, 0, "first seat v big blind"], [1, 3, 7, 3, "middle v big blind"], [1, 4, 7, 4, "cutoff v big blind"], [1, 5, 7, 5, "button v big blind"],
      [1, 7, 6, 6, "small blind v big blind"], [1, 5, 1, 1, "early v button call"], [1, 5, 4, 4, "cutoff v button call"], [1, 5, 2, 5, "early limp v button raise"],
      [2, 5, 1, 5, "early v button 3-bet"], [2, 5, 4, 5, "cutoff v button 3-bet"], [2, 1, 7, 7, "early v big blind 3-bet"], [2, 5, 7, 7, "button v big blind 3-bet"], [2, 4, 6, 6, "cutoff v small blind 3-bet"], [2, 7, 6, 7, "small blind v big blind 3-bet"],
      [3, 5, 4, 4, "cutoff 4-bet v button"], [3, 5, 7, 5, "button 4-bet v big blind"], [3, 1, 7, 1, "early 4-bet v big blind"],
    ];
    for (const [raises, ip, oop, raiser, name] of wanted) {
      const node = at(raises, ip, oop, raiser);
      if (!node) continue;
      const line: Line = {
        name, raises, ip, oop, node, ipExtra: new Float32Array(K), oopExtra: new Float32Array(K), ipTimes: new Float32Array(K).fill(1), oopTimes: new Float32Array(K).fill(1),
        ipShare: new Float32Array(K * K), oopShare: new Float32Array(K * K),
      };
      this.lines.push(line);
      // To start with: position is worth a little, and so is a good hand.
      const mean = Array.from({ length: K }, (_, k) => { let s = 0; for (let j = 0; j < K; j++) s += this.allIn[k * K + j]; return s; });
      this.setLine(line, Float32Array.from(mean, (e) => 0.06 + (e - 0.5) * 0.6), Float32Array.from(mean, (e) => -0.06 + (e - 0.5) * 0.6), null, null);
    }
    for (const n of flops) {
      const [x, y] = n.left, ip = after(x) > after(y) ? x : y, oop = ip === x ? y : x;
      let best = this.lines[0], score = Infinity;
      for (const l of this.lines) {
        const s = Math.abs(l.raises - Math.min(3, n.raises)) * 100 + ((l.node.raiser === l.ip) === (n.raiser === ip) ? 0 : 30) + Math.abs(l.ip - ip) * 2 + Math.abs(l.oop - oop) * 2 + (l.oop >= 6 === oop >= 6 ? 0 : 8);
        if (s < score) { score = s; best = l; }
      }
      this.lineOf.set(n, best);
    }
  }

  /** Ours and theirs have to add up to the pot, hand for hand: what theirs
   * adds is taken off ours. */
  private setLine(line: Line, ipExtra: Float32Array, oopExtra: Float32Array, ipRange: Float32Array | null, oopRange: Float32Array | null): void {
    line.ipExtra = ipExtra;
    line.oopExtra = oopExtra;
    const average = (extra: Float32Array, range: Float32Array | null) => {
      let s = 0, w = 0;
      for (let k = 0; k < K; k++) { const x = (range ? range[k] : 1) * KIND_SIZE[k]; s += x * extra[k]; w += x; }
      return s / w;
    };
    const ipMean = average(ipExtra, ipRange), oopMean = average(oopExtra, oopRange);
    for (let i = 0; i < K; i++) for (let j = 0; j < K; j++) {
      const at = i * K + j;
      line.ipShare[at] = OF[at] * (this.equity[at] + ipExtra[i] - oopExtra[j] + oopMean);
      line.oopShare[at] = OF[at] * (this.equity[at] + oopExtra[i] - ipExtra[j] + ipMean);
    }
  }

  // -------------------------------------------------------------- solving

  private readonly buffers: Float32Array[][] = [];
  private buffer(depth: number, k: number): Float32Array {
    const level = (this.buffers[depth] ??= []);
    return (level[k] ??= new Float32Array(K));
  }
  private readonly sigmas: Float32Array[] = [];

  private strategy(node: BookNode, depth: number, from: Float32Array): Float32Array {
    const sigma = (this.sigmas[depth] ??= new Float32Array(K * 6));
    const moves = node.moves.length, at = this.start[node.index];
    for (let k = 0; k < K; k++) {
      let sum = 0;
      for (let m = 0; m < moves; m++) { const v = from[at + m * K + k]; if (v > 0) sum += v; }
      for (let m = 0; m < moves; m++) { const v = from[at + m * K + k]; sigma[m * K + k] = sum > 0 ? (v > 0 ? v / sum : 0) : 1 / moves; }
    }
    return sigma;
  }

  /** Where there are moves the book won't make itself (see isOffbeat): what
   * it does among the others, in `plain`; and in `sigma` that, but for the
   * odd time it does whatever looks best of everything. That's who the rest
   * of the table thinks is there when someone does limp in. */
  private readonly plain = new Map<number, Float32Array>();
  private readonly odd = new Map<BookNode, boolean[] | null>();
  private oddOnes(node: BookNode): boolean[] | null {
    let odd = this.odd.get(node);
    if (odd === undefined) {
      const list = node.moves.map((m, i) => isOffbeat(node, m, node.kids[i]));
      this.odd.set(node, (odd = list.includes(true) ? list : null));
    }
    return odd;
  }
  private keepToThePlain(node: BookNode, depth: number, sigma: Float32Array, odd: boolean[]): Float32Array {
    let plain = this.plain.get(depth);
    if (!plain) this.plain.set(depth, (plain = new Float32Array(K * 6)));
    const moves = node.moves.length, at = this.start[node.index], ordinary = odd.filter((x) => !x).length;
    for (let k = 0; k < K; k++) {
      let sum = 0;
      for (let m = 0; m < moves; m++) { const v = this.regret[at + m * K + k]; if (!odd[m] && v > 0) sum += v; }
      for (let m = 0; m < moves; m++) {
        const v = this.regret[at + m * K + k];
        plain[m * K + k] = odd[m] ? 0 : sum > 0 ? (v > 0 ? v / sum : 0) : 1 / ordinary;
        sigma[m * K + k] = (1 - WHIM) * plain[m * K + k] + WHIM * sigma[m * K + k];
      }
    }
    return plain;
  }

  private slip = 0.005;
  /** What gets played, slips included. */
  private played(node: BookNode, m: number, k: number, sigma: number): number {
    const g = this.tremble[k], move = node.moves[m];
    const raises = node.moves.length - (node.moves.some((x) => x.kind === "call") ? 2 : 1);
    const slip = move.kind === "fold" ? 1 - g : move.kind === "check" ? 1 - 0.3 * g : move.kind === "call" ? 0.65 * g : ((node.moves.some((x) => x.kind === "call") ? 0.35 : node.moves[0].kind === "check" ? 0.3 : 1) * g) / Math.max(1, raises);
    return (1 - this.slip) * sigma + this.slip * slip;
  }

  private record: ((node: BookNode, values: Float32Array[], reached: Float32Array) => void) | null = null;

  /** What each kind is worth to `p` from here, times how likely the others
   * are to be here. `gone`: the same for those who've folded. */
  private walk(node: BookNode, p: number, reach: Float32Array[], mass: Float32Array[], gone: Float32Array, out: Float32Array, depth: number): void {
    if (node.player < 0) return this.end(node, p, reach, mass, gone, out);
    const learning = !this.record, moves = node.moves.length, at = this.start[node.index];
    const sigma = this.strategy(node, depth, learning ? this.regret : this.total);
    const odd = learning ? this.oddOnes(node) : null, plain = odd && this.keepToThePlain(node, depth, sigma, odd);
    out.fill(0);
    if (node.player !== p) {
      const q = node.player, was = reach[q], had = mass[q];
      const next = this.buffer(depth, 0), nextMass = this.buffer(depth, 1), value = this.buffer(depth, 2), nextGone = this.buffer(depth, 3);
      for (let m = 0; m < moves; m++) {
        for (let k = 0; k < K; k++) next[k] = was[k] * this.played(node, m, k, sigma[m * K + k]);
        massOf(next, nextMass);
        let any = 0;
        if (node.moves[m].kind === "fold") {
          for (let k = 0; k < K; k++) any = Math.max(any, (nextGone[k] = gone[k] * nextMass[k]));
          if (any < 1e-10) continue;
          this.walk(node.kids[m], p, reach, mass, nextGone, value, depth + 1);
        } else {
          for (let k = 0; k < K; k++) any = Math.max(any, gone[k] * nextMass[k]);
          if (any < 1e-10) continue;
          reach[q] = next;
          mass[q] = nextMass;
          this.walk(node.kids[m], p, reach, mass, gone, value, depth + 1);
          reach[q] = was;
          mass[q] = had;
        }
        for (let k = 0; k < K; k++) out[k] += value[k];
      }
      return;
    }
    // Ours.
    const mine = reach[p], values: Float32Array[] = [];
    const here = this.buffer(depth, 3);
    for (let k = 0; k < K; k++) { let x = gone[k]; for (const q of node.left) if (q !== p) x *= mass[q][k]; here[k] = x; }
    for (let m = 0; m < moves; m++) {
      const value = this.buffer(depth, 4 + m);
      values.push(value);
      if (node.moves[m].kind === "fold") for (let k = 0; k < K; k++) value[k] = -node.put[p] * here[k];
      else {
        const next = this.buffer(depth, 12 + m);
        for (let k = 0; k < K; k++) next[k] = mine[k] * this.played(node, m, k, sigma[m * K + k]);
        reach[p] = next;
        this.walk(node.kids[m], p, reach, mass, gone, value, depth + 1);
        reach[p] = mine;
      }
    }
    for (let m = 0; m < moves; m++) { const v = values[m]; for (let k = 0; k < K; k++) out[k] += v[k] * sigma[m * K + k]; }
    if (this.record) return this.record(node, values, here);
    // (Regret is for not having done better than the ordinary moves did.)
    let base = out;
    if (plain) {
      base = this.buffer(depth, 20);
      base.fill(0);
      for (let m = 0; m < moves; m++) { const v = values[m]; for (let k = 0; k < K; k++) base[k] += v[k] * plain[m * K + k]; }
    }
    const a = Math.pow(this.t, 1.5), good = a / (a + 1), w = (this.t / 100) ** 2;
    for (let m = 0; m < moves; m++) {
      const v = values[m], o = at + m * K;
      for (let k = 0; k < K; k++) {
        const r = this.regret[o + k];
        this.regret[o + k] = r * (r > 0 ? good : 0.5) + v[k] - base[k];
        this.total[o + k] += w * mine[k] * sigma[m * K + k];
      }
    }
  }

  private readonly shares = new Float32Array(K);
  private readonly below = new Float32Array(K);
  private readonly product = new Float32Array(K);

  private end(node: BookNode, p: number, reach: Float32Array[], mass: Float32Array[], gone: Float32Array, out: Float32Array): void {
    const pot = node.put.reduce((a, b) => a + b, 0), put = node.put[p];
    if (node.left.length === 1) {
      for (let k = 0; k < K; k++) out[k] = (pot - put) * gone[k];
      return;
    }
    const allIn = node.bet >= this.depth - 1e-6;
    const others = node.left.filter((q) => q !== p), { shares } = this;
    if (others.length === 1) {
      const line = allIn ? null : this.lineOf.get(node)!;
      const table = !line ? this.allIn : after(p) > after(others[0]) ? line.ipShare : line.oopShare;
      const theirs = reach[others[0]], m = mass[others[0]];
      for (let i = 0; i < K; i++) {
        const row = i * K;
        let s = 0;
        for (let j = 0; j < K; j++) s += table[row + j] * theirs[j];
        out[i] = gone[i] * (pot * s - put * m[i]);
      }
      return;
    }
    // More than two: the chance of beating them all, over boards dealt out.
    shares.fill(0);
    const { below, product } = this;
    for (const b of this.boards) {
      const o = b * K;
      product.fill(1);
      for (const q of others) {
        const r = reach[q];
        let sum = 0;
        for (let x = 0; x < K; x++) { const k = this.orders[o + x], w = r[k] * KIND_SIZE[k]; below[k] = sum + w / 2; sum += w; }
        for (let k = 0; k < K; k++) product[k] *= sum > 0 ? below[k] / sum : 0.5;
      }
      for (let k = 0; k < K; k++) shares[k] += product[k];
    }
    const last = others.every((q) => after(p) > after(q));
    const line = allIn ? null : this.nearest(node, p, last);
    const place = last ? 1.14 : 1 - 0.14 / others.length;
    for (let k = 0; k < K; k++) {
      let there = gone[k];
      for (const q of others) there *= mass[q][k];
      // (What a hand gets beyond its share one against one, it gets less of
      // with more in: a pair of jacks has more ways to be beaten.)
      const share = (shares[k] / this.boards.length) * (line ? place * Math.pow(last ? line.ipTimes[k] : line.oopTimes[k], 1 / others.length) : 1);
      out[k] = there * (pot * share - put);
    }
  }

  private nearest(node: BookNode, p: number, last: boolean): Line {
    const same = this.lines.filter((l) => l.raises === Math.min(2, node.raises));
    const from = same.length ? same : this.lines;
    return from.reduce((best, l) => (Math.abs((last ? l.ip : l.oop) - p) < Math.abs((last ? best.ip : best.oop) - p) ? l : best));
  }

  private fresh(): { reach: Float32Array[]; mass: Float32Array[]; gone: Float32Array } {
    return {
      reach: Array.from({ length: SEATS }, () => new Float32Array(K).fill(1)),
      mass: Array.from({ length: SEATS }, () => new Float32Array(K).fill(1)),
      gone: new Float32Array(K).fill(1),
    };
  }

  private solve(iterations: number): void {
    const out = new Float32Array(K);
    for (let i = 0; i < iterations; i++) {
      this.t++;
      this.boards = Array.from({ length: 12 }, () => Math.floor(this.random() * BOARDS));
      for (let p = 0; p < SEATS; p++) {
        const { reach, mass, gone } = this.fresh();
        this.walk(this.tree.root, p, reach, mass, gone, out, 1);
      }
    }
  }

  /** How often each kind of `seat`'s gets to a node, on average. */
  private rangeAt(target: BookNode, seat: number): Float32Array {
    const out = new Float32Array(K).fill(1);
    let node = this.tree.root;
    while (node !== target) {
      const i = node.kids.findIndex((kid) => target.path.startsWith(kid.path) && (kid.path === target.path || kid.player >= 0));
      if (node.player === seat) {
        const sigma = this.strategy(node, 0, this.total);
        for (let k = 0; k < K; k++) out[k] *= this.played(node, i, k, sigma[i * K + k]);
      }
      node = node.kids[i];
    }
    return out;
  }

  // -------------------------------------------------------------- the flop on

  private fillPool(): void {
    const set = handSet([]), { random } = this;
    for (let i = 0; i < 900; i++) {
      const flop = drawCards([], 3, random), turn = drawCards(flop, 1, random)[0], four = [...flop, turn];
      const rivers = drawCards(four, 8, random).map((card) => { const ranked = rankHands(set, [...four, card]); return { card, ranked, bucket: riverBuckets(ranked, set.n) }; });
      const turnBucket = drawBuckets(set, rivers.map((r) => ({ ranked: r.ranked, dead: [r.card] }))).bucket;
      for (const r of rivers) r.ranked.percentile = new Float32Array(0);
      this.pool.push({ flop, flopBucket: boardBuckets(set, flop, 40).bucket, turn, turnBucket, rivers: rivers.slice(0, 4) });
    }
  }

  /** Plays a flop out with the ranges the solve has for it so far. */
  private playOut(line: Line, iterations: number): string {
    if (!this.pool.length) this.fillPool();
    const { node } = line, set = handSet([]), pot = node.put.reduce((a, b) => a + b, 0), stack = this.depth - node.bet;
    const ranges = [this.rangeAt(node, line.ip), this.rangeAt(node, line.oop)];
    const spec = blueprintSpec(this.depth);
    const tree = buildTree({ street: 1, pot, stack, bets: [0, 0], first: 1, bigBlind: 1, sizes: spec.sizes });
    const deal: TreeNode = { type: DEAL, street: 1, player: 0, in0: 0, in1: 0, bet0: 0, bet1: 0, moves: [], kids: [tree.root], index: -1 };
    const lists = ranges.map((r) => {
      const out = new Float32Array(set.n);
      let sum = 0;
      for (let h = 0; h < set.n; h++) sum += out[h] = r[KIND[set.combo[h]]];
      for (let h = 0; h < set.n; h++) out[h] /= sum;
      return out;
    }) as [Float32Array, Float32Array];
    // As the blueprint is trained: every street in groups, a new flop each time.
    const solver = new Solver({ tree: { ...tree, root: deal, spec: { ...tree.spec, street: 0 } }, set, board: [], ranges: lists, random: this.random });
    type Inside = { deal(): void; walk(n: TreeNode, p: 0 | 1, r: Float32Array, out: Float32Array, d: number): void; showdown(n: TreeNode, p: 0 | 1, r: Float32Array, out: Float32Array): void; mode: string; groups: (Uint8Array | null)[]; dealt: number[]; dealtFlop: number[]; ranked: Ranked };
    const s = solver as unknown as Inside;
    let next = Math.floor(this.random() * this.pool.length), river = 0;
    s.deal = () => {
      const x = this.pool[next = (next + 1) % this.pool.length], r = x.rivers[river = (river + 1) % x.rivers.length];
      s.groups[1] = x.flopBucket;
      s.groups[2] = x.turnBucket;
      s.groups[3] = r.bucket;
      s.dealtFlop = x.flop;
      s.dealt[2] = x.turn;
      s.dealt[3] = r.card;
      s.ranked = r.ranked;
    };
    solver.run({ iterations });
    const out = new Float32Array(set.n), shown = new Float32Array(set.n);
    // All five cards still to come: the fair odds for each of them count.
    const down: TreeNode = { ...deal, type: 2, street: 0, kids: [] };
    const extra: Float32Array[] = [], times: Float32Array[] = [], says: string[] = [];
    s.mode = "average";
    for (const p of [0, 1] as const) {
      const ev = new Float64Array(K), eq = new Float64Array(K), met = new Float64Array(K);
      const theirs = lists[1 - p], meets = solver.meets(theirs);
      for (let i = 0; i < this.pool.length; i++) {
        s.deal();
        s.walk(deal, p, theirs, out, 1);
        const r = Float32Array.from(theirs);
        for (const c of [...s.dealtFlop, s.dealt[2], s.dealt[3]]) for (const h of set.holding[c]) r[h] = 0;
        s.showdown(down, p, r, shown);
        for (let h = 0; h < set.n; h++) { const k = KIND[set.combo[h]]; ev[k] += out[h]; eq[k] += shown[h]; met[k] += meets[h]; }
      }
      const share = (x: Float64Array, k: number) => x[k] / met[k] / pot;
      const raw = Float32Array.from({ length: K }, (_, k) => share(ev, k) - share(eq, k));
      extra.push(raw);
      let R = 0, E = 0, W = 0;
      for (let k = 0; k < K; k++) { const w = ranges[p][k] * KIND_SIZE[k]; R += w * share(ev, k); E += w * share(eq, k); W += w; }
      times.push(Float32Array.from({ length: K }, (_, k) => Math.min(1.9, Math.max(0.35, (share(ev, k) / share(eq, k)) / (R / E)))));
      says.push(`${((W / 1326) * 100).toFixed(1)}% gets ${((R / W) * 100).toFixed(1)}% (equity ${((E / W) * 100).toFixed(1)}%)`);
    }
    // Half of the way each time, so the two solves settle.
    const blend = (old: Float32Array, now: Float32Array) => (this.rounds ? Float32Array.from(now, (v, k) => 0.65 * v + 0.35 * old[k]) : now);
    line.ipTimes = times[0];
    line.oopTimes = times[1];
    this.setLine(line, blend(line.ipExtra, extra[0]), blend(line.oopExtra, extra[1]), ranges[0], ranges[1]);
    return `${line.name}: last ${says[0]}, first ${says[1]}`;
  }
  private rounds = 0;

  // -------------------------------------------------------------- all of it

  train(rounds: number, iterations: number): void {
    const tell = (s: string) => parentPort!.postMessage(`[${this.depth}bb] ${s}`);
    const began = performance.now(), took = () => `${((performance.now() - began) / 1000).toFixed(0)}s`;
    tell(`${this.tree.decisions.length} decisions, ${this.lines.length} lines`);
    for (this.rounds = 0; this.rounds < rounds; this.rounds++) {
      this.solve(Math.round(iterations * 0.6));
      tell(`round ${this.rounds + 1}, ${took()}: ${this.summary()}`);
      for (const line of this.lines) {
        const said = this.playOut(line, 700 + 300 * this.rounds);
        if (this.rounds === rounds - 1) tell(`  ${said}`);
      }
      // A new idea of what flops are worth: start again from it.
      this.regret.fill(0);
      this.total.fill(0);
      this.t = 0;
    }
    this.solve(iterations);
    tell(`done, ${took()}: ${this.summary()}`);
    parentPort!.postMessage(this.finish());
  }

  private summary(): string {
    let node = this.tree.root;
    const opens: string[] = [];
    for (let seat = 0; seat < SEATS - 1; seat++) {
      const sigma = this.strategy(node, 0, this.total), by: Record<string, number> = {};
      let all = 0;
      for (let k = 0; k < K; k++) { all += KIND_SIZE[k]; node.moves.forEach((m, i) => { by[m.kind] = (by[m.kind] ?? 0) + sigma[i * K + k] * KIND_SIZE[k]; }); }
      opens.push(`${((by.raise / all) * 100).toFixed(0)}${by.call / all > 0.01 ? `+${((by.call / all) * 100).toFixed(0)}` : ""}`);
      node = node.kids[0];
    }
    return `opens ${opens.join(" ")}`;
  }

  /** What's kept: how often, and what it's worth against folding. */
  private finish(): Uint8Array {
    const keep = new Set(bookNodes(this.tree)), found = new Map<BookNode, { chance: Float32Array; worth: Float32Array }>();
    this.record = (node, values, reached) => {
      if (!keep.has(node)) return;
      let mine = found.get(node);
      const moves = node.moves.length;
      if (!mine) {
        const sigma = this.strategy(node, 0, this.total);
        found.set(node, (mine = { chance: sigma.slice(0, moves * K), worth: new Float32Array(moves * K) }));
      }
      for (let m = 0; m < moves; m++) for (let k = 0; k < K; k++) mine.worth[m * K + k] += (reached[k] > 0 ? values[m][k] / reached[k] : 0) + node.put[node.player];
    };
    this.boards = Array.from({ length: 400 }, (_, i) => i * 7 % BOARDS);
    const out = new Float32Array(K);
    for (let p = 0; p < SEATS; p++) {
      const { reach, mass, gone } = this.fresh();
      this.walk(this.tree.root, p, reach, mass, gone, out, 1);
    }
    this.record = null;
    return packBook(this.tree, found);
  }
}

if (isMainThread) void main();
else {
  os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
  const job = (workerData as { job: Job }).job;
  if (job.job === "equity") parentPort!.postMessage(equityPart(job.boards, job.seed));
  else new BookSolver(job.depth).train(job.rounds, job.iterations);
}
