import { KINDS } from "./cards";
import type { BookNode, BookTree } from "./bookTree";

/** Which of the tree's decisions the book keeps, and how they're written
 * down (scripts/train-preflop.ts writes, book.ts reads). */

/** The decisions a person really faces: first in, or after a limper or two;
 * a raise, perhaps with someone along already; a re-raise of their own
 * raise, or of someone else's; and the last word after that. Behind odder
 * bets (an oversized raise, a shove) only the first answer to it. */
export function bookNodes(tree: BookTree): BookNode[] {
  return tree.decisions.filter((n) => {
    const others = n.entered.filter((q) => q !== n.player).length, mine = n.entered.includes(n.player);
    const big = n.path.includes("R"), shoved = n.path.includes("a");
    // Someone came in and has gone again.
    const cameAndWent = Array.from({ length: 8 }, (_, q) => q).some((q) => q !== n.player && !n.entered.includes(q) && new RegExp(`${q}[cr]`, "i").test(n.path));
    if (cameAndWent) return false;
    if (n.raises === 0) return others <= 2;
    if (big) return n.raises === 1 && others === 1 && !mine;
    if (n.raises === 1) return shoved ? others === 1 : others <= 2 && !(mine && others > 1);
    if (n.raises === 2) return mine ? others === 1 : others === 2 && !shoved && !/c/.test(n.path);
    return n.raises === 3 && others === 1 && mine;
  });
}

/** Chances in a byte; worth in two, hundredths of a big blind. */
export function packBook(tree: BookTree, found: Map<BookNode, { chance: Float32Array; worth: Float32Array }>): Uint8Array {
  const nodes = bookNodes(tree), cells = nodes.reduce((sum, n) => sum + n.moves.length * KINDS, 0);
  const out = new Uint8Array(cells * 3);
  let at = 0;
  for (const node of nodes) {
    const kept = found.get(node);
    for (let i = 0; i < node.moves.length * KINDS; i++, at++) {
      const v = Math.max(-32_000, Math.min(32_000, Math.round((kept?.worth[i] ?? 0) * 100)));
      out[at] = Math.round((kept?.chance[i] ?? 0) * 255);
      out[cells + at] = v & 255;
      out[cells * 2 + at] = (v >> 8) & 255;
    }
  }
  return out;
}
