import { categoryOf, rankOfCode, scoreCodes, suitOfCode } from "../fastEval";
import { CARD_A, CARD_B, COMBOS, handSet, rankHands } from "./cards";
import type { Weights } from "./ranges";

/**
 * What can be read straight off the cards: how good a hand is on a board,
 * what it's drawing to and how likely that is to come, what kind of board
 * it is, and what a range of hands comes to on it. Everything about our own
 * cards here is counted out card by card, so it's exact.
 */

const seven = new Uint8Array(7);
function scoreOf(hole: readonly number[], board: readonly number[]): number {
  hole.forEach((c, i) => { seven[i] = c; });
  board.forEach((c, i) => { seven[hole.length + i] = c; });
  return scoreCodes(seven, hole.length + board.length);
}

// ------------------------------------------------------------------ a hand

/** Kinds of hand, best first. `two` is two pair or better, with one of our
 * own cards in it. */
export const HAND_CLASSES = ["two", "top", "pair", "draw", "air"] as const;
export type HandClass = (typeof HAND_CLASSES)[number];
/** Before the flop. */
export const START_CLASSES = ["bigPair", "smallPair", "bigCards", "suitedAce", "suited", "rest"] as const;
export type StartClass = (typeof START_CLASSES)[number];

export function startClass(hole: readonly number[]): StartClass {
  const [hi, lo] = hole.map(rankOfCode).sort((x, y) => y - x), suited = suitOfCode(hole[0]) === suitOfCode(hole[1]);
  if (hi === lo) return hi >= 8 ? "bigPair" : "smallPair";
  if (lo >= 8) return "bigCards";
  if (suited && hi === 12) return "suitedAce";
  return suited ? "suited" : "rest";
}

/** Four to a flush with one of ours, or a straight one card away; `outs`
 * counts the cards that make either. Nothing once the river's out. */
export function drawOf(hole: readonly number[], board: readonly number[]): { flush: boolean; straight: "open" | "gutshot" | null; outs: number } {
  const none = { flush: false, straight: null, outs: 0 };
  if (board.length < 3 || board.length > 4) return none;
  const held = [...hole, ...board];
  if (categoryOf(scoreOf(hole, board)) >= 4) return none;
  const flush = [0, 1, 2, 3].some((s) => held.filter((c) => suitOfCode(c) === s).length === 4 && hole.some((c) => suitOfCode(c) === s));
  const mask = held.reduce((m, c) => m | (1 << rankOfCode(c)), 0), shared = board.reduce((m, c) => m | (1 << rankOfCode(c)), 0);
  const made = (m: number) => { for (let h = 12; h >= 4; h--) if (((m >> (h - 4)) & 31) === 31) return h; return (m & 0x100f) === 0x100f ? 3 : -1; };
  let ranks = 0, outs = 0;
  for (let r = 0; r < 13; r++) if (!(mask & (1 << r)) && made(mask | (1 << r)) > made(shared | (1 << r))) ranks++;
  for (let c = 0; c < 52; c++) {
    if (held.includes(c)) continue;
    const next = categoryOf(scoreOf(hole, [...board, c]));
    if (next >= 4 && next > (board.length >= 4 ? categoryOf(scoreOf([], [...board, c])) : 0) && (next !== 6 && next !== 7)) outs++;
  }
  return { flush, straight: ranks >= 2 ? "open" : ranks === 1 ? "gutshot" : null, outs };
}

export function handClass(hole: readonly number[], board: readonly number[]): HandClass {
  const score = scoreOf(hole, board), cat = categoryOf(score);
  const alone = board.length === 5 ? categoryOf(scoreOf([], board)) : sameRanks(board);
  // What the board gives everyone isn't ours.
  if (cat >= 2 && (cat > alone || (cat >= 4 && score > scoreOf([], board.length === 5 ? board : [])))) {
    const paired = new Set(board.map(rankOfCode)).size < board.length;
    // Two pair, one of them the board's, is only the pair we brought.
    if (cat > 2 || !paired || hole.every((c) => board.some((b) => rankOfCode(b) === rankOfCode(c)))) return "two";
  }
  const ranks = board.map(rankOfCode), top = Math.max(...ranks), mine = hole.map(rankOfCode);
  if (mine[0] === mine[1]) return mine[0] > top ? "top" : "pair";
  const paired = mine.filter((r) => ranks.includes(r));
  if (paired.length) return Math.max(...paired) === top ? "top" : "pair";
  const draw = drawOf(hole, board);
  return draw.flush || draw.straight === "open" ? "draw" : "air";
}
/** The category three or four board cards make by themselves. */
function sameRanks(board: readonly number[]): number {
  const counts = [...board.reduce((m, c) => m.set(rankOfCode(c), (m.get(rankOfCode(c)) ?? 0) + 1), new Map<number, number>()).values()].sort((x, y) => y - x);
  return counts[0] >= 4 ? 7 : counts[0] === 3 ? 3 : counts[0] === 2 ? (counts[1] === 2 ? 2 : 1) : 0;
}

