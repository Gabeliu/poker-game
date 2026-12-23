import { rankOfCode, scoreCodes, suitOfCode } from "../fastEval";

/**
 * Hands and boards for the solver, as numbers. Cards are fastEval's codes
 * (rank × 4 + suit, 0–51). A starting hand is one of 1,326 pairs of them;
 * before the flop the 169 kinds (aces, ace-king suited...) are all that
 * matters.
 */

export const COMBOS = 1326;
export const CARD_A = new Uint8Array(COMBOS);
export const CARD_B = new Uint8Array(COMBOS);
/** Which of the 169 kinds each hand is: a cell of the usual 13 × 13 chart,
 * aces first, suited above the diagonal. */
export const KIND = new Uint8Array(COMBOS);
export const KINDS = 169;
/** How many of the 1,326 hands are of each kind (6 pairs, 4 suited, 12 not). */
export const KIND_SIZE = new Uint8Array(KINDS);

export const comboOf = (a: number, b: number): number => (a > b ? (a * (a - 1)) / 2 + b : (b * (b - 1)) / 2 + a);

export function kindOf(a: number, b: number): number {
  const hi = 12 - Math.max(rankOfCode(a), rankOfCode(b));
  const lo = 12 - Math.min(rankOfCode(a), rankOfCode(b));
  return suitOfCode(a) === suitOfCode(b) ? hi * 13 + lo : lo * 13 + hi;
}

for (let a = 0; a < 52; a++) {
  for (let b = 0; b < a; b++) {
    const i = comboOf(a, b);
    CARD_A[i] = a;
    CARD_B[i] = b;
    KIND[i] = kindOf(a, b);
    KIND_SIZE[KIND[i]]++;
  }
}

const RANKS = "AKQJT98765432";
/** "AKs", "77", "T9o". */
export function kindName(kind: number): string {
  const row = Math.floor(kind / 13);
  const col = kind % 13;
  if (row === col) return RANKS[row] + RANKS[row];
  return col > row ? `${RANKS[row]}${RANKS[col]}s` : `${RANKS[col]}${RANKS[row]}o`;
}

/** The hands a solve works with: a compact list, so a narrow range is a
 * quick one. */
export interface HandSet {
  n: number;
  /** Each one's place among the 1,326. */
  combo: Uint16Array;
  a: Uint8Array;
  b: Uint8Array;
  /** The hands in the list that hold a card. */
  holding: Uint16Array[];
  /** Place in the list by combo, or -1. */
  at: Int16Array;
}

export function handSet(board: readonly number[], keep?: (combo: number) => boolean): HandSet {
  const dead = new Uint8Array(52);
  for (const c of board) dead[c] = 1;
  const combos: number[] = [];
  for (let i = 0; i < COMBOS; i++) if (!dead[CARD_A[i]] && !dead[CARD_B[i]] && (!keep || keep(i))) combos.push(i);
  const n = combos.length;
  const combo = Uint16Array.from(combos);
  const a = new Uint8Array(n), b = new Uint8Array(n);
  const at = new Int16Array(COMBOS).fill(-1);
  const holding: number[][] = Array.from({ length: 52 }, () => []);
  for (let i = 0; i < n; i++) {
    a[i] = CARD_A[combo[i]];
    b[i] = CARD_B[combo[i]];
    at[combo[i]] = i;
    holding[a[i]].push(i);
    holding[b[i]].push(i);
  }
  return { n, combo, a, b, at, holding: holding.map((h) => Uint16Array.from(h)) };
}

/** A finished board: every hand in the set, weakest first, with ties
 * grouped; and how good each is, from 0 to 1 (the share of hands it beats). */
export interface Ranked {
  /** Places in the hand set, weakest first (hands the board blocks left out). */
  order: Uint16Array;
  /** The two cards of the hand at each place. */
  orderA: Uint8Array;
  orderB: Uint8Array;
  /** For each place in `order`, where its group of equals ends. */
  groupEnd: Uint16Array;
  percentile: Float32Array;
}

const keyScratch = new Float64Array(COMBOS);
const seven = new Uint8Array(7);
const byRanks = new Int32Array(169);

/** Ranks every hand in the set on a five-card board. Only a flush depends
 * on suits, so the rest is worked out once per pair of ranks. */
