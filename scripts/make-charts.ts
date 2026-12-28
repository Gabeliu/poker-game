/**
 * Writes src/lib/academyCharts.ts: which hands the preflop book raises when
 * first to act, for each size of table and stack the Academy offers (one
 * against one: which it plays at all, since there calling is part of it).
 * The Academy's front page has it on the wall.
 *
 *   npx tsx scripts/make-charts.ts
 */
import { writeFileSync } from "node:fs";
import { ACADEMY_STACKS } from "../src/lib/academy";
import { advice, bookFor, bookPage } from "../src/server/ai/solver/book";
import { SEATS, bookMoves, bookStart } from "../src/server/ai/solver/bookTree";
import { KINDS } from "../src/server/ai/solver/cards";
import { Coach } from "../src/server/ai/solver/coach";
import "../src/server/ai/solver/files";
import type { Spot } from "../src/server/ai/solver/spot";

/** What the coach goes by one against one: every kind of hand at once. */
type HeadsUp = { headsUp(spot: Spot, kind: number): { moves: { kind: string }[]; chance: Float32Array[] } };

function opening(players: number, stack: number): string {
  let page: { moves: { kind: string }[]; chance: Float32Array[] };
  if (players > 2) {
    const book = bookFor(stack)!;
    let state = bookStart();
    for (let i = 0; i < SEATS - players; i++) state = bookMoves(book.depth, state)[0].next;
    page = advice(bookPage(book, state)!);
  } else {
    const chips = stack * 100;
    page = (new Coach() as unknown as HeadsUp).headsUp({
      table: "chart", hand: 1, me: "a", hole: [51, 50], board: [], bigBlind: 100, players: [{ id: "a", chips, blind: 50 }, { id: "b", chips, blind: 100 }],
      log: [], reads: {}, pot: 150, toCall: 50, minRaise: 200, maxRaise: chips,
    }, 0);
  }
  const raise = Array.from({ length: KINDS }, (_, k) => page.moves.reduce((sum, m, i) => sum + (m.kind === "raise" || (players === 2 && m.kind === "call") ? page.chance[i][k] : 0), 0));
  return raise.map((x) => Math.round(x * 9)).join("");
}

const rows = [2, 3, 4, 5, 6, 7, 8].map((n) => `  ${n}: {\n${ACADEMY_STACKS.map((s) => `    ${s}: "${opening(n, s)}",`).join("\n")}\n  },`);
writeFileSync("src/lib/academyCharts.ts", `/** Hands the preflop book raises when first to act (plays at all, one
 * against one): by players at the table and
 * big blinds behind, a digit (0 never to 9 always) for each of the 169 kinds,
 * aces first and suited ones above the diagonal. Made by scripts/make-charts.ts. */
export const OPENING: Record<number, Record<number, string>> = {
${rows.join("\n")}
};

/** How much of all hands that comes to. */
export function openingShare(chart: string): number {
  let sum = 0;
  for (let i = 0; i < 169; i++) sum += Number(chart[i]) * (i % 14 === 0 ? 6 : i % 13 > Math.floor(i / 13) ? 4 : 12);
  return sum / 9 / 1326;
}
`);
