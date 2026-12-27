/**
 * Measures what the streets still to come are worth, for the solver that
 * takes several players one street at a time (crowd.ts): how much more (or
 * less) than its plain chance of winning a hand gets out of the pot with
 * betting to come. The two-handed solver plays them out to say.
 *
 *   npx tsx scripts/train-later.ts [boards for each] [workers]
 *
 * Writes src/server/ai/solver/later.json.
 */
import { writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { isMainThread, parentPort, workerData } from "node:worker_threads";
import { LIVE } from "../src/server/ai/solver/brain";
import { blueprintFor, chances } from "../src/server/ai/solver/blueprint";
import { COMBOS, KIND, boardBuckets, drawCards, handSet, randomFrom, type HandSet } from "../src/server/ai/solver/cards";
import { Solver, rangeFor } from "../src/server/ai/solver/cfr";
import "../src/server/ai/solver/files";
import { DEEP, PLACES } from "../src/server/ai/solver/later";
import { buildTree, type TreeNode } from "../src/server/ai/solver/tree";
import { tsWorker } from "../src/server/ai/solver/tsWorker";

/** How deep the street starts: chips behind, as so many pots. */
const ROOTS = [1, 2.5, 6, 18];
const cells = 2 * 2 * DEEP.length * 4 * PLACES;

if (isMainThread) void main();
else {
  os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
  const { boards, seed } = workerData as { boards: number; seed: number };
  const sum = new Float64Array(cells), all = new Float64Array(cells), random = randomFrom(seed);
  for (let i = 0; i < boards; i++) {
    for (const street of [1, 2]) for (const spr of ROOTS) one(street, spr, sum, all, random);
    if (i % 2) parentPort!.postMessage(`${i + 1} boards`);
  }
  parentPort!.postMessage({ sum, all });
}

/** Ranges for a flop seen two-handed: an open and a call, at a few depths,
 * sometimes narrowed by a street of betting. */
function ranges(board: number[], set: HandSet, random: () => number): [Float32Array, Float32Array] {
  const bp = blueprintFor([30, 45, 70, 110][Math.floor(random() * 4)])!, first = bp.tree.root;
  const open = first.moves.findIndex((m) => m.kind === "raise"), then = first.kids[open], call = then.moves.findIndex((m) => m.kind === "call");
  const { strength } = boardBuckets(handSet(board), board, 16), at = handSet(board).at, cut = random() < 0.5 ? 0 : 0.3 + random() * 0.35;
  const of = (node: TreeNode, move: number) => Float32Array.from({ length: COMBOS }, (_, c) => {
    if (set.at[c] < 0) return 0;
    const s = strength[at[c]];
    return chances(bp, node, KIND[c])[move] * (cut ? 0.12 + 1 / (1 + Math.exp((cut - s) / 0.06)) : 1);
  });
  return [of(first, open), of(then, call)];
}

/** Plays one street and the ones after it, then looks at every way the
 * betting on it can end: what each hand has from there on, against its
 * plain chance of winning, with the hands both would really be there with. */
function one(street: number, spr: number, sum: Float64Array, all: Float64Array, random: () => number): void {
  const board = drawCards([], street + 2, random), everything = handSet(board);
  const [ip, oop] = ranges(board, everything, random), keep = street === 1 ? 0.6 : 0.8;
  const set = handSet(board, (c) => (ip[c] > 0.02 || oop[c] > 0.02) && random() < keep);
  const lists: [Float32Array, Float32Array] = [rangeFor(set, ip), rangeFor(set, oop)];
  const tree = buildTree({ street, pot: 100, stack: 100 * spr, bets: [0, 0], first: 1, bigBlind: 100 / 6, sizes: LIVE[street] });
  const solver = new Solver({ tree, set, board, ranges: lists, random });
  solver.run({ iterations: street === 1 ? 150 : 220 });
  const { bucket, strength } = boardBuckets(set, board, street === 1 ? 40 : 44);
  type Inside = { deal(): void; walk(n: TreeNode, p: 0 | 1, r: Float32Array, out: Float32Array, d: number): void; showdown(n: TreeNode, p: 0 | 1, r: Float32Array, out: Float32Array): void; mode: string; dealt: number[] };
  const inside = solver as unknown as Inside, out = new Float32Array(set.n), shown = new Float32Array(set.n);

  const ends: { node: TreeNode; reach: [Float32Array, Float32Array]; ev: [Float64Array, Float64Array]; eq: [Float64Array, Float64Array] }[] = [];
  const visit = (node: TreeNode, reach: [Float32Array, Float32Array]) => {
    if (node.type === 3) ends.push({ node, reach, ev: [new Float64Array(set.n), new Float64Array(set.n)], eq: [new Float64Array(set.n), new Float64Array(set.n)] });
    if (node.type !== 0) return;
    const often = Array.from({ length: set.n }, (_, h) => solver.frequencies(node, h));
    node.kids.forEach((kid, m) => visit(kid, reach.map((r, p) => (p === node.player ? r.map((w, h) => w * often[h][m]) : r)) as [Float32Array, Float32Array]));
  };
  visit(tree.root, lists);
  const looks = street === 1 ? 98 : 48;
  inside.mode = "average";
  for (let i = 0; i < looks; i++) {
    inside.deal();
    const dealt = [2, 3].filter((x) => x > street).map((x) => inside.dealt[x]);
    for (const { node, reach, ev, eq } of ends) for (const p of [0, 1] as const) {
      inside.walk(node, p, reach[1 - p], out, 1);
      const there = Float32Array.from(reach[1 - p]);
      for (const c of dealt) for (const h of set.holding[c]) there[h] = 0;
      inside.showdown({ ...node, type: 2, street }, p, there, shown);
      for (const c of dealt) for (const h of set.holding[c]) shown[h] = 0;
      for (let h = 0; h < set.n; h++) { ev[p][h] += out[h]; eq[p][h] += shown[h]; }
    }
  }
  inside.mode = "learn";
  const order = Array.from({ length: set.n }, (_, h) => h).sort((x, y) => strength[x] - strength[y]), place = new Float32Array(set.n);
  for (const { node, reach, ev, eq } of ends) for (const p of [0, 1] as const) {
    const theirs = reach[1 - p], mine = reach[p], meets = solver.meets(theirs), total = theirs.reduce((a, b) => a + b, 0), own = mine.reduce((a, b) => a + b, 0);
    if (total < 1e-3 || own < 1e-3) continue;
    // Where each hand stands against the other's, by how good it is.
    let below = 0;
    for (const h of order) { place[h] = (below + theirs[h] / 2) / total; below += theirs[h]; }
    const pot = 100 + node.in0 + node.in1, deep = (100 * spr - node.in0) / pot, seen = Math.min(1, total * own * 8);
    let s = 0;
    DEEP.forEach((d, i) => { if (Math.abs(Math.log(d / deep)) < Math.abs(Math.log(DEEP[s] / deep))) s = i; });
    for (let h = 0; h < set.n; h++) {
      if (mine[h] <= 0 || meets[h] <= 0) continue;
      const w = (seen * mine[h]) / own, at = cellAt(street, p === 0 ? 1 : 0, s, bucket[h] % 4, Math.min(PLACES - 1, Math.floor(place[h] * PLACES)));
      sum[at] += (w * (ev[p][h] - eq[p][h])) / looks / meets[h] / pot;
      all[at] += w;
    }
  }
}

function cellAt(street: number, last: number, deep: number, swing: number, place: number): number {
  return ((((street - 1) * 2 + last) * DEEP.length + deep) * 4 + swing) * PLACES + place;
}

async function main() {
  const boards = Number(process.argv[2] ?? 60), workers = Number(process.argv[3] ?? 4), began = performance.now();
  const parts = await Promise.all(Array.from({ length: workers }, (_, i) => new Promise<{ sum: Float64Array; all: Float64Array }>((resolve, reject) => {
    const worker = tsWorker(__filename, { boards: Math.ceil(boards / workers), seed: 40 + i });
    worker.on("message", (m: { sum: Float64Array; all: Float64Array } | string) => (typeof m === "string" ? i === 0 && console.log(m, `${((performance.now() - began) / 1000).toFixed(0)}s`) : resolve(m)));
    worker.on("error", reject);
  })));
  const mean = Array.from({ length: cells }, (_, i) => {
    const s = parts.reduce((a, p) => a + p.sum[i], 0), w = parts.reduce((a, p) => a + p.all[i], 0);
    return { v: w > 0 ? s / w : NaN, w };
  });
  // Each cell leans on its neighbours a little (there's luck in them), and
  // where there's hardly anything to go on, on hands of the other sorts.
  const out: number[] = [];
  for (let row = 0; row < cells; row += PLACES) for (let k = 0; k < PLACES; k++) {
    const block = row - (row % (4 * PLACES));
    let v = 0, w = 0, others = 0, had = 0;
    for (let j = 0; j < PLACES; j++) {
      const near = Math.exp(-((j - k) ** 2) / 0.6), m = mean[row + j];
      if (m.w > 0) { v += near * m.w * m.v; w += near * m.w; }
      for (let x = 0; x < 4; x++) { const o = mean[block + x * PLACES + j]; if (o.w > 0) { others += near * o.w * o.v; had += near * o.w; } }
    }
    const lean = Math.min(had, 0.08);
    out.push(w + lean > 0 ? Math.round(((v + (lean * others) / had) / (w + lean)) * 1000) / 1000 : 0);
  }
  writeFileSync(path.join(process.cwd(), "src/server/ai/solver/later.json"), `${JSON.stringify(out)}\n`);
  for (const street of [1, 2]) for (const last of [0, 1]) DEEP.forEach((spr, s) => console.log(`after street ${street}, ${last ? "last " : "first"} spr ${spr}: ${Array.from({ length: PLACES }, (_, k) => out[cellAt(street, last, s, 0, k)].toFixed(2)).join(" ")}  | draws ${Array.from({ length: PLACES }, (_, k) => out[cellAt(street, last, s, 3, k)].toFixed(2)).join(" ")}`));
}