export interface Improvement {
  /** Hand category (fastEval): 1 a pair … 8 a straight flush. */
  to: number;
  /** Chance of holding exactly this after the next card, and by the river. */
  next: number;
  river: number;
}

/** Every way our own hand could get better, each card still out there
 * counted (at most 1,081 boards): how likely it is to end as each thing.
 * Only what our own cards make: a pair on the board isn't one. */
export function improvements(hole: readonly number[], board: readonly number[]): { now: number; ways: Improvement[] } | null {
  if (board.length < 3 || board.length > 4 || hole.length !== 2) return null;
  const ours = (b: readonly number[]) => {
    const cat = categoryOf(scoreOf(hole, b)), theirs = b.length === 5 ? categoryOf(scoreOf([], b)) : sameRanks(b);
    return cat > theirs ? cat : 0;
  };
  const left = Array.from({ length: 52 }, (_, c) => c).filter((c) => !hole.includes(c) && !board.includes(c));
  const now = ours(board), next = new Float64Array(9), river = new Float64Array(9);
  for (const c of left) next[ours([...board, c])] += 1 / left.length;
  if (board.length === 4) river.set(next);
  else {
    let ways = 0;
    for (let i = 0; i < left.length; i++) for (let j = 0; j < i; j++) { river[ours([...board, left[i], left[j]])]++; ways++; }
    for (let k = 0; k < 9; k++) river[k] /= ways;
  }
  const ways: Improvement[] = [];
  for (let to = 8; to > Math.max(now, 0); to--) if (river[to] > 0 || next[to] > 0) ways.push({ to, next: next[to], river: river[to] });
  return { now, ways };
}

// ----------------------------------------------------------------- a board

export interface Texture {
  /** How the suits lie: no two alike, a flush draw about, a flush possible. */
  suits: "rainbow" | "twoTone" | "monotone";
  paired: boolean;
  /** Its top card, as a rank index (12 an ace). */
  high: number;
  /** How close together its ranks are: straights about. */
  linked: boolean;
  /** 0 nothing's likely to change … 1 the next card could change it all. */
  wet: number;
}

export function textureOf(board: readonly number[]): Texture {
  const suits = [0, 0, 0, 0];
  for (const c of board) suits[suitOfCode(c)]++;
  const most = Math.max(...suits), ranks = [...new Set(board.map(rankOfCode))].sort((x, y) => x - y);
  let windows = 0;
  for (let low = -1; low <= 8; low++) if (ranks.filter((r) => (r === 12 ? low === -1 || r >= low : r >= low) && (r === 12 && low === -1 ? true : r <= low + 4)).length >= 3) windows++;
  const linked = windows >= 1, left = 5 - board.length;
  const wet = left === 0 ? 0 : Math.min(1, (most >= 3 ? 0.6 : most === 2 ? 0.35 : 0) + Math.min(0.5, windows * 0.17) + (ranks.length < board.length ? -0.15 : 0.05));
  return { suits: most >= 3 ? "monotone" : most === 2 && left ? "twoTone" : "rainbow", paired: ranks.length < board.length, high: ranks.at(-1) ?? 0, linked, wet: Math.max(0, wet) };
}

// ----------------------------------------------------------------- a range

/** How much of a range is each kind of hand on this board. Adds up to 1. */
export function makeupOf(range: Weights, board: readonly number[], dead: readonly number[]): Record<HandClass, number> {
  const out: Record<HandClass, number> = { two: 0, top: 0, pair: 0, draw: 0, air: 0 };
  let sum = 0;
  for (let c = 0; c < COMBOS; c++) {
    const w = range[c];
    if (w <= 0 || dead.includes(CARD_A[c]) || dead.includes(CARD_B[c])) continue;
    out[handClass([CARD_A[c], CARD_B[c]], board)] += w;
    sum += w;
  }
  if (sum > 0) for (const k of HAND_CLASSES) out[k] /= sum;
  return out;
}

/** One range's share of the pot against another if the cards were simply
 * dealt out: exact on the turn and the river, over `looks` boards before. */
export function rangeEdge(mine: Weights, theirs: Weights, board: readonly number[], looks: number, random: () => number): number {
  const set = handSet(board, (c) => mine[c] > 0 || theirs[c] > 0);
  const boards: number[][] = board.length === 5 ? [[...board]]
    : board.length === 4 ? Array.from({ length: 52 }, (_, c) => c).filter((c) => !board.includes(c)).map((c) => [...board, c])
    : Array.from({ length: looks }, () => { const b = [...board]; while (b.length < 5) { const c = Math.floor(random() * 52); if (!b.includes(c)) b.push(c); } return b; });
  let won = 0, met = 0;
  const cards = new Float64Array(52);
  for (const b of boards) {
    const { order, groupEnd } = rankHands(set, b);
    const pass = (from: number, to: number, all: number, tie: number) => {
      for (let i = from; i < to; i++) {
        const h = order[i], w = mine[set.combo[h]];
        if (w > 0) won += w * tie * (all - cards[set.a[h]] - cards[set.b[h]]);
      }
    };
    cards.fill(0);
    let sum = 0;
    for (let i = 0; i < order.length; ) {
      const end = groupEnd[i];
      pass(i, end, sum, 0.5);
      for (let j = i; j < end; j++) { const h = order[j], w = theirs[set.combo[h]]; sum += w; cards[set.a[h]] += w; cards[set.b[h]] += w; }
      for (let j = i; j < end; j++) { const h = order[j], w = mine[set.combo[h]]; if (w > 0) won += w * 0.5 * (sum - cards[set.a[h]] - cards[set.b[h]] + theirs[set.combo[h]]); }
      i = end;
    }
    for (let i = 0; i < order.length; i++) { const h = order[i], w = mine[set.combo[h]]; if (w > 0) met += w * (sum - cards[set.a[h]] - cards[set.b[h]] + theirs[set.combo[h]]); }
  }
  return met > 0 ? won / met : 0.5;
}