export function rankHands(set: HandSet, board: ArrayLike<number>): Ranked {
  const suits = [0, 0, 0, 0];
  const dead = new Uint8Array(52);
  for (let i = 0; i < 5; i++) {
    suits[board[i] & 3]++;
    dead[board[i]] = 1;
  }
  const flushSuit = suits.findIndex((c) => c >= 3);
  // The board's cards with their suits spread out, so none of this is a flush.
  for (let i = 0; i < 5; i++) seven[i] = (board[i] & ~3) | (i & 3);
  for (let r = 0; r < 13; r++) {
    for (let q = 0; q <= r; q++) {
      seven[5] = (r << 2) | 1;
      seven[6] = (q << 2) | 2;
      byRanks[r * 13 + q] = scoreCodes(seven, 7);
    }
  }
  for (let i = 0; i < 5; i++) seven[i] = board[i];

  let m = 0;
  for (let i = 0; i < set.n; i++) {
    const a = set.a[i], b = set.b[i];
    if (dead[a] || dead[b]) continue;
    const ra = a >> 2, rb = b >> 2;
    let score = ra >= rb ? byRanks[ra * 13 + rb] : byRanks[rb * 13 + ra];
    if (flushSuit >= 0 && suits[flushSuit] + ((a & 3) === flushSuit ? 1 : 0) + ((b & 3) === flushSuit ? 1 : 0) >= 5) {
      seven[5] = a;
      seven[6] = b;
      score = scoreCodes(seven, 7);
    }
    keyScratch[m++] = score * 2048 + i;
  }
  const keys = keyScratch.subarray(0, m).sort();
  const order = new Uint16Array(m);
  const orderA = new Uint8Array(m), orderB = new Uint8Array(m);
  const groupEnd = new Uint16Array(m);
  const percentile = new Float32Array(set.n);
  for (let i = 0; i < m; ) {
    const score = Math.floor(keys[i] / 2048);
    let j = i;
    while (j < m && Math.floor(keys[j] / 2048) === score) j++;
    const pct = (i + j) / 2 / m;
    for (let k = i; k < j; k++) {
      const h = keys[k] % 2048;
      order[k] = h;
      orderA[k] = set.a[h];
      orderB[k] = set.b[h];
      groupEnd[k] = j;
      percentile[h] = pct;
    }
    i = j;
  }
  return { order, orderA, orderB, groupEnd, percentile };
}

/** A small, fast, repeatable random source. */
export function randomFrom(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The same number for the same board, whatever order its cards came in. */
export function boardSeed(board: readonly number[]): number {
  return [...board].sort((x, y) => x - y).reduce((s, c) => Math.imul(s ^ (c + 1), 0x01000193) >>> 0, 0x811c9dc5);
}

// ---------------------------------------------------------------- buckets

/** On streets still to come, hands that play alike share a strategy: how
 * strong they'll likely end up, and how much that depends on what comes. */
export const STRENGTHS = 24;
export const SWINGS = 4;
export const DRAW_BUCKETS = STRENGTHS * SWINGS;
export const RIVER_BUCKETS = 100;

/** Rivers are easy: by how good the hand is. More room at the top, where
 * the big pots are. */
export function riverBuckets(ranked: Ranked, n: number): Uint8Array {
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.min(RIVER_BUCKETS - 1, Math.floor(Math.pow(ranked.percentile[i], 1.35) * RIVER_BUCKETS));
  return out;
}

/** The flop and the turn: by average strength over ways the board could
 * finish, and by how much it swings between them (a flush draw swings, a
 * small pair doesn't). */
export function drawBuckets(set: HandSet, finishes: readonly { ranked: Ranked; dead: readonly number[] }[]): { bucket: Uint8Array; strength: Float32Array } {
  const { n } = set;
  const sum = new Float32Array(n), squares = new Float32Array(n), seen = new Uint16Array(n);
  const blocked = new Uint8Array(n);
  for (const { ranked, dead } of finishes) {
    blocked.fill(0);
    for (const c of dead) for (const h of set.holding[c]) blocked[h] = 1;
    for (let i = 0; i < n; i++) {
      if (blocked[i]) continue;
      const p = ranked.percentile[i];
      sum[i] += p;
      squares[i] += p * p;
      seen[i]++;
    }
  }
  const bucket = new Uint8Array(n);
  const strength = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const k = Math.max(1, seen[i]);
    const mean = seen[i] ? sum[i] / k : 0.5;
    const spread = Math.sqrt(Math.max(0, squares[i] / k - mean * mean));
    strength[i] = mean;
    const s = Math.min(STRENGTHS - 1, Math.floor(mean * STRENGTHS));
    const w = spread < 0.08 ? 0 : spread < 0.17 ? 1 : spread < 0.27 ? 2 : 3;
    bucket[i] = s * SWINGS + w;
  }
  return { bucket, strength };
}

/** `count` different cards nobody can see, off the top of a shuffled deck. */
export function drawCards(dead: readonly number[], count: number, random: () => number): number[] {
  const out: number[] = [];
  while (out.length < count) {
    const c = Math.floor(random() * 52);
    if (!dead.includes(c) && !out.includes(c)) out.push(c);
  }
  return out;
}

/** The buckets for a flop or a turn, always the same for the same board. */
export function boardBuckets(set: HandSet, board: readonly number[], samples: number): { bucket: Uint8Array; strength: Float32Array } {
  const random = randomFrom(boardSeed(board));
  const finishes = [];
  if (board.length === 4) {
    const rivers = Array.from({ length: 52 }, (_, c) => c).filter((c) => !board.includes(c));
    const step = Math.max(1, Math.floor(rivers.length / samples));
    for (let i = Math.floor(random() * step); i < rivers.length; i += step) finishes.push({ ranked: rankHands(set, [...board, rivers[i]]), dead: [rivers[i]] });
  } else {
    for (let i = 0; i < samples; i++) {
      const rest = drawCards(board, 2, random);
      finishes.push({ ranked: rankHands(set, [...board, ...rest]), dead: rest });
    }
  }
  return drawBuckets(set, finishes);
}
