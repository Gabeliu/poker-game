/**
 * Works out what every move before the flop is worth one against one
 * (src/server/ai/solver/heads.bin), by playing the blueprint against itself
 * from each of them over a lot of flops.
 *
 *   npx tsx scripts/train-heads.ts [flops] [workers]
 *
 * Run it again after the blueprint changes. It needs the table of equities
 * that train-preflop.ts makes: all in before the flop, the board has no say
 * then, which takes most of the luck out of it.
 */
import { readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { brotliCompressSync, constants } from "node:zlib";
import { isMainThread, parentPort, workerData } from "node:worker_threads";
import { blueprintSpec, blueprints } from "../src/server/ai/solver/blueprint";
import { CARD_A, CARD_B, COMBOS, KIND, KINDS, boardBuckets, drawBuckets, drawCards, handSet, randomFrom, rankHands, riverBuckets, type Ranked } from "../src/server/ai/solver/cards";
import { Solver, anyHand } from "../src/server/ai/solver/cfr";
import { HEADS_FILE } from "../src/server/ai/solver/files";
import { openings } from "../src/server/ai/solver/heads";
import { DEAL, SHOWDOWN, buildTree, type TreeNode } from "../src/server/ai/solver/tree";
import { tsWorker } from "../src/server/ai/solver/tsWorker";

interface Inside {
  deal(): void;
  walk(n: TreeNode, p: 0 | 1, r: Float32Array, out: Float32Array, d: number): void;
  showdown(n: TreeNode, p: 0 | 1, r: Float32Array, out: Float32Array): void;
  buffer(d: number, k: number): Float32Array;
  mode: string;
  groups: (Uint8Array | null)[];
  dealt: number[];
  dealtFlop: number[];
  ranked: Ranked;
}

if (isMainThread) void main();
else {
  os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
  const { flops, seed } = workerData as { flops: number; seed: number };
  parentPort!.postMessage(part(flops, seed));
}

/** Sums over so many flops: for each depth, decision, move and kind, what
 * it came to; and how much of the other's range it met. */
function part(flops: number, seed: number): { sum: Float64Array[]; met: Float64Array[] } {
  const set = handSet([]), random = randomFrom(seed), any = anyHand(set);
  const file = readFileSync(path.join(process.cwd(), "node_modules/.cache/noirante/equity.bin"));
  const equity = new Float32Array(file.buffer.slice(file.byteOffset, file.byteOffset + KINDS * KINDS * 4));
  // For one hand of each kind, how many of each other kind it could meet.
  const meet = new Float32Array(KINDS * KINDS), first = new Int32Array(KINDS).fill(-1);
  for (let c = 0; c < COMBOS; c++) if (first[KIND[c]] < 0) first[KIND[c]] = c;
  for (let k = 0; k < KINDS; k++) for (let c = 0; c < COMBOS; c++) {
    const a = CARD_A[first[k]], b = CARD_B[first[k]];
    if (CARD_A[c] !== a && CARD_A[c] !== b && CARD_B[c] !== a && CARD_B[c] !== b) meet[k * KINDS + KIND[c]]++;
  }
  const games = blueprints().map((bp) => {
    const tree = buildTree(blueprintSpec(bp.depth));
    const solver = new Solver({ tree, set, board: [], ranges: [any, any], random });
    solver.total.set(bp.cells);
    const s = solver as unknown as Inside, first = openings(bp), at = new Map<number, number>();
    let size = 0;
    for (const d of first) { at.set(d.index, size); size += d.moves.length * KINDS; }
    const sum = new Float64Array(size), met = new Float64Array(size), walk = s.walk.bind(solver);
    s.mode = "average";
    const shown = s.showdown.bind(solver), byKind = new Float32Array(KINDS), value = new Float32Array(KINDS);
    /** All in before the flop: what it comes to on average, exactly. */
    const usual = (node: TreeNode, p: 0 | 1, reach: Float32Array) => {
      const mine = p ? node.in1 : node.in0, pot = node.in0 + node.in1;
      // Every hand of a kind plays the same before the flop.
      for (let h = 0; h < set.n; h++) byKind[KIND[set.combo[h]]] = reach[h];
      for (let k = 0; k < KINDS; k++) { let v = 0; for (let j = 0; j < KINDS; j++) v += byKind[j] * meet[k * KINDS + j] * (pot * equity[k * KINDS + j] - mine); value[k] = v; }
      return value;
    };
    s.showdown = (node, p, reach, out) => {
      if (node.street > 0) return shown(node, p, reach, out);
      const v = usual(node, p, reach);
      for (let h = 0; h < set.n; h++) out[h] = v[KIND[set.combo[h]]];
    };
    const there = new Float32Array(set.n), lucky = new Float32Array(set.n);
    s.walk = (node, p, reach, out, depth) => {
      walk(node, p, reach, out, depth);
      if (node.type === DEAL && node.street === 1) {
        // How lucky this board was: what turning the cards over on it would
        // have come to, against what it comes to on average. Taken off.
        const dealt = [...s.dealtFlop, s.dealt[2], s.dealt[3]];
        there.set(reach);
        for (const c of dealt) for (const h of set.holding[c]) there[h] = 0;
        shown({ ...node, type: SHOWDOWN, street: 0 }, p, there, lucky);
        for (const c of dealt) for (const h of set.holding[c]) lucky[h] = 0;
        const v = usual(node, p, reach);
        for (let h = 0; h < set.n; h++) out[h] -= lucky[h] - v[KIND[set.combo[h]]];
        return;
      }
      if (node.type !== 0 || node.street !== 0 || node.player !== p) return;
      const start = at.get(node.index)!, meets = solver.meets(reach), already = p ? node.in1 : node.in0;
      node.moves.forEach((_, m) => {
        const value = s.buffer(depth, 1 + m), o = start + m * KINDS;
        for (let h = 0; h < set.n; h++) {
          const k = KIND[set.combo[h]];
          sum[o + k] += value[h] + already * meets[h];
          met[o + k] += meets[h];
        }
      });
    };
    return { s, tree, sum, met };
  });
  const out = new Float32Array(set.n);
  for (let i = 0; i < flops; i++) {
    const flop = drawCards([], 3, random), turn = drawCards(flop, 1, random)[0], four = [...flop, turn];
    const rivers = drawCards(four, 8, random).map((card) => { const ranked = rankHands(set, [...four, card]); return { card, ranked, bucket: riverBuckets(ranked, set.n) }; });
    const flopBucket = boardBuckets(set, flop, 40).bucket, turnBucket = drawBuckets(set, rivers.map((r) => ({ ranked: r.ranked, dead: [r.card] }))).bucket;
    for (const { s, tree } of games) {
      const r = rivers[i % 8];
      s.groups[1] = flopBucket;
      s.groups[2] = turnBucket;
      s.groups[3] = r.bucket;
      s.dealtFlop = flop;
      s.dealt[2] = turn;
      s.dealt[3] = r.card;
      s.ranked = r.ranked;
      s.walk(tree.root, 0, any, out, 1);
      s.walk(tree.root, 1, any, out, 1);
    }
    if (i % 50 === 49) parentPort!.postMessage(`${i + 1} flops`);
  }
  return { sum: games.map((g) => g.sum), met: games.map((g) => g.met) };
}

async function main() {
  const flops = Number(process.argv[2] ?? 2400), workers = Number(process.argv[3] ?? 3), began = performance.now();
  const parts = await Promise.all(Array.from({ length: workers }, (_, i) => new Promise<ReturnType<typeof part>>((resolve, reject) => {
    const worker = tsWorker(__filename, { flops: Math.ceil(flops / workers), seed: 500 + i });
    worker.on("message", (m: ReturnType<typeof part> | string) => (typeof m === "string" ? i === 0 && console.log(m, `${((performance.now() - began) / 1000).toFixed(0)}s`) : resolve(m)));
    worker.on("error", reject);
  })));
  // How far apart the parts are says how much of it is luck: what counts is
  // how much one move is better than another, so that's what's measured.
  const bytes = Buffer.concat(blueprints().map((bp, g) => {
    const size = parts[0].sum[g].length, out = Buffer.alloc(size * 2), worth = (part: number, i: number) => (parts[part].met[g][i] > 0 ? parts[part].sum[g][i] / parts[part].met[g][i] : 0);
    for (let i = 0; i < size; i++) {
      const mean = parts.reduce((s, _, p) => s + worth(p, i), 0) / parts.length, v = Math.max(-32_000, Math.min(32_000, Math.round(mean)));
      out[i] = v & 255;
      out[size + i] = (v >> 8) & 255;
    }
    let at = 0, sum = 0, count = 0;
    for (const d of openings(bp)) {
      const calls = d.moves.findIndex((m) => m.kind === "call" || m.kind === "check");
      d.moves.forEach((m, i) => {
        if (m.kind === "raise") for (let k = 0; k < KINDS; k++) {
          const each = parts.map((_, p) => worth(p, at + i * KINDS + k) - worth(p, at + calls * KINDS + k)), mean = each.reduce((a, b) => a + b, 0) / each.length;
          sum += each.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, each.length - 1) / each.length;
          count++;
        }
      });
      at += d.moves.length * KINDS;
    }
    console.log(`${bp.depth} deep: a raise against a call is off by ${(Math.sqrt(sum / count) / 100).toFixed(3)} big blinds, usually`);
    return out;
  }));
  const file = brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } });
  writeFileSync(HEADS_FILE, file);
  console.log(`${HEADS_FILE}: ${file.length} bytes`);
}