export interface HandOdds {
  /** Chance of having the best hand alone, and of sharing it, at the end. */
  win: number;
  tie: number;
  /** Share of the pot that's worth. */
  equity: number;
  /** Every card and hand counted (against the range given). */
  exact: boolean;
  /** Without that: how far off the share might be, two times in three. */
  error: number;
}

/** Our hand against everyone's ranges. One against one on the turn and the
 * river every case is counted; otherwise it's dealt out `tries` times. */
export function oddsOf(hole: readonly number[], board: readonly number[], versus: readonly Weights[], tries: number, random: () => number): HandOdds {
  if (!versus.length) return { win: 1, tie: 0, equity: 1, exact: true, error: 0 };
  const mine = new Uint8Array(7), theirs = new Uint8Array(7);
  mine[0] = hole[0];
  mine[1] = hole[1];
  board.forEach((c, i) => { mine[2 + i] = theirs[2 + i] = c; });
  if (versus.length === 1 && board.length >= 4) {
    const range = versus[0], known = [...hole, ...board];
    const live = Array.from({ length: COMBOS }, (_, c) => c).filter((c) => range[c] > 0 && !known.includes(CARD_A[c]) && !known.includes(CARD_B[c]));
    const rivers = board.length === 5 ? [board[4]] : Array.from({ length: 52 }, (_, c) => c).filter((c) => !known.includes(c));
    let win = 0, tie = 0, all = 0;
    for (const r of rivers) {
      mine[6] = theirs[6] = r;
      const score = scoreCodes(mine, 7);
      for (const c of live) {
        if (CARD_A[c] === r || CARD_B[c] === r) continue;
        theirs[0] = CARD_A[c];
        theirs[1] = CARD_B[c];
        const other = scoreCodes(theirs, 7), w = range[c];
        all += w;
        if (score > other) win += w;
        else if (score === other) tie += w;
      }
    }
    return all > 0 ? { win: win / all, tie: tie / all, equity: (win + tie / 2) / all, exact: true, error: 0 } : { win: 0, tie: 0, equity: 0.5, exact: false, error: 0.5 };
  }
  const piles = versus.map((range) => {
    const upTo = new Float64Array(COMBOS);
    let sum = 0;
    for (let i = 0; i < COMBOS; i++) upTo[i] = sum += range[i];
    return { upTo, sum };
  });
  if (piles.some((p) => p.sum <= 0)) return { win: 0, tie: 0, equity: 1 / (versus.length + 1), exact: false, error: 0.5 };
  const used = new Uint8Array(52), held = new Array<number>(versus.length);
  let won = 0, squares = 0, win = 0, tie = 0, counted = 0;
  for (let i = 0; i < tries; i++) {
    used.fill(0);
    for (const c of board) used[c] = 1;
    for (const c of hole) used[c] = 1;
    let clash = false;
    for (let k = 0; k < piles.length && !clash; k++) {
      const { upTo, sum } = piles[k], x = random() * sum;
      let lo = 0, hi = COMBOS - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (upTo[mid] > x) hi = mid; else lo = mid + 1; }
      if (used[CARD_A[lo]] || used[CARD_B[lo]]) clash = true;
      used[CARD_A[lo]] = used[CARD_B[lo]] = 1;
      held[k] = lo;
    }
    if (clash) continue;
    for (let k = board.length; k < 5; k++) {
      let c;
      do c = Math.floor(random() * 52); while (used[c]);
      used[c] = 1;
      mine[2 + k] = theirs[2 + k] = c;
    }
    const score = scoreCodes(mine, 7);
    let level = 1;
    for (const c of held) {
      theirs[0] = CARD_A[c];
      theirs[1] = CARD_B[c];
      const other = scoreCodes(theirs, 7);
      if (other > score) { level = 0; break; }
      if (other === score) level++;
    }
    const share = level ? 1 / level : 0;
    if (level === 1) win++;
    else if (level) tie++;
    won += share;
    squares += share * share;
    counted++;
  }
  const n = Math.max(1, counted), equity = won / n;
  return { win: win / n, tie: tie / n, equity, exact: false, error: Math.sqrt(Math.max(0, squares / n - equity * equity) / n) };
}
