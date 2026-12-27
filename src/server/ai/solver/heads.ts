import { DEPTHS, blueprints, type Blueprint } from "./blueprint";
import { KINDS } from "./cards";
import type { TreeNode } from "./tree";

/**
 * What each move before the flop is worth one against one, played on to the
 * river the way the blueprint does: worked out ahead of time over a couple
 * of thousand flops (scripts/train-heads.ts), because a flop's worth of
 * chance is far too much of it to say anything on the spot.
 */

/** The decisions before the flop, in the blueprint's own order. */
export const openings = (bp: Pick<Blueprint, "tree">): TreeNode[] => bp.tree.decisions.filter((d) => d.street === 0);

let source: (() => Uint8Array | null) | null = null;
let tables: Map<number, { at: Map<number, number>; worth: Int16Array }> | null = null;

export function headsFrom(read: () => Uint8Array | null): void {
  source = read;
  tables = null;
}

/** For each of a decision's moves, what it's worth to each of the 169
 * kinds: big blinds, against folding. Null without the file. */
export function headsWorth(bp: Blueprint, node: TreeNode): Float32Array[] | null {
  if (!tables) {
    const bytes = source?.();
    tables = new Map();
    if (!bytes) return null;
    let from = 0;
    for (const each of blueprints()) {
      const at = new Map<number, number>();
      let size = 0;
      for (const d of openings(each)) {
        at.set(d.index, size);
        size += d.moves.length * KINDS;
      }
      const worth = Int16Array.from({ length: size }, (_, i) => ((bytes[from + i] | (bytes[from + size + i] << 8)) << 16) >> 16);
      tables.set(each.depth, { at, worth });
      from += size * 2;
    }
    if (from !== bytes.length) throw new Error("heads.bin doesn't fit the blueprint: work it out again");
  }
  const table = tables.get(bp.depth), start = table?.at.get(node.index);
  if (!table || start === undefined) return null;
  return node.moves.map((_, m) => Float32Array.from(table.worth.subarray(start + m * KINDS, start + (m + 1) * KINDS), (v) => v / 100));
}

export { DEPTHS };
