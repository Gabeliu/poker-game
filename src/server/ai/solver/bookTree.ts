/**
 * The betting before the flop with up to eight at the table, as a tree: the
 * game the preflop book (book.ts) is worked out for. Everything is in big
 * blinds, with everyone the same number of them deep. A shorter table is the
 * same tree with the first seats already folded.
 *
 * Seat 0 acts first; 5 has the button, 6 the small blind, 7 the big blind.
 */
export const SEATS = 8;
export const BUTTON = 5, SMALL = 6, BIG = 7;
/** Stack depths it's worked out for. */
export const BOOK_DEPTHS = [10, 16, 25, 40, 65, 100, 180] as const;

export type BookKind = "fold" | "check" | "call" | "raise";
export interface BookMove {
  kind: BookKind;
  /** For a raise: the total it goes to. */
  to: number;
  allIn: boolean;
}

/** A moment in the betting: enough to say what can happen next. */
export interface BookState {
  /** Whose turn it is. -1: the betting's over. */
  player: number;
  /** What each has put in. */
  put: number[];
  /** Everyone who hasn't folded. */
  left: number[];
  /** What there is to match, and how many times it's been raised. */
  bet: number;
  raises: number;
  /** Who put the last raise in (-1: nobody). */
  raiser: number;
  /** In on purpose: raised or called, not only a blind. */
  entered: number[];
  /** Everyone still to answer, a bit for each. */
  toAct: number;
  /** How it got here, in short: "0f1f2r3c…". */
  path: string;
}

export interface BookNode extends BookState {
  moves: BookMove[];
  kids: BookNode[];
  /** Decisions only: place in the tables. */
  index: number;
}

export interface BookTree {
  depth: number;
  root: BookNode;
  decisions: BookNode[];
}

/** How many can be in on purpose once someone calls, by raises so far. (The
 * big blind can always come along for a first raise.) More than that is
 * rare, and nothing much changes. */
const COMPANY = [3, 3, 3, 2, 2];

const round = (x: number) => Math.round(x * 100) / 100;

/** What a raise goes to. `seat` acts, with `callers` in already since the last one. */
export function raiseTo(depth: number, seat: number, raises: number, bet: number, callers: number, raiser: number): number {
  const small = depth <= 30;
  if (raises === 0) {
    if (callers) return round((small ? 3 : seat >= SMALL ? 4.5 : 4) + (callers - 1));
    return seat === SMALL ? (small ? 2.5 : 3) : small ? 2.2 : 2.5;
  }
  // Before whoever raised after the flop: a little more, for the seat.
  const outOfPlace = after(seat) < after(raiser);
  if (raises === 1) return round(bet * (outOfPlace ? (small ? 3 : 4) : small ? 2.6 : 3) + callers * bet);
  return round(bet * (outOfPlace ? 2.4 : 2.2));
}

/** The other opening raise it knows: a big one, so any size in between can
 * be read as a bit of each. */
export const bigOpen = (depth: number, seat: number): number => (depth <= 30 ? 3.6 : seat === SMALL ? 5 : 4.5);

/** First in, there's raising and there's folding. Just calling (from
 * anywhere but the small blind) and the big raise are in the tree because
 * people do them, so there has to be an answer; but they're not what the
 * book itself would do, and it never says to. */
export const isOffbeat = (here: Pick<BookState, "raises" | "entered" | "player">, move: BookMove, next: Pick<BookState, "path">): boolean =>
  here.raises === 0 && here.entered.length === 0 && here.player !== BIG && (move.kind === "call" ? here.player < SMALL : next.path.endsWith("R"));

/** The order they act in once the flop's out: the button last. */
export const after = (seat: number): number => (seat - SMALL + SEATS) % SEATS;

export function bookStart(): BookState {
  const put = Array.from({ length: SEATS }, (_, q) => (q === SMALL ? 0.5 : q === BIG ? 1 : 0));
  return { player: 0, put, left: [0, 1, 2, 3, 4, 5, 6, 7], bet: 1, raises: 0, raiser: -1, entered: [], toAct: 255, path: "" };
}

/** What whoever's turn it is can do, and what each comes to. */
export function bookMoves(depth: number, here: BookState): { move: BookMove; next: BookState }[] {
  const { player: p, put, left, bet, raises, raiser, entered, toAct, path } = here;
  if (p < 0) return [];
  const out: { move: BookMove; next: BookState }[] = [];
  const add = (move: BookMove, change: Partial<BookState>, waiting: number, mark: string) => {
    const next: BookState = { ...here, ...change, toAct: waiting, path: `${path}${p}${mark}` };
    next.player = -1;
    if (next.left.length > 1 && waiting) for (let q = (p + 1) % SEATS; next.player < 0; q = (q + 1) % SEATS) if (waiting & (1 << q)) next.player = q;
    out.push({ move, next });
  };
  const owed = bet - put[p], rest = toAct & ~(1 << p);

  if (owed > 0) add({ kind: "fold", to: 0, allIn: false }, { left: left.filter((q) => q !== p), entered: entered.filter((q) => q !== p) }, rest, "f");
  else add({ kind: "check", to: 0, allIn: false }, {}, rest, "k");

  const joined = entered.includes(p) ? entered : [...entered, p];
  const callers = entered.filter((q) => q !== raiser).length;
  if (owed > 0 && (joined.length <= COMPANY[raises] || (p === BIG && raises === 1 && joined.length <= COMPANY[1] + 1))) {
    add({ kind: "call", to: bet, allIn: bet >= depth }, { put: put.map((x, q) => (q === p ? bet : x)), entered: joined }, rest, "c");
  }

  if (bet < depth && raises < 4) {
    const big = raises === 0 && !callers && p !== BIG ? bigOpen(depth, p) : null;
    const others = left.filter((q) => q !== p).reduce((bits, q) => bits | (1 << q), 0);
    const raise = (to: number) => add({ kind: "raise", to, allIn: to >= depth }, {
      put: put.map((x, q) => (q === p ? to : x)), bet: to, raises: raises + 1, raiser: p, entered: joined,
    }, others, to >= depth ? "a" : to === big ? "R" : "r");
    const to = raiseTo(depth, p, raises, bet, callers, raiser);
    if (raises < 3 && to < depth * 0.42) raise(to);
    if (big && big < depth * 0.42) raise(big);
    raise(depth);
  }
  return out;
}

export function buildBookTree(depth: number): BookTree {
  const decisions: BookNode[] = [];
  const grow = (state: BookState): BookNode => {
    const node: BookNode = { ...state, moves: [], kids: [], index: -1 };
    if (state.player < 0) return node;
    node.index = decisions.length;
    decisions.push(node);
    for (const { move, next } of bookMoves(depth, state)) {
      node.moves.push(move);
      node.kids.push(grow(next));
    }
    return node;
  };
  return { depth, root: grow(bookStart()), decisions };
}
