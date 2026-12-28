import type { LoggedMove } from "../observer";
import { bookNodes } from "./bookPack";
import { BIG, BOOK_DEPTHS, BUTTON, SEATS, SMALL, bookMoves, bookStart, buildBookTree, isOffbeat, type BookKind, type BookMove, type BookState } from "./bookTree";
import { KINDS } from "./cards";
import type { Spot } from "./spot";

/**
 * How to play before the flop with three to eight at the table, and what
 * each move is worth: worked out ahead of time by our own solver at seven
 * stack depths (scripts/train-preflop.ts), read here.
 *
 * A real hand is followed through it seat by seat. A bet of some other size
 * is read as a bit of the size below and a bit of the one above.
 */

export interface Book {
  depth: number;
  /** Where each decision's table starts, by how the betting got there. */
  at: Map<string, number>;
  cells: Uint8Array;
  /** Cells in the depth's part: chances first, then worths, low bytes and
   * then high ones. */
  size: number;
}

let source: (() => Uint8Array | null) | null = null;
let bytes: Uint8Array | null | undefined;
const books = new Map<number, Book>();
let starts: number[] | null = null;

export function bookFrom(read: () => Uint8Array | null): void {
  source = read;
  bytes = undefined;
  starts = null;
  books.clear();
}

const cellsIn = (depth: number): { at: Map<string, number>; size: number } => {
  const at = new Map<string, number>();
  let size = 0;
  for (const node of bookNodes(buildBookTree(depth))) {
    at.set(node.path, size);
    size += node.moves.length * KINDS;
  }
  return { at, size };
};

/** The one worked out nearest this many big blinds. Null without the file. */
export function bookFor(bigBlinds: number): Book | null {
  if (bytes === undefined) bytes = source?.() ?? null;
  if (!bytes) return null;
  const x = Math.log(Math.max(1, bigBlinds));
  const depth = BOOK_DEPTHS.reduce((best, d) => (Math.abs(Math.log(d) - x) < Math.abs(Math.log(best) - x) ? d : best));
  let book = books.get(depth);
  if (book) return book;
  // The file starts with how long each depth's part is.
  if (!starts) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    starts = [BOOK_DEPTHS.length * 4];
    BOOK_DEPTHS.forEach((_, i) => starts!.push(starts![i] + view.getUint32(i * 4, true)));
    if (starts.at(-1) !== bytes.length) throw new Error("book.bin doesn't fit its trees: train it again");
  }
  const i = BOOK_DEPTHS.indexOf(depth), { at, size } = cellsIn(depth);
  const cells = bytes.subarray(starts[i], starts[i + 1]);
  if (cells.length !== size * 3) throw new Error(`book.bin doesn't fit its tree at ${depth} big blinds: train it again`);
  books.set(depth, (book = { depth, at, cells, size }));
  return book;
}

export interface BookPage {
  moves: BookMove[];
  chance: Float32Array[];
  worth: Float32Array[];
  /** Moves it has an answer to, but wouldn't make (see isOffbeat): their
   * chances say who'd be there if someone did. */
  odd: boolean[];
}

/** What the book does at a decision: for each move, how often each of the
 * 169 kinds makes it and what it's worth to them (in big blinds, against
 * folding). Null where it has nothing. */
export function bookPage(book: Book, state: BookState): BookPage | null {
  const start = book.at.get(state.path);
  if (start === undefined) return null;
  const options = bookMoves(book.depth, state), moves = options.map((m) => m.move), { cells, size } = book;
  const chance = moves.map((_, m) => Float32Array.from({ length: KINDS }, (_, k) => cells[start + m * KINDS + k]));
  for (let k = 0; k < KINDS; k++) {
    const sum = chance.reduce((s, c) => s + c[k], 0);
    for (const c of chance) c[k] = sum > 0 ? c[k] / sum : 1 / moves.length;
  }
  const worth = moves.map((_, m) => Float32Array.from({ length: KINDS }, (_, k) => {
    const at = start + m * KINDS + k;
    return (((cells[size + at] | (cells[size * 2 + at] << 8)) << 16) >> 16) / 100;
  }));
  return { moves, chance, worth, odd: options.map((o) => isOffbeat(state, o.move, o.next)) };
}

