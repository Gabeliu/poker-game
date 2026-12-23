import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { brotliDecompressSync } from "node:zlib";
import { DRAW_BUCKETS, KINDS, RIVER_BUCKETS } from "./cards";
import { DECISION, buildTree, type Move, type Seat, type Sizes, type Tree, type TreeNode, type TreeSpec } from "./tree";

/**
 * The strategy worked out ahead of time: whole hands, one against one, from
 * the blinds to the river, solved by our own solver (scripts/train-blueprint.ts)
 * at ten stack depths with a bet size or two at each step. It's what decides
 * before the flop, where a solve on the spot would take minutes; what says
 * which hands get as far as a flop; and what's played if a solve can't be
 * had in time. No outside charts or data went into it.
 */

/** Everything's in hundredths of a big blind here. */
export const BB = 100;
/** Stack depths, in big blinds. */
export const DEPTHS = [4, 7, 10, 14, 20, 30, 45, 70, 110, 170] as const;

const LATER: Record<number, Sizes> = {
  1: { bet: [0.5], raise: [0.9], most: 2, shoveUnder: 1.3 },
  2: { bet: [0.75], raise: [0.9], most: 2, shoveUnder: 1.3 },
  3: { bet: [0.75], raise: [0.9], most: 2, shoveUnder: 1.5 },
};

export function blueprintSpec(depth: number): TreeSpec {
  const open = (depth <= 17 ? 2 : depth <= 35 ? 2.2 : 2.5) * BB;
  const overLimp = (depth <= 17 ? 2.5 : 3.5) * BB;
  const again = depth <= 35 ? 2.7 : 3.4;
  return {
    street: 0,
    pot: 0,
    stack: depth * BB,
    bets: [BB / 2, BB],
    first: 0,
    bigBlind: BB,
    sizes: { ...LATER, 0: { bet: [], raise: [], most: 4, shoveUnder: 10 } },
    preflop: (toMatch, raises, limped) =>
      raises === 0 ? [limped ? overLimp : open] : raises === 1 ? [toMatch * again] : raises === 2 ? [toMatch * 2.25] : [],
  };
}

/** Hands (before the flop) or groups of them, on each street. */
export const rowsOn = (street: number) => (street === 0 ? KINDS : street === 3 ? RIVER_BUCKETS : DRAW_BUCKETS);

export interface Blueprint {
  depth: number;
  tree: Tree;
  /** One byte a cell: moves × rows for each decision, one after another. */
  cells: Uint8Array;
  start: Uint32Array;
}

export const BLUEPRINT_FILE = path.join(process.cwd(), "src/server/ai/solver/blueprint.bin");

export function sizeOf(tree: Tree): number {
  return tree.decisions.reduce((sum, d) => sum + rowsOn(d.street) * d.moves.length, 0);
}

let loaded: Blueprint[] | null = null;
/** All ten, read once. Empty if the file isn't there (it's then all solved
 * on the spot, and before the flop by hand strength). */
export function blueprints(): Blueprint[] {
  if (loaded) return loaded;
  if (!existsSync(BLUEPRINT_FILE)) return (loaded = []);
  const bytes = new Uint8Array(brotliDecompressSync(readFileSync(BLUEPRINT_FILE)));
  let at = 0;
  loaded = DEPTHS.map((depth) => {
    const tree = buildTree(blueprintSpec(depth));
    const start = new Uint32Array(tree.decisions.length + 1);
    tree.decisions.forEach((d, i) => { start[i + 1] = start[i] + rowsOn(d.street) * d.moves.length; });
    const cells = bytes.subarray(at, (at += start[tree.decisions.length]));
    return { depth, tree, cells, start };
  });
  if (at !== bytes.length) throw new Error("blueprint.bin doesn't fit its trees: train it again");
  return loaded;
}

/** The one trained nearest this many big blinds. */
export function blueprintFor(bigBlinds: number): Blueprint | null {
  const all = blueprints();
  if (!all.length) return null;
  const x = Math.log(Math.max(1, bigBlinds));
  return all.reduce((best, b) => (Math.abs(Math.log(b.depth) - x) < Math.abs(Math.log(best.depth) - x) ? b : best));
}

/** How often a hand in this row makes each move. */
export function chances(bp: Blueprint, node: TreeNode, row: number): number[] {
  const rows = rowsOn(node.street), at = bp.start[node.index];
  const raw = node.moves.map((_, m) => bp.cells[at + m * rows + row]);
  const sum = raw.reduce((x, y) => x + y, 0);
  return raw.map((v) => (sum > 0 ? v / sum : 1 / raw.length));
}

/**
 * Finds the moves in the tree a real one falls between, and how much of
 * each it is: a bet of some other size is read as a bit of the size below
 * and a bit of the size above (the pseudo-harmonic mapping, Ganzfried &
 * Sandholm 2013, which can't be gamed much by odd sizes). `size` turns a
 * street total into a share of the pot.
 */
export function readMove(node: TreeNode, real: Move, size: (to: number) => number): { move: number; share: number }[] {
  if (node.type !== DECISION) return [];
  if (real.kind !== "raise") {
    const move = node.moves.findIndex((m) => m.kind === real.kind);
    if (move >= 0) return [{ move, share: 1 }];
    // A free check read where the tree owes something, or the other way round.
    const passive = node.moves.findIndex((m) => m.kind === "check" || m.kind === "call");
    return passive >= 0 ? [{ move: passive, share: 1 }] : [];
  }
  const raises = node.moves.flatMap((m, move) => (m.kind === "raise" ? [{ move, x: size(m.to) }] : [])).sort((a, b) => a.x - b.x);
  if (!raises.length) {
    // Nobody can raise there any more: the nearest thing is going along.
    const passive = node.moves.findIndex((m) => m.kind === "call" || m.kind === "check");
    return passive >= 0 ? [{ move: passive, share: 1 }] : [];
  }
  const x = size(real.to);
  const above = raises.find((r) => r.x >= x);
  const below = raises.findLast((r) => r.x <= x);
  if (!above) return [{ move: raises.at(-1)!.move, share: 1 }];
  if (!below || above === below) return [{ move: above.move, share: 1 }];
  const share = ((above.x - x) * (1 + below.x)) / ((above.x - below.x) * (1 + x));
  return [{ move: below.move, share }, { move: above.move, share: 1 - share }];
}

export type { Seat };
