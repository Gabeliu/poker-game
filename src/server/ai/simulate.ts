import { scoreCodes } from "./fastEval";
import { preflopPercentile } from "./preflop";

/**
 * Monte Carlo equity for an AI player: deals the unknown cards out many
 * times — the opponents' hole cards and whatever is left of the board — and
 * counts how often the bot's hand comes out on top (a tie is a share).
 *
 * It is only ever given what that bot can see: its own two cards and the
 * board as it stands. Everything else is imagined from the cards nobody has
 * shown, so the answer can't depend on anyone's real hidden cards or on the
 * deck's real order.
 */

export interface OpponentRange {
  /** Only imagine starting hands at least this good (a preflop percentile,
   * 0 = any two cards) — what this opponent's betting says they hold. */
  minPercentile: number;
  /** How firmly to hold to that: 0 ignores it, 1 never imagines anything
   * worse. Anything in between leaves room for a bluff. */
  confidence: number;
}

export interface EquityRequest {
  hole: readonly number[];
  board: readonly number[];
  opponents: readonly OpponentRange[];
  iterations: number;
  random: () => number;
  /** Stop early past this long, so a decision never holds up the server. */
  budgetMs?: number;
}

const RANGE_TRIES = 8;

export function estimateEquity(req: EquityRequest): number {
  const { hole, board, opponents, random } = req;
  if (opponents.length === 0) return 1;

  const known = new Set<number>([...hole, ...board]);
  const pool: number[] = [];
  for (let c = 0; c < 52; c++) if (!known.has(c)) pool.push(c);

  const need = 5 - board.length;
  const heroCards = new Array<number>(7);
  const oppCards = new Array<number>(7);
  heroCards[0] = hole[0];
  heroCards[1] = hole[1];
  for (let i = 0; i < board.length; i++) heroCards[2 + i] = board[i];
  const opp = opponents.map(() => [0, 0]);

  const started = Date.now();
  const budget = req.budgetMs ?? 40;
  let total = 0;
  let runs = 0;

  for (let n = 0; n < req.iterations; n++) {
    if ((n & 63) === 63 && Date.now() - started > budget) break;
    let used = 0;
    const draw = () => {
      const j = used + Math.floor(random() * (pool.length - used));
      const card = pool[j];
      pool[j] = pool[used];
      pool[used] = card;
      used++;
      return card;
    };

    for (let o = 0; o < opponents.length; o++) {
      const range = opponents[o];
      let a = draw();
      let b = draw();
      if (range.minPercentile > 0 && range.confidence > 0) {
        for (let t = 0; t < RANGE_TRIES; t++) {
          if (preflopPercentile(a, b) >= range.minPercentile || random() > range.confidence) break;
          // Put both back and imagine another hand (if there's room to).
          if (pool.length - used < need + 2 * (opponents.length - o)) break;
          used -= 2;
          a = draw();
          b = draw();
        }
      }
      opp[o][0] = a;
      opp[o][1] = b;
    }

    for (let i = 0; i < need; i++) heroCards[2 + board.length + i] = draw();
    const hero = scoreCodes(heroCards, 7);

    let best = hero;
    let tiedWithHero = 1;
    let heroBeaten = false;
    for (let o = 0; o < opponents.length; o++) {
      oppCards[0] = opp[o][0];
      oppCards[1] = opp[o][1];
      for (let i = 2; i < 7; i++) oppCards[i] = heroCards[i];
      const s = scoreCodes(oppCards, 7);
      if (s > best) {
        best = s;
        heroBeaten = true;
      } else if (s === hero && !heroBeaten) tiedWithHero++;
    }
    if (!heroBeaten) total += 1 / tiedWithHero;
    runs++;
  }

  return runs ? total / runs : 0.5;
}
