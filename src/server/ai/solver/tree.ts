/**
 * The game two players have left: every way the betting could go, as a tree
 * with a handful of bet sizes at each step. Player 0 has the button: first
 * to act before the flop, last after it.
 *
 * Amounts are chips put in since the root. The pot already there is shared
 * by whoever wins, so what happened before the root is only ever its size.
 */

export type Seat = 0 | 1;
export type MoveKind = "fold" | "check" | "call" | "raise";

export interface Move {
  kind: MoveKind;
  /** For a bet or raise: the street's total it goes to. */
  to: number;
  allIn: boolean;
}

export const DECISION = 0, FOLDED = 1, SHOWDOWN = 2, DEAL = 3;

export interface TreeNode {
  type: number;
  /** 0 before the flop … 3 the river. For a deal, the street it opens. */
  street: number;
  /** Who acts, or who folded. */
  player: Seat;
  /** Chips each has put in since the root. */
  in0: number;
  in1: number;
  /** Chips each has in on this street. */
  bet0: number;
  bet1: number;
  moves: Move[];
  kids: TreeNode[];
  /** Decisions only: its place in the strategy tables. */
  index: number;
}

/** Bet sizes as shares of the pot, for each street. */
export interface Sizes {
  bet: readonly number[];
  raise: readonly number[];
  /** Bets and raises allowed on the street. */
  most: number;
  /** All in is always one of the choices once what's left is at most this
   * many pots. */
  shoveUnder: number;
}

export interface TreeSpec {
  /** The street the root is on. */
  street: number;
  /** Chips in the middle that belong to neither any more. */
  pot: number;
  /** What the shorter of the two can still put in from the root on
   * (blinds and bets already in on this street included). */
  stack: number;
  /** Already in on this street (the blinds). */
  bets: [number, number];
  first: Seat;
  bigBlind: number;
  sizes: Record<number, Sizes>;
  /** Raise sizes before the flop, as street totals: replaces `sizes[0]`. */
  preflop?: (toMatch: number, raises: number, limped: boolean) => number[];
  /** What has actually happened on the root's street so far: these moves are
   * in the tree whatever `sizes` says, so nothing has to be rounded to the
   * nearest size. */
  path?: readonly Move[];
  /** Sizes to try at the decision the path leads to, instead of `sizes`
   * (shares of the pot), and street totals that have to be among them. */
  here?: { bet: readonly number[]; raise: readonly number[]; also?: readonly number[] };
  /** No betting after this street: the rest of the board is dealt out and
   * the better hand wins. For a quick answer before the flop. */
  checkdown?: boolean;
}

/** A bet that would leave less than this share of the stack behind is all in. */
const NEARLY_ALL = 0.72;

export interface Tree {
  root: TreeNode;
  /** Decisions, in the order of `index`. */
  decisions: TreeNode[];
  spec: TreeSpec;
  /** The nodes `path` goes through, the root first and the node it reaches last. */
  path: TreeNode[];
}