/** The page as advice: nothing it wouldn't do itself, and none of that worth
 * more than the best of what it would. */
export function advice(page: BookPage): BookPage {
  const { odd } = page;
  if (!odd.includes(true)) return page;
  const chance = page.chance.map((c) => Float32Array.from(c)), worth = page.worth.map((w) => Float32Array.from(w));
  for (let k = 0; k < KINDS; k++) {
    let sum = 0, top = -Infinity;
    odd.forEach((o, m) => { if (!o) { sum += chance[m][k]; top = Math.max(top, worth[m][k]); } });
    const best = odd.findIndex((o, m) => !o && worth[m][k] === top);
    odd.forEach((o, m) => {
      chance[m][k] = o ? 0 : sum > 0 ? chance[m][k] / sum : m === best ? 1 : 0;
      if (o) worth[m][k] = Math.min(worth[m][k], top);
    });
  }
  return { ...page, chance, worth };
}

/** Who sits where in the book: the last of its eight seats, so a shorter
 * table is a full one whose first players have folded. */
export function seatsIn(spot: Spot): Map<string, number> {
  const n = spot.players.length;
  return new Map(spot.players.map((p, i) => [p.id, i === 0 ? SMALL : i === 1 ? BIG : i - 2 + SEATS - n]));
}

export interface BookStep {
  index: number;
  move: LoggedMove;
  state: BookState;
  /** What each kind does there, for a move the book knows: how likely each
   * is to have made this one. */
  chance: Float32Array | null;
}

export interface BookWalk {
  book: Book;
  steps: BookStep[];
  /** Where it's got to. */
  state: BookState;
  seats: Map<string, number>;
  /** Everything could be followed as it happened. False: something (a third
   * caller, an odd size) had to be read as the nearest thing to it. */
  faithful: boolean;
}

/** Whoever can win or lose the most with this player: how deep it is. */
export function depthOf(spot: Spot, id = spot.me): number {
  const mine = spot.players.find((p) => p.id === id)!.chips;
  const most = Math.max(...spot.players.filter((p) => p.id !== id).map((p) => p.chips));
  return Math.min(mine, most) / spot.bigBlind;
}

/** Follows the betting before the flop, as far as it goes. Null without the
 * book, one against one, or when it can't be followed. */
export function walkBook(spot: Spot): BookWalk | null {
  if (spot.players.length < 3 || spot.players.length > SEATS) return null;
  const book = bookFor(depthOf(spot));
  if (!book) return null;
  // Oversized opens have a page of their own, but only for the first answer.
  return follow(spot, book, true) ?? follow(spot, book, false);
}

function follow(spot: Spot, book: Book, bigOpens: boolean): BookWalk | null {
  const seats = seatsIn(spot), bb = spot.bigBlind;
  let state = bookStart();
  for (let q = 0; q < SEATS - spot.players.length; q++) state = bookMoves(book.depth, state)[0].next;
  const steps: BookStep[] = [];
  let faithful = true, realBet = bb;
  const log = spot.log.filter((m) => m.street === 0);
  for (const [i, move] of log.entries()) {
    const index = spot.log.indexOf(move);
    if (state.player !== seats.get(move.player)) return null;
    const options = bookMoves(book.depth, state), page = bookPage(book, state);
    const read = readBook(options.map((o) => o.move), move, move.to / bb, realBet / bb, state.bet, book.depth);
    if (!read) {
      // No room for one more caller: the book has them out of it.
      if (move.kind !== "call") return null;
      faithful = false;
      steps.push({ index, move, state, chance: null });
      state = options.find((o) => o.move.kind === "fold")!.next;
      continue;
    }
    if (!read.close) faithful = false;
    const chance = page && Float32Array.from({ length: KINDS }, (_, k) => read.shares.reduce((sum, s) => sum + s.share * page.chance[s.move][k], 0));
    steps.push({ index, move, state, chance });
    let at = read.shares.reduce((best, s) => (s.share > best.share ? s : best)).move;
    const next = options[at].next;
    if (next.path.endsWith("R") && (!bigOpens || !book.at.has(next.path) || log.slice(i + 1).some((m) => m.kind !== "fold"))) {
      at = options.findIndex((o) => o.move.kind === "raise");
      faithful = faithful && move.to / bb < 3.5;
    }
    state = options[at].next;
    if (move.kind === "raise") realBet = move.to;
  }
  if (!spot.board.length && state.player !== seats.get(spot.me)) return null;
  return { book, steps, state, seats, faithful };
}

