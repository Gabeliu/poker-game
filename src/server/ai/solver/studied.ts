import type { LoggedMove } from "../observer";
import { blueprintFor, chances, readMove, type Blueprint } from "./blueprint";
import { KIND, boardBuckets, comboOf, handSet, rankHands, riverBuckets, type HandSet } from "./cards";
import type { Spot } from "./spot";
import { DEAL, DECISION, type MoveKind, type Seat, type TreeNode } from "./tree";

/**
 * Following a heads-up hand through the strategy worked out ahead of time
 * (blueprint.ts): real bets read as the nearest ones it knows. Quick enough
 * to do while a table waits.
 */

export interface StudiedStep {
  index: number;
  move: LoggedMove;
  node: TreeNode;
  /** Which of the node's moves it's read as, and how much of each. */
  shares: { move: number; share: number }[];
}

export interface StudiedWalk {
  bp: Blueprint;
  /** Where the hand is now. Null when it went somewhere the blueprint
   * doesn't go. */
  node: TreeNode | null;
  steps: StudiedStep[];
  /** What each has in on the street being played, in the table's chips:
   * [the button, the big blind]. */
  real: [number, number];
}

/** Heads up, the button is 0. */
export const seatOf = (spot: Spot, id: string): Seat => (spot.players[1].id === id ? 0 : 1);

/** Follows the betting as far as `street`. */
export function walkStudied(spot: Spot, street: number): StudiedWalk | null {
  const [big, button] = spot.players;
  const stack = Math.min(big.chips, button.chips);
  const bp = blueprintFor(stack / spot.bigBlind);
  if (!bp) return null;
  const real: [number, number] = [Math.min(button.blind, stack), Math.min(big.blind, stack)];
  const put: [number, number] = [...real];
  let at = 0;
  let node: TreeNode | null = bp.tree.root;
  const steps: StudiedStep[] = [];
  const lost = (): StudiedWalk => ({ bp, node: null, steps, real });
  const onTo = (s: number) => {
    while (at < s) {
      at++;
      real[0] = real[1] = 0;
      if (node?.type === DEAL) node = node.kids[0];
      else if (node?.type === DECISION) node = null;
    }
  };
  for (const [index, move] of spot.log.entries()) {
    if (move.street > street) break;
    onTo(move.street);
    if (!node || node.type !== DECISION) return lost();
    const here: TreeNode = node;
    const seat = seatOf(spot, move.player);
    const mine = seat ? here.bet1 : here.bet0, theirs = seat ? here.bet0 : here.bet1;
    const owed = Math.max(0, theirs - mine), pot = here.in0 + here.in1;
    const left = stack - put[seat] + real[seat];
    const goesAll = move.kind === "raise" && Math.min(move.to, left) >= left * 0.98;
    const size = (to: number) => (to - theirs) / (pot + owed);
    const ready = here.moves.findIndex((x) => x.kind === "raise" && x.allIn);
    let shares: { move: number; share: number }[];
    if (goesAll && ready >= 0) shares = [{ move: ready, share: 1 }];
    else {
      const to = move.kind !== "raise" ? 0
        : move.street === 0 ? theirs * (Math.min(move.to, left) / Math.max(1, real[1 - seat]))
        : theirs + ((Math.min(move.to, left) - real[1 - seat]) / Math.max(1, put[0] + put[1] + Math.max(0, real[1 - seat] - real[seat]))) * (pot + owed);
      const sizes = here.moves.flatMap((x) => (x.kind === "raise" ? [size(x.to)] : []));
      if (move.kind === "raise" && (!sizes.length || size(to) > Math.max(...sizes) * 1.9 + 0.35)) return lost();
      shares = readMove(here, { kind: move.kind, to, allIn: goesAll }, size);
    }
    if (!shares.length) return lost();
    steps.push({ index, move, node: here, shares });
    if (move.kind === "raise" || move.kind === "call") {
      const to = Math.min(move.to, left);
      put[seat] += to - real[seat];
      real[seat] = to;
    }
    node = here.kids[shares.reduce((best, s) => (s.share > best.share ? s : best)).move];
  }
  onTo(street);
  return { bp, node: node?.type === DECISION ? node : null, steps, real };
}

const everything = new Map<string, { set: HandSet; bucket: Uint8Array }>();
/** Which group a hand is in on a board, the way the blueprint was trained. */
export function groupOf(board: readonly number[], combo: number): number {
  if (!board.length) return KIND[combo];
  const key = board.join(",");
  let found = everything.get(key);
  if (!found) {
    const set = handSet(board);
    const bucket = board.length === 5 ? riverBuckets(rankHands(set, board), set.n) : boardBuckets(set, board, board.length === 3 ? 48 : 16).bucket;
    if (everything.size > 40) everything.clear();
    everything.set(key, (found = { set, bucket }));
  }
  return found.bucket[found.set.at[combo]];
}

/** What the blueprint would do here with these cards, with its bets in the
 * table's chips. Null where it doesn't go. */
export function studiedMoves(spot: Spot): { kind: MoveKind; to: number; allIn: boolean; share: number }[] | null {
  if (spot.players.length !== 2 || spot.hole.length !== 2) return null;
  const street = spot.board.length ? spot.board.length - 2 : 0;
  const walk = walkStudied(spot, street);
  if (!walk?.node || walk.node.player !== seatOf(spot, spot.me)) return null;
  const { node, real, bp } = walk, seat = node.player;
  const c = chances(bp, node, groupOf(spot.board, comboOf(spot.hole[0], spot.hole[1])));
  const theirs = seat ? node.bet0 : node.bet1, mine = seat ? node.bet1 : node.bet0;
  const potOwed = node.in0 + node.in1 + Math.max(0, theirs - mine);
  return node.moves.map((m, i) => ({
    kind: m.kind, allIn: m.allIn, share: c[i],
    to: m.kind !== "raise" ? 0
      : m.allIn ? Infinity
      : street === 0 ? real[1 - seat] * (m.to / theirs)
      : real[1 - seat] + ((m.to - theirs) / potOwed) * (spot.pot + spot.toCall),
  }));
}

/** How often the blueprint would fold, check or call, and raise here with
 * these cards. Null where it doesn't go. */
export function studiedShares(spot: Spot): Partial<Record<MoveKind, number>> | null {
  const moves = studiedMoves(spot);
  if (!moves) return null;
  const out: Partial<Record<MoveKind, number>> = {};
  for (const m of moves) out[m.kind] = (out[m.kind] ?? 0) + m.share;
  return out;
}
