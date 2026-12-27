/**
 * Works out the strategy in src/server/ai/solver/blueprint.bin: whole hands
 * of heads-up hold'em at each stack depth, by playing itself. Everything it
 * knows comes from the rules.
 *
 *   npx tsx scripts/train-blueprint.ts [minutes per depth] [workers]
 *
 * Run it again after any change to the trees (blueprint.ts, tree.ts) or the
 * hand groups (cards.ts): the file only fits the ones it was trained with.
 */
import { writeFileSync } from "node:fs";
import { brotliCompressSync, constants } from "node:zlib";
import { isMainThread, parentPort, workerData } from "node:worker_threads";
import { DEPTHS, blueprintSpec } from "../src/server/ai/solver/blueprint";
import { BLUEPRINT_FILE } from "../src/server/ai/solver/files";
import { handSet, randomFrom } from "../src/server/ai/solver/cards";
import { Solver, anyHand } from "../src/server/ai/solver/cfr";
import { buildTree } from "../src/server/ai/solver/tree";
import { tsWorker } from "../src/server/ai/solver/tsWorker";

if (isMainThread) {
  void main();
} else {
  const { depth, ms, seed } = workerData as { depth: number; ms: number; seed: number };
  const tree = buildTree(blueprintSpec(depth));
  const set = handSet([]);
  const solver = new Solver({ tree, set, board: [], ranges: [anyHand(set), anyHand(set)], random: randomFrom(seed) });
  solver.run({ until: performance.now() + ms });
  parentPort!.postMessage({ depth, iterations: solver.iterations, nodes: tree.decisions.length, packed: solver.packed() });
}

async function main() {
  const minutes = Number(process.argv[2] ?? 12);
  const workers = Number(process.argv[3] ?? 6);
  // The deepest trees take longest: they go first.
  const queue = [...DEPTHS].reverse();
  const done = new Map<number, Uint8Array>();
  const one = (depth: number) =>
    new Promise<void>((resolve, reject) => {
      const worker = tsWorker(__filename, { depth, ms: minutes * 60_000, seed: 1000 + depth });
      worker.on("message", (m: { iterations: number; nodes: number; packed: Uint8Array }) => {
        done.set(depth, m.packed);
        console.log(`${depth} bb: ${m.iterations} times round, ${m.nodes} decisions, ${m.packed.length} cells`);
        resolve();
      });
      worker.on("error", reject);
    });
  await Promise.all(
    Array.from({ length: workers }, async () => {
      for (let depth = queue.shift(); depth !== undefined; depth = queue.shift()) await one(depth);
    })
  );
  const bytes = Buffer.concat(DEPTHS.map((d) => done.get(d)!));
  const file = brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } });
  writeFileSync(BLUEPRINT_FILE, file);
  console.log(`${BLUEPRINT_FILE}: ${bytes.length} cells, ${file.length} bytes`);
}