/** What the book would do with one hand here, in the table's chips. Null
 * where it has nothing (another caller than it knows, one against one). */
export function byTheBook(spot: Spot, kind: number): { kind: BookKind; to: number; allIn: boolean; share: number; ev: number }[] | null {
  const walk = walkBook(spot), page = walk && bookPage(walk.book, walk.state);
  if (!walk || !page) return null;
  const { moves, chance, worth } = advice(page), bet = Math.max(spot.bigBlind, ...spot.log.map((m) => m.to));
  return moves.map((m, i) => ({ kind: m.kind, to: m.kind !== "raise" ? 0 : m.allIn ? Infinity : (m.to / walk.state.bet) * bet, allIn: m.allIn, share: chance[i][kind], ev: worth[i][kind] * spot.bigBlind }));
}

/** Which of the book's moves a real one is, and how much of each. `close`:
 * near enough to call it the same. */
function readBook(moves: BookMove[], real: { kind: BookKind; allIn: boolean }, to: number, realBet: number, bet: number, depth: number): { shares: { move: number; share: number }[]; close: boolean } | null {
  if (real.kind !== "raise") {
    const move = moves.findIndex((m) => m.kind === real.kind);
    if (move >= 0) return { shares: [{ move, share: 1 }], close: true };
    // A call the book has as a check, and so on.
    const other = real.kind === "check" ? moves.findIndex((m) => m.kind === "call") : -1;
    return other >= 0 ? { shares: [{ move: other, share: 1 }], close: false } : null;
  }
  const raises = moves.flatMap((m, move) => (m.kind === "raise" ? [{ move, x: Math.log(m.to / bet), allIn: m.allIn }] : []));
  if (!raises.length) {
    // All in already, by its reckoning: going along is all that's left.
    const call = moves.findIndex((m) => m.kind === "call");
    return call >= 0 ? { shares: [{ move: call, share: 1 }], close: false } : null;
  }
  const all = raises.find((r) => r.allIn);
  if (all && (to >= depth * 0.85 || (real.allIn && to >= depth * 0.6))) return { shares: [{ move: all.move, share: 1 }], close: true };
  const x = Math.log(to / realBet);
  const above = raises.find((r) => r.x >= x), below = raises.findLast((r) => r.x <= x);
  if (!below) return { shares: [{ move: above!.move, share: 1 }], close: above!.x - x < 0.45 };
  if (!above || above === below) return { shares: [{ move: below.move, share: 1 }], close: true };
  const share = (above.x - x) / (above.x - below.x);
  const near = share > 0.85 ? below : share < 0.15 ? above : null;
  if (near) return { shares: [{ move: near.move, share: 1 }], close: true };
  return { shares: [{ move: below.move, share }, { move: above.move, share: 1 - share }], close: !above.allIn };
}

/** Where a book seat is, in words the table uses. */
export type Place = "sb" | "bb" | "utg" | "ep" | "mp" | "hj" | "co" | "btn";
export const placeOf = (seat: number, players: number): Place =>
  seat === SMALL ? "sb" : seat === BIG ? "bb" : seat === BUTTON ? "btn" : seat === BUTTON - 1 ? "co" : seat === BUTTON - 2 ? "hj" : seat === SEATS - players ? "utg" : seat <= 1 ? "ep" : "mp";