export function buildTree(spec: TreeSpec): Tree {
  const decisions: TreeNode[] = [];
  const pathNodes: TreeNode[] = [];
  const { stack, bigBlind } = spec;

  const leaf = (type: number, street: number, player: Seat, in0: number, in1: number): TreeNode => ({
    type, street, player, in0, in1, bet0: 0, bet1: 0, moves: [], kids: [], index: -1,
  });

  const closed = (street: number, in0: number, in1: number): TreeNode => {
    if (street === 3 || spec.checkdown || Math.min(in0, in1) >= stack - 1e-6) return leaf(SHOWDOWN, street, 0, in0, in1);
    const deal = leaf(DEAL, street + 1, 0, in0, in1);
    // After the flop the player without the button acts first.
    deal.kids = [decide(street + 1, 1, in0, in1, 0, 0, 0, false, 0, null)];
    return deal;
  };

  /** `raises`: bets so far this street; `checked`: the other has checked
   * (or limped, before the flop). `lastRaise`: the size a raise must beat. */
  function decide(
    street: number, player: Seat, in0: number, in1: number, bet0: number, bet1: number,
    raises: number, checked: boolean, lastRaise: number, path: readonly Move[] | null
  ): TreeNode {
    const node: TreeNode = { type: DECISION, street, player, in0, in1, bet0, bet1, moves: [], kids: [], index: decisions.length };
    decisions.push(node);
    if (path) pathNodes.push(node);
    const mine = player ? bet1 : bet0;
    const theirs = player ? bet0 : bet1;
    const mineIn = player ? in1 : in0;
    const owed = theirs - mine;
    // The street total at which this player is all in.
    const ceiling = mine + (stack - mineIn);
    const pot = spec.pot + in0 + in1;
    const last = path !== null && !path.length, here = last ? spec.here : undefined;
    const sizes = here ? { ...spec.sizes[street], ...here, most: Math.max(spec.sizes[street].most, raises + 1) } : spec.sizes[street];

    const moves: Move[] = owed > 0 ? [{ kind: "fold", to: 0, allIn: false }, { kind: "call", to: theirs, allIn: theirs >= ceiling - 1e-6 }] : [{ kind: "check", to: 0, allIn: false }];
    const canRaise = ceiling > theirs + 1e-6 && (owed <= 0 || theirs < ceiling);
    if (canRaise) {
      const tos: number[] = [];
      const least = theirs + Math.max(lastRaise, bigBlind);
      const base = theirs;
      if (street === 0 && spec.preflop) {
        tos.push(...spec.preflop(theirs, raises, checked));
      } else if (sizes && raises < sizes.most) {
        for (const f of raises === 0 ? sizes.bet : sizes.raise) tos.push(base + f * (pot + owed));
      }
      const list = tos.map((to) => Math.max(to, least)).map((to) => (to >= ceiling * NEARLY_ALL + mine * (1 - NEARLY_ALL) ? ceiling : to));
      if (sizes && ceiling - theirs <= sizes.shoveUnder * (pot + owed) && raises <= sizes.most) list.push(ceiling);
      const reals = [...(path?.[0]?.kind === "raise" ? [path[0].to] : []), ...(here?.also ?? [])].map((to) => Math.min(to, ceiling));
      const sorted = [...new Set(list.map((to) => Math.round(to * 100) / 100))].sort((x, y) => x - y);
      // Two sizes a hair apart are one.
      const kept = sorted.filter((to, i) => i === 0 || to >= ceiling || to > sorted[i - 1] * 1.12);
      for (const real of reals) {
        // The one they really made stands in for its nearest neighbour.
        const near = kept.findIndex((to) => Math.abs(to - real) <= real * 0.18 && (to < ceiling || real >= ceiling));
        if (near >= 0) kept[near] = real;
        else kept.push(real);
        kept.sort((x, y) => x - y);
      }
      for (const to of kept) moves.push({ kind: "raise", to, allIn: to >= ceiling - 1e-6 });
    }

    for (const move of moves) {
      const taken = path?.length && sameMove(path[0], move, ceiling) ? path.slice(1) : null;
      let kid: TreeNode;
      if (move.kind === "fold") kid = leaf(FOLDED, street, player, in0, in1);
      else if (move.kind === "check") {
        // The big blind checks its option; or the second check.
        kid = checked || (street === 0 && player === 1)
          ? closed(street, in0, in1)
          : decide(street, (1 - player) as Seat, in0, in1, bet0, bet1, raises, true, lastRaise, taken);
      } else if (move.kind === "call") {
        const put = Math.min(owed, stack - mineIn);
        const next0 = player ? in0 : in0 + put;
        const next1 = player ? in1 + put : in1;
        // Limping in leaves the big blind its option.
        const limp = street === 0 && player === 0 && raises === 0 && put < stack - mineIn;
        kid = limp
          ? decide(0, 1, next0, next1, bet0 + put, bet1, 0, true, lastRaise, taken)
          : closed(street, next0, next1);
      } else {
        const put = move.to - mine;
        const next0 = player ? in0 : in0 + put;
        const next1 = player ? in1 + put : in1;
        kid = decide(
          street, (1 - player) as Seat, next0, next1, player ? bet0 : move.to, player ? move.to : bet1,
          raises + 1, false, Math.max(lastRaise, move.to - theirs), taken
        );
      }
      node.moves.push(move);
      node.kids.push(kid);
    }
    return node;
  }

  const root = decide(spec.street, spec.first, spec.bets[0], spec.bets[1], spec.bets[0], spec.bets[1], 0, false, spec.street === 0 ? bigBlind : 0, spec.path ?? []);
  return { root, decisions, spec, path: pathNodes };
}

function sameMove(real: Move, move: Move, ceiling: number): boolean {
  if (real.kind !== move.kind) return false;
  return real.kind !== "raise" || Math.abs(Math.min(real.to, ceiling) - move.to) < 0.02;
}
